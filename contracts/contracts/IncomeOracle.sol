// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Payroll} from "./Payroll.sol";

/// @title  IncomeOracle — confidential income proof primitive
/// @notice Lets an employee prove "I earn at least X" to any third party without
///         revealing the actual salary. The proof is an ebool ciphertext made
///         publicly decryptable; verifiers fetch and verify it via the relayer SDK
///         (`publicDecrypt`) and the on-chain `FHE.checkSignatures` for trustless paths.
/// @dev    Replay protection: each proof is recorded with a `issuedAt` timestamp;
///         verifiers MUST reject proofs older than their own staleness window
///         (default `MAX_PROOF_AGE` = 24h, documented for off-chain consumers).
contract IncomeOracle is ZamaEthereumConfig {
    /// @notice The Payroll this oracle issues proofs over.
    Payroll public immutable payroll;

    /// @notice Recommended maximum age a verifier should accept for a proof.
    uint256 public constant MAX_PROOF_AGE = 24 hours;

    struct ProofRecord {
        bytes32 handle;
        uint64 issuedAt;
        address employer;
    }

    /// @notice (employee, threshold) → most recent at-least proof record.
    mapping(address => mapping(uint64 => ProofRecord)) private _proofs;

    /// @notice (employee, keccak256(low,high)) → most recent range proof record.
    ///         Keyed by hash so we don't pay for a doubly-nested mapping per query.
    mapping(address => mapping(bytes32 => ProofRecord)) private _rangeProofs;

    event IncomeProofIssued(
        address indexed employee,
        uint64 indexed threshold,
        bytes32 handle,
        uint64 issuedAt
    );

    event IncomeRangeProofIssued(
        address indexed employee,
        uint64 low,
        uint64 high,
        bytes32 handle,
        uint64 issuedAt
    );

    error UnknownEmployee(address account);
    error SalaryNotSet(address account);
    error InvalidRange(uint64 low, uint64 high);

    constructor(Payroll payroll_) {
        payroll = payroll_;
    }

    /// @notice Issue a publicly-decryptable proof that `msg.sender`'s salary is ≥ threshold.
    /// @dev    Reads the salary ciphertext from Payroll (requires Payroll to have granted
    ///         ACL to this contract). The resulting boolean is allow-listed to this
    ///         contract and then made publicly decryptable.
    function proveIncomeAtLeast(uint64 threshold) external returns (bytes32 handle) {
        if (!payroll.isEmployee(msg.sender)) revert UnknownEmployee(msg.sender);
        euint64 salary = payroll.salaryOf(msg.sender);
        if (!FHE.isInitialized(salary)) revert SalaryNotSet(msg.sender);

        ebool ok = FHE.ge(salary, threshold);
        FHE.allowThis(ok);
        FHE.makePubliclyDecryptable(ok);

        handle = FHE.toBytes32(ok);
        uint64 nowTs = uint64(block.timestamp);
        _proofs[msg.sender][threshold] = ProofRecord({
            handle: handle,
            issuedAt: nowTs,
            employer: payroll.employer()
        });
        emit IncomeProofIssued(msg.sender, threshold, handle, nowTs);
    }

    /// @notice Look up the most recent proof for a (employee, threshold) pair.
    function getProof(address employee, uint64 threshold) external view returns (ProofRecord memory) {
        return _proofs[employee][threshold];
    }

    /// @notice Convenience helper for verifiers to check staleness against MAX_PROOF_AGE.
    function isFresh(address employee, uint64 threshold) external view returns (bool) {
        ProofRecord memory p = _proofs[employee][threshold];
        if (p.issuedAt == 0) return false;
        return block.timestamp - p.issuedAt <= MAX_PROOF_AGE;
    }

    /// @notice Issue a publicly-decryptable proof that `low ≤ msg.sender's salary ≤ high`.
    /// @dev    Computes `FHE.and(FHE.ge(salary, low), FHE.le(salary, high))` over the
    ///         encrypted salary, makes the resulting ebool publicly decryptable, and
    ///         records a `ProofRecord` keyed by `keccak256(low, high)`. Useful for
    ///         tier-based qualification where a single threshold is too coarse
    ///         (e.g. "earns enough for tier-2 but not jumbo").
    function proveIncomeBetween(uint64 low, uint64 high) external returns (bytes32 handle) {
        if (high < low) revert InvalidRange(low, high);
        if (!payroll.isEmployee(msg.sender)) revert UnknownEmployee(msg.sender);
        euint64 salary = payroll.salaryOf(msg.sender);
        if (!FHE.isInitialized(salary)) revert SalaryNotSet(msg.sender);

        // Scalar overloads (`euint64, uint64`) skip the trivial-encrypt step that the
        // encrypted-encrypted variants require. This roughly halves the HCU budget for
        // this function and keeps it under the per-tx coprocessor cap on Sepolia.
        ebool geLow = FHE.ge(salary, low);
        ebool leHigh = FHE.le(salary, high);
        ebool ok = FHE.and(geLow, leHigh);
        FHE.allowThis(ok);
        FHE.makePubliclyDecryptable(ok);

        handle = FHE.toBytes32(ok);
        uint64 nowTs = uint64(block.timestamp);
        _rangeProofs[msg.sender][_rangeKey(low, high)] = ProofRecord({
            handle: handle,
            issuedAt: nowTs,
            employer: payroll.employer()
        });
        emit IncomeRangeProofIssued(msg.sender, low, high, handle, nowTs);
    }

    /// @notice Look up the most recent range proof for a (employee, low, high) tuple.
    function getRangeProof(
        address employee,
        uint64 low,
        uint64 high
    ) external view returns (ProofRecord memory) {
        return _rangeProofs[employee][_rangeKey(low, high)];
    }

    function _rangeKey(uint64 low, uint64 high) private pure returns (bytes32) {
        return keccak256(abi.encode(low, high));
    }
}

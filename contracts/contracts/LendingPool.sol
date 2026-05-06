// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, externalEuint64, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CUSD} from "./CUSD.sol";
import {IncomeOracle} from "./IncomeOracle.sol";

/// @title  LendingPool — confidential under-collateralized lending against income proofs
/// @notice Pre-funded cUSD reserve. `approveLoan` consumes a publicly-decrypted boolean
///         proof from `IncomeOracle` via `FHE.checkSignatures` and disburses confidential
///         cUSD principal to the borrower. Neither salary nor principal are visible
///         on-chain in plaintext — only the threshold and a KMS-signed ebool=true.
/// @dev    The proof bytes (`abiEncodedCleartexts`, `decryptionProof`) are produced
///         off-chain by the relayer SDK's `publicDecrypt` call and submitted by the lender.
///         The resulting boolean is decoded plaintext-side and gates disbursement.
contract LendingPool is ZamaEthereumConfig, ReentrancyGuard {
    /// @notice Confidential stablecoin paid out as loan principal.
    CUSD public immutable cusd;

    /// @notice Income proof source.
    IncomeOracle public immutable oracle;

    /// @notice Address authorized to manage `maxLoanPerProof` and lender allowances.
    address public immutable admin;

    /// @notice Loan principal cannot exceed `MAX_LOAN_RATIO * threshold` (12 months of
    ///         provable income). Plaintext bound — the lender declares a number, the
    ///         contract trusts the encrypted amount is ≤ that declaration.
    uint64 public constant MAX_LOAN_RATIO = 12;

    /// @notice Global ceiling on a single loan's declared principal. Admin-tunable.
    uint64 public maxLoanPerProof;

    /// @notice Per-lender authorization. Loans drawing from the pool consume against
    ///         this allowance. Default zero means a lender cannot approve any loans
    ///         until the admin authorizes them via `setLenderAllowance`.
    mapping(address => uint64) public lenderAllowance;

    /// @notice Running sum of declared principals approved per lender. Reset by
    ///         re-issuing the allowance; never decreased on its own.
    mapping(address => uint64) public lenderConsumed;

    struct Loan {
        address lender;
        address borrower;
        uint64 threshold;
        uint64 declaredPrincipal;
        bytes32 principalHandle;
        uint64 approvedAt;
    }

    uint256 private _loanCounter;

    /// @notice loanId → Loan record.
    mapping(uint256 => Loan) private _loans;

    /// @notice borrower → list of loan ids.
    mapping(address => uint256[]) private _loansByBorrower;

    event LoanApproved(
        uint256 indexed loanId,
        address indexed lender,
        address indexed borrower,
        uint64 threshold,
        uint64 declaredPrincipal,
        bytes32 principalHandle,
        uint64 approvedAt
    );
    event MaxLoanPerProofSet(uint64 previous, uint64 next);
    event LenderAllowanceSet(address indexed lender, uint64 previous, uint64 next);

    error NoProof(address borrower, uint64 threshold);
    error StaleProof(uint64 issuedAt, uint64 maxAge);
    error IncomeBelowThreshold(address borrower, uint64 threshold);
    error LoanCapExceeded(uint64 declared, uint64 cap);
    error LenderAllowanceExceeded(uint64 attempted, uint64 remaining);
    error NotAdmin(address caller);

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin(msg.sender);
        _;
    }

    constructor(CUSD cusd_, IncomeOracle oracle_, address admin_, uint64 maxLoanPerProof_) {
        cusd = cusd_;
        oracle = oracle_;
        admin = admin_;
        maxLoanPerProof = maxLoanPerProof_;
        emit MaxLoanPerProofSet(0, maxLoanPerProof_);
    }

    /// @notice Update the global per-loan cap. Admin only.
    function setMaxLoanPerProof(uint64 next) external onlyAdmin {
        uint64 prev = maxLoanPerProof;
        maxLoanPerProof = next;
        emit MaxLoanPerProofSet(prev, next);
    }

    /// @notice Authorize a lender to approve up to `cap` cumulative declared principal.
    ///         Setting `cap` lower than `lenderConsumed[lender]` simply prevents further
    ///         approvals — it does not retroactively void existing loans.
    function setLenderAllowance(address lender, uint64 cap) external onlyAdmin {
        uint64 prev = lenderAllowance[lender];
        lenderAllowance[lender] = cap;
        emit LenderAllowanceSet(lender, prev, cap);
    }

    /// @notice Approve a confidential loan against a fresh income-threshold proof.
    /// @param  borrower               The address that will receive the loan principal.
    /// @param  threshold              The threshold the existing proof was issued for.
    /// @param  declaredPrincipal      Plaintext upper bound the lender authorizes for this loan.
    ///                                The contract enforces this value against `maxLoanPerProof`,
    ///                                `MAX_LOAN_RATIO * threshold`, and the lender's allowance.
    ///                                The lender is trusted to encrypt ≤ declared. Encrypting MORE
    ///                                risks pool drain (lender shoots themselves); encrypting LESS
    ///                                shorts the borrower (borrower's problem to verify).
    /// @param  encryptedPrincipal     Encrypted loan amount produced by the lender via
    ///                                `createEncryptedInput(LendingPool, lender).add64(amt).encrypt()`.
    /// @param  inputProof             The companion proof for `encryptedPrincipal`.
    /// @param  abiEncodedCleartexts   The ABI-encoded cleartext (a single `bool`) that the
    ///                                relayer's `publicDecrypt` returned for the proof handle.
    /// @param  decryptionProof        The KMS quorum signature bundle for the same handle.
    /// @return loanId                 Sequential id of the new loan record.
    /// @dev    Reverts on:
    ///         - missing proof (`NoProof`);
    ///         - stale proof past `oracle.MAX_PROOF_AGE` (`StaleProof`);
    ///         - invalid KMS signatures (`FHE.checkSignatures` reverts internally);
    ///         - decoded ebool == false (`IncomeBelowThreshold`);
    ///         - declared principal exceeds any cap (`LoanCapExceeded`);
    ///         - declared principal exceeds the lender's remaining allowance (`LenderAllowanceExceeded`).
    function approveLoan(
        address borrower,
        uint64 threshold,
        uint64 declaredPrincipal,
        externalEuint64 encryptedPrincipal,
        bytes calldata inputProof,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external nonReentrant returns (uint256 loanId) {
        _verifyProof(borrower, threshold, abiEncodedCleartexts, decryptionProof);
        _chargeLender(threshold, declaredPrincipal);
        bytes32 principalHandle = _disburse(borrower, encryptedPrincipal, inputProof);
        loanId = _recordLoan(borrower, threshold, declaredPrincipal, principalHandle);
    }

    /// @dev Reads + freshness-checks the proof record, calls `FHE.checkSignatures`,
    ///      and verifies the decoded boolean is `true`. Reverts on any failure.
    function _verifyProof(
        address borrower,
        uint64 threshold,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) private {
        IncomeOracle.ProofRecord memory rec = oracle.getProof(borrower, threshold);
        if (rec.issuedAt == 0) revert NoProof(borrower, threshold);
        uint64 maxAge = uint64(oracle.MAX_PROOF_AGE());
        if (uint64(block.timestamp) - rec.issuedAt > maxAge) {
            revert StaleProof(rec.issuedAt, maxAge);
        }

        // `checkSignatures` reverts internally with `InvalidKMSSignatures` on bad sigs
        // and emits `PublicDecryptionVerified` on success.
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = rec.handle;
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);

        if (!abi.decode(abiEncodedCleartexts, (bool))) {
            revert IncomeBelowThreshold(borrower, threshold);
        }
    }

    /// @dev Materializes the encrypted principal, grants ACL for cUSD, and transfers.
    ///      Returns the actually-transferred handle (may be less than requested on
    ///      pool-underflow per ERC7984 FHESafeMath semantics). Grants the borrower
    ///      and the lender (msg.sender of the parent tx, propagated through this
    ///      private call) ACL on the transferred handle so both sides can decrypt it.
    function _disburse(
        address borrower,
        externalEuint64 encryptedPrincipal,
        bytes calldata inputProof
    ) private returns (bytes32 transferredHandle) {
        euint64 principal = FHE.fromExternal(encryptedPrincipal, inputProof);
        FHE.allowThis(principal);
        FHE.allow(principal, address(cusd));
        euint64 transferred = cusd.confidentialTransfer(borrower, principal);
        FHE.allowThis(transferred);
        FHE.allow(transferred, borrower);
        FHE.allow(transferred, msg.sender);
        transferredHandle = FHE.toBytes32(transferred);
    }

    /// @dev Plaintext-side cap enforcement. Reverts unless `declaredPrincipal` fits
    ///      under the global cap, the 12× threshold ratio, and the lender's remaining
    ///      allowance. Increments `lenderConsumed` on success.
    function _chargeLender(uint64 threshold, uint64 declaredPrincipal) private {
        if (declaredPrincipal == 0) {
            revert LoanCapExceeded(0, maxLoanPerProof);
        }
        if (declaredPrincipal > maxLoanPerProof) {
            revert LoanCapExceeded(declaredPrincipal, maxLoanPerProof);
        }
        // Safe: threshold * 12 fits in uint128 since threshold is uint64.
        uint256 ratioCap = uint256(threshold) * MAX_LOAN_RATIO;
        if (declaredPrincipal > ratioCap) {
            uint64 capAsU64 = ratioCap > type(uint64).max ? type(uint64).max : uint64(ratioCap);
            revert LoanCapExceeded(declaredPrincipal, capAsU64);
        }
        uint64 allowance = lenderAllowance[msg.sender];
        uint64 consumed = lenderConsumed[msg.sender];
        uint64 remaining = allowance >= consumed ? allowance - consumed : 0;
        if (declaredPrincipal > remaining) {
            revert LenderAllowanceExceeded(declaredPrincipal, remaining);
        }
        lenderConsumed[msg.sender] = consumed + declaredPrincipal;
    }

    /// @dev Persists the loan record and emits `LoanApproved`.
    function _recordLoan(
        address borrower,
        uint64 threshold,
        uint64 declaredPrincipal,
        bytes32 principalHandle
    ) private returns (uint256 loanId) {
        unchecked { loanId = ++_loanCounter; }
        uint64 nowTs = uint64(block.timestamp);
        _loans[loanId] = Loan({
            lender: msg.sender,
            borrower: borrower,
            threshold: threshold,
            declaredPrincipal: declaredPrincipal,
            principalHandle: principalHandle,
            approvedAt: nowTs
        });
        _loansByBorrower[borrower].push(loanId);
        emit LoanApproved(
            loanId,
            msg.sender,
            borrower,
            threshold,
            declaredPrincipal,
            principalHandle,
            nowTs
        );
    }

    /// @notice Read a loan record by id.
    function getLoan(uint256 loanId) external view returns (Loan memory) {
        return _loans[loanId];
    }

    /// @notice Total number of loans approved by this pool.
    function loanCount() external view returns (uint256) {
        return _loanCounter;
    }

    /// @notice List of loan ids for a borrower (most-recent last).
    function loansByBorrower(address borrower) external view returns (uint256[] memory) {
        return _loansByBorrower[borrower];
    }
}

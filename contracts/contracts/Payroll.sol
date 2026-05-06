// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, externalEuint64, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CUSD} from "./CUSD.sol";

/// @title  Payroll — confidential per-employer payroll book
/// @notice Salaries are encrypted euint64 handles. Each employee can decrypt only
///         their own salary and accrued balance. A designated auditor address holds
///         a viewing key over every salary by ACL grant — compliance-native by design.
/// @dev    Auditor enforcement is structural: setSalary / runPayroll require a
///         non-zero auditor; auditor rotation re-grants ACL on existing handles.
contract Payroll is ZamaEthereumConfig, ReentrancyGuard {
    /// @notice The cUSD token this payroll pays out in.
    CUSD public immutable cusd;

    /// @notice Address authorized to manage employees, set salaries, and run payroll.
    address public immutable employer;

    /// @notice Address granted a viewing key on every salary and accrued balance.
    address public auditor;

    /// @notice Address authorized to issue threshold proofs over employee salaries.
    address public incomeOracle;

    /// @notice Encrypted monthly salary per employee.
    mapping(address => euint64) private _salaries;

    /// @notice Encrypted accrued (unclaimed) balance per employee.
    mapping(address => euint64) private _accrued;

    /// @notice Whether an address is a registered employee.
    mapping(address => bool) public isEmployee;

    /// @notice Whether an employee's accrual / claim is currently paused.
    mapping(address => bool) public paused;

    /// @notice 1-indexed position in the `employees` array for O(1) removal (0 = absent).
    mapping(address => uint256) private _employeeIdx;

    /// @notice Enumerable list of registered employees.
    address[] public employees;

    event AuditorSet(address indexed previousAuditor, address indexed newAuditor);
    event IncomeOracleSet(address indexed previousOracle, address indexed newOracle);
    event EmployeeAdded(address indexed employee);
    event EmployeeRemoved(address indexed employee);
    event EmployeePaused(address indexed employee, bool paused);
    event SalarySet(address indexed employee, bytes32 indexed handle);
    event PayrollRun(uint256 indexed start, uint256 indexed end, uint256 timestamp);
    event Claimed(address indexed employee, bytes32 indexed transferredHandle);

    error NotEmployer(address caller);
    error AuditorRequired();
    error UnknownEmployee(address account);
    error AlreadyEmployed(address account);
    error EmployeePausedError(address account);
    error PayrollEmpty();
    error InvalidRange(uint256 start, uint256 end);
    error OracleRequired();

    modifier onlyEmployer() {
        if (msg.sender != employer) revert NotEmployer(msg.sender);
        _;
    }

    constructor(CUSD cusd_, address auditor_) {
        if (auditor_ == address(0)) revert AuditorRequired();
        cusd = cusd_;
        employer = msg.sender;
        auditor = auditor_;
        emit AuditorSet(address(0), auditor_);
    }

    /// @notice Set or rotate the IncomeOracle wiring. Re-grants ACL on every existing
    ///         salary handle to the new oracle in one tx — mirrors `setAuditor` so a
    ///         migrated oracle can read historical state without re-entering salaries.
    ///         Pass `address(0)` is rejected; if you really need to detach, deploy a
    ///         fresh Payroll.
    function setIncomeOracle(address oracle) external onlyEmployer {
        if (oracle == address(0)) revert OracleRequired();
        address old = incomeOracle;
        incomeOracle = oracle;
        // Re-grant ACL on existing salary handles so the new oracle can read them.
        // Skipping accrued — IncomeOracle only needs salary visibility.
        uint256 len = employees.length;
        for (uint256 i; i < len; ++i) {
            euint64 s = _salaries[employees[i]];
            if (FHE.isInitialized(s)) FHE.allow(s, oracle);
        }
        emit IncomeOracleSet(old, oracle);
    }

    /// @notice Rotate the auditor and re-grant ACL on every existing salary + accrued
    ///         handle so the new auditor immediately gains a viewing key over historical state.
    function setAuditor(address newAuditor) external onlyEmployer {
        if (newAuditor == address(0)) revert AuditorRequired();
        address old = auditor;
        auditor = newAuditor;
        uint256 len = employees.length;
        for (uint256 i; i < len; ++i) {
            address e = employees[i];
            euint64 s = _salaries[e];
            if (FHE.isInitialized(s)) FHE.allow(s, newAuditor);
            euint64 a = _accrued[e];
            if (FHE.isInitialized(a)) FHE.allow(a, newAuditor);
        }
        emit AuditorSet(old, newAuditor);
    }

    function addEmployee(address e) external onlyEmployer {
        if (isEmployee[e]) revert AlreadyEmployed(e);
        isEmployee[e] = true;
        employees.push(e);
        _employeeIdx[e] = employees.length;
        emit EmployeeAdded(e);
    }

    function removeEmployee(address e) external onlyEmployer {
        if (!isEmployee[e]) revert UnknownEmployee(e);
        isEmployee[e] = false;
        uint256 idx = _employeeIdx[e] - 1;
        uint256 last = employees.length - 1;
        if (idx != last) {
            address moved = employees[last];
            employees[idx] = moved;
            _employeeIdx[moved] = idx + 1;
        }
        employees.pop();
        delete _employeeIdx[e];
        emit EmployeeRemoved(e);
    }

    function pauseEmployee(address e, bool p) external onlyEmployer {
        if (!isEmployee[e]) revert UnknownEmployee(e);
        paused[e] = p;
        emit EmployeePaused(e, p);
    }

    /// @notice Set or update an employee's encrypted monthly salary.
    /// @dev    Grants ACL to: this contract, the employee, the auditor, and the
    ///         IncomeOracle (if wired). Auditor must be set or the call reverts.
    function setSalary(address e, externalEuint64 amount, bytes calldata inputProof) external onlyEmployer {
        if (!isEmployee[e]) revert UnknownEmployee(e);
        if (auditor == address(0)) revert AuditorRequired();
        euint64 v = FHE.fromExternal(amount, inputProof);
        _salaries[e] = v;
        _grantSalaryAcl(v, e);
        emit SalarySet(e, FHE.toBytes32(v));
    }

    /// @notice Run payroll over a half-open range of employees [start, end).
    ///         Each employee in range has their salary added to their accrued balance.
    /// @dev    Paginated to stay under the block gas limit. Each FHE.add costs
    ///         ~150-300k gas on the coprocessor, so call with batches of ≤30.
    function runPayroll(uint256 start, uint256 end) external onlyEmployer {
        uint256 len = employees.length;
        if (len == 0) revert PayrollEmpty();
        if (start >= end || end > len) revert InvalidRange(start, end);
        if (auditor == address(0)) revert AuditorRequired();

        for (uint256 i = start; i < end; ++i) {
            address e = employees[i];
            if (paused[e]) continue;
            euint64 salary = _salaries[e];
            if (!FHE.isInitialized(salary)) continue;

            euint64 acc = _accrued[e];
            euint64 next = FHE.isInitialized(acc) ? FHE.add(acc, salary) : salary;
            _accrued[e] = next;
            _grantAccruedAcl(next, e);
        }
        emit PayrollRun(start, end, block.timestamp);
    }

    /// @notice Claim accrued balance as cUSD. Resets accrued storage.
    /// @dev    Checks-effects-interactions: snapshot accrued, clear storage,
    ///         then transfer. nonReentrant against ERC-7984 callback hooks.
    ///         HCU optimization: we `delete _accrued[msg.sender]` (raw bytes32(0))
    ///         instead of writing a fresh `FHE.asEuint64(0)` handle. `FHE.isInitialized`
    ///         reads bytes32(0) as uninitialized, so repeated `claim()` correctly
    ///         reverts with `PayrollEmpty`. This trims one trivial-encrypt + three
    ///         ACL grants from the per-tx HCU budget on Sepolia.
    function claim() external nonReentrant {
        if (!isEmployee[msg.sender]) revert UnknownEmployee(msg.sender);
        if (paused[msg.sender]) revert EmployeePausedError(msg.sender);

        euint64 amt = _accrued[msg.sender];
        if (!FHE.isInitialized(amt)) revert PayrollEmpty();

        // CRITICAL: allow cUSD to use this ciphertext as a transfer amount.
        FHE.allow(amt, address(cusd));

        // Effects: clear accrued storage to bytes32(0). No FHE ops, no ACL grants.
        // (Solidity's `delete` doesn't apply to user-defined value types, so wrap zero.)
        _accrued[msg.sender] = euint64.wrap(bytes32(0));

        // Interaction: transfer; ERC7984 returns the actually transferred handle.
        euint64 transferred = cusd.confidentialTransfer(msg.sender, amt);
        emit Claimed(msg.sender, FHE.toBytes32(transferred));
    }

    /// @notice Read the encrypted salary handle for an employee.
    /// @dev    Returns a ciphertext handle; the caller still needs ACL grant to decrypt.
    function salaryOf(address e) external view returns (euint64) {
        return _salaries[e];
    }

    function accruedOf(address e) external view returns (euint64) {
        return _accrued[e];
    }

    function employeeCount() external view returns (uint256) {
        return employees.length;
    }

    function getEmployees() external view returns (address[] memory) {
        return employees;
    }

    function _grantSalaryAcl(euint64 h, address e) private {
        FHE.allowThis(h);
        FHE.allow(h, e);
        FHE.allow(h, auditor);
        if (incomeOracle != address(0)) FHE.allow(h, incomeOracle);
    }

    function _grantAccruedAcl(euint64 h, address e) private {
        FHE.allowThis(h);
        FHE.allow(h, e);
        FHE.allow(h, auditor);
    }
}

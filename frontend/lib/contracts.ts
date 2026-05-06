import addresses from "./addresses.json";
import payrollAbi from "./abi/Payroll.json";
import cusdAbi from "./abi/CUSD.json";
import incomeOracleAbi from "./abi/IncomeOracle.json";
import lendingPoolAbi from "./abi/LendingPool.json";

export const CHAIN_ID = addresses.chainId;
export const NETWORK = addresses.network;
export const CONTRACTS = addresses.contracts as {
  CUSD: `0x${string}`;
  Payroll: `0x${string}`;
  IncomeOracle: `0x${string}`;
  LendingPool: `0x${string}`;
};
export const AUDITOR = addresses.auditor as `0x${string}`;
export const DEPLOYER = addresses.deployer as `0x${string}`;

export const PAYROLL_ABI = payrollAbi as readonly any[];
export const CUSD_ABI = cusdAbi as readonly any[];
export const INCOME_ORACLE_ABI = incomeOracleAbi as readonly any[];
export const LENDING_POOL_ABI = lendingPoolAbi as readonly any[];

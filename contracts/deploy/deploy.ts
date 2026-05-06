import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";
import * as fs from "fs";
import * as path from "path";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  // For demo / testnet, the deployer doubles as the auditor. Real deployments
  // would pass an external compliance address.
  const auditor = deployer;

  const cusd = await deploy("CUSD", {
    from: deployer,
    args: [deployer],
    log: true,
  });

  const payroll = await deploy("Payroll", {
    from: deployer,
    args: [cusd.address, auditor],
    log: true,
  });

  const incomeOracle = await deploy("IncomeOracle", {
    from: deployer,
    args: [payroll.address],
    log: true,
  });

  // Default per-loan ceiling: 50,000 cUSD. Demo wallet is granted unlimited
  // lender allowance below so the happy-path flow works without extra setup.
  const MAX_LOAN_PER_PROOF = 50_000;
  const lendingPool = await deploy("LendingPool", {
    from: deployer,
    args: [cusd.address, incomeOracle.address, deployer, MAX_LOAN_PER_PROOF],
    log: true,
  });

  // Wire (or rotate) the oracle into Payroll. Whenever IncomeOracle re-deploys, we
  // call setIncomeOracle on Payroll to update the wiring AND re-grant ACL on every
  // existing salary handle so the new oracle can read historical state.
  if (cusd.newlyDeployed || payroll.newlyDeployed || incomeOracle.newlyDeployed) {
    const PayrollContract = await hre.ethers.getContractAt("Payroll", payroll.address);
    const wired = await PayrollContract.incomeOracle();
    if (wired.toLowerCase() !== incomeOracle.address.toLowerCase()) {
      const tx = await PayrollContract.setIncomeOracle(incomeOracle.address);
      await tx.wait();
      console.log(`Payroll.incomeOracle ${wired} -> ${incomeOracle.address}`);
    }
  }

  // Pre-fund the Payroll contract with cUSD so `claim()` has reserves to transfer
  // from. Without this, the first claim reverts with ERC7984ZeroBalance(payroll).
  if (payroll.newlyDeployed) {
    const PAYROLL_RESERVE = 1_000_000;
    const fhevm = (hre as any).fhevm;
    try {
      if (fhevm?.initializeCLIApi) {
        await fhevm.initializeCLIApi();
      }
      const Cusd = await hre.ethers.getContractAt("CUSD", cusd.address);
      const seed = await fhevm
        .createEncryptedInput(cusd.address, deployer)
        .add64(PAYROLL_RESERVE)
        .encrypt();
      const tx = await Cusd.mint(payroll.address, seed.handles[0], seed.inputProof);
      await tx.wait();
      console.log(`Payroll reserve minted: ${PAYROLL_RESERVE} cUSD -> ${payroll.address}`);
    } catch (err) {
      console.log(`Skipped Payroll funding (fhevm CLI unavailable): ${(err as Error).message}`);
      console.log(
        `To fund manually: pnpm exec hardhat veilfhe:fund-payroll --amount 1000000 --network ${hre.network.name}`,
      );
    }
  }

  // Authorize the deployer as a permissive lender so the demo flow works
  // without further setup. Production deployments would zero this and grant
  // per-counterparty caps via `setLenderAllowance`.
  if (lendingPool.newlyDeployed) {
    const Pool = await hre.ethers.getContractAt("LendingPool", lendingPool.address);
    const MAX_U64 = (1n << 64n) - 1n;
    const tx = await Pool.setLenderAllowance(deployer, MAX_U64);
    await tx.wait();
    console.log(`LendingPool.lenderAllowance[${deployer}] = uint64.max`);
  }

  // Pre-fund the LendingPool reserve with cUSD on a fresh deploy.
  // Production deployments would manage this via a treasury allowance;
  // for the demo the deployer mints a fixed initial reserve.
  if (lendingPool.newlyDeployed) {
    const POOL_RESERVE = 100_000;
    const fhevm = (hre as any).fhevm;
    try {
      if (fhevm?.initializeCLIApi) {
        await fhevm.initializeCLIApi();
      }
      const Cusd = await hre.ethers.getContractAt("CUSD", cusd.address);
      const seed = await fhevm.createEncryptedInput(cusd.address, deployer).add64(POOL_RESERVE).encrypt();
      const tx = await Cusd.mint(lendingPool.address, seed.handles[0], seed.inputProof);
      await tx.wait();
      console.log(`LendingPool reserve minted: ${POOL_RESERVE} cUSD -> ${lendingPool.address}`);
    } catch (err) {
      console.log(`Skipped pool funding (fhevm plugin unavailable in this context): ${(err as Error).message}`);
      console.log(
        `To fund the pool manually: send cUSD to ${lendingPool.address} via 'pnpm exec hardhat veilfhe:fund-pool --amount 100000'`,
      );
    }
  }

  // Persist addresses for the frontend
  const out = {
    chainId: hre.network.config.chainId,
    network: hre.network.name,
    contracts: {
      CUSD: cusd.address,
      Payroll: payroll.address,
      IncomeOracle: incomeOracle.address,
      LendingPool: lendingPool.address,
    },
    auditor,
    deployer,
  };
  const frontendDir = path.resolve(__dirname, "../../frontend/lib");
  if (fs.existsSync(frontendDir)) {
    fs.writeFileSync(path.join(frontendDir, "addresses.json"), JSON.stringify(out, null, 2) + "\n");
    console.log(`Wrote addresses to frontend/lib/addresses.json`);
  }
  console.log(JSON.stringify(out, null, 2));
};

export default func;
func.id = "deploy_veilfhe";
func.tags = ["VeilFHE"];

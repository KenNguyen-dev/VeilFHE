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

  // Wire the oracle into Payroll (one-time call, idempotent for redeploys via hardhat-deploy)
  if (cusd.newlyDeployed || payroll.newlyDeployed || incomeOracle.newlyDeployed) {
    const PayrollContract = await hre.ethers.getContractAt("Payroll", payroll.address);
    const wired = await PayrollContract.incomeOracle();
    if (wired === hre.ethers.ZeroAddress) {
      const tx = await PayrollContract.setIncomeOracle(incomeOracle.address);
      await tx.wait();
      console.log(`Payroll.incomeOracle wired -> ${incomeOracle.address}`);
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

import { task } from "hardhat/config";

task("veilfhe:status", "Print deployed VeilFHE addresses + employer/auditor state").setAction(
  async (_args, hre) => {
    const payrollDeployment = await hre.deployments.get("Payroll");
    const oracleDeployment = await hre.deployments.get("IncomeOracle");
    const cusdDeployment = await hre.deployments.get("CUSD");
    const lendingPoolDeployment = await hre.deployments.get("LendingPool");
    const Payroll = await hre.ethers.getContractAt("Payroll", payrollDeployment.address);
    console.log({
      network: hre.network.name,
      CUSD: cusdDeployment.address,
      Payroll: payrollDeployment.address,
      IncomeOracle: oracleDeployment.address,
      LendingPool: lendingPoolDeployment.address,
      employer: await Payroll.employer(),
      auditor: await Payroll.auditor(),
      incomeOracle: await Payroll.incomeOracle(),
      employeeCount: (await Payroll.employeeCount()).toString(),
    });
  },
);

task("veilfhe:fund-pool", "Mint cUSD reserve into the LendingPool")
  .addOptionalParam("amount", "Amount of cUSD to mint", "100000")
  .setAction(async ({ amount }, hre) => {
    const cusdDep = await hre.deployments.get("CUSD");
    const poolDep = await hre.deployments.get("LendingPool");
    const Cusd = await hre.ethers.getContractAt("CUSD", cusdDep.address);
    const [signer] = await hre.ethers.getSigners();
    const enc = await hre.fhevm
      .createEncryptedInput(cusdDep.address, signer.address)
      .add64(parseInt(amount, 10))
      .encrypt();
    const tx = await Cusd.mint(poolDep.address, enc.handles[0], enc.inputProof);
    console.log(`mint(${poolDep.address}, ${amount}) tx: ${tx.hash}`);
    await tx.wait();
  });

task("veilfhe:fund-payroll", "Mint cUSD reserve into the Payroll contract (covers claim() disbursements)")
  .addOptionalParam("amount", "Amount of cUSD to mint", "1000000")
  .setAction(async ({ amount }, hre) => {
    if ((hre.fhevm as any).initializeCLIApi) await (hre.fhevm as any).initializeCLIApi();
    const cusdDep = await hre.deployments.get("CUSD");
    const payrollDep = await hre.deployments.get("Payroll");
    const Cusd = await hre.ethers.getContractAt("CUSD", cusdDep.address);
    const [signer] = await hre.ethers.getSigners();
    const enc = await hre.fhevm
      .createEncryptedInput(cusdDep.address, signer.address)
      .add64(parseInt(amount, 10))
      .encrypt();
    const tx = await Cusd.mint(payrollDep.address, enc.handles[0], enc.inputProof);
    console.log(`mint(${payrollDep.address}, ${amount}) tx: ${tx.hash}`);
    await tx.wait();
  });

task("veilfhe:add-employee", "Add an employee address")
  .addParam("address", "Employee EOA address")
  .setAction(async ({ address }, hre) => {
    const dep = await hre.deployments.get("Payroll");
    const Payroll = await hre.ethers.getContractAt("Payroll", dep.address);
    const tx = await Payroll.addEmployee(address);
    console.log(`addEmployee(${address}) tx: ${tx.hash}`);
    await tx.wait();
  });

task("veilfhe:set-salary", "Set an employee's encrypted salary")
  .addParam("employee", "Employee EOA address")
  .addParam("amount", "Salary amount in cUSD whole units")
  .setAction(async ({ employee, amount }, hre) => {
    const dep = await hre.deployments.get("Payroll");
    const Payroll = await hre.ethers.getContractAt("Payroll", dep.address);
    const [signer] = await hre.ethers.getSigners();
    const enc = await hre.fhevm
      .createEncryptedInput(dep.address, signer.address)
      .add64(parseInt(amount, 10))
      .encrypt();
    const tx = await Payroll.setSalary(employee, enc.handles[0], enc.inputProof);
    console.log(`setSalary(${employee}, ***) tx: ${tx.hash}`);
    await tx.wait();
  });

task("veilfhe:run-payroll", "Run payroll over all employees")
  .setAction(async (_args, hre) => {
    const dep = await hre.deployments.get("Payroll");
    const Payroll = await hre.ethers.getContractAt("Payroll", dep.address);
    const count = await Payroll.employeeCount();
    if (count === 0n) {
      console.log("no employees");
      return;
    }
    const tx = await Payroll.runPayroll(0, count);
    console.log(`runPayroll(0, ${count}) tx: ${tx.hash}`);
    await tx.wait();
  });

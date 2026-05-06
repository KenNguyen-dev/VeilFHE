import { task } from "hardhat/config";

task("veilfhe:status", "Print deployed VeilFHE addresses + employer/auditor state").setAction(
  async (_args, hre) => {
    const payrollDeployment = await hre.deployments.get("Payroll");
    const oracleDeployment = await hre.deployments.get("IncomeOracle");
    const cusdDeployment = await hre.deployments.get("CUSD");
    const Payroll = await hre.ethers.getContractAt("Payroll", payrollDeployment.address);
    console.log({
      network: hre.network.name,
      CUSD: cusdDeployment.address,
      Payroll: payrollDeployment.address,
      IncomeOracle: oracleDeployment.address,
      employer: await Payroll.employer(),
      auditor: await Payroll.auditor(),
      incomeOracle: await Payroll.incomeOracle(),
      employeeCount: (await Payroll.employeeCount()).toString(),
    });
  },
);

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

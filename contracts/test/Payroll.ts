import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { CUSD, CUSD__factory, Payroll, Payroll__factory } from "../types";

type Signers = {
  employer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
  auditor: HardhatEthersSigner;
  attacker: HardhatEthersSigner;
};

async function deployFixture(employer: HardhatEthersSigner, auditor: HardhatEthersSigner) {
  const cusdFactory = (await ethers.getContractFactory("CUSD", employer)) as CUSD__factory;
  const cusd = (await cusdFactory.deploy(employer.address)) as CUSD;
  const cusdAddr = await cusd.getAddress();

  const payrollFactory = (await ethers.getContractFactory("Payroll", employer)) as Payroll__factory;
  const payroll = (await payrollFactory.deploy(cusdAddr, auditor.address)) as Payroll;
  const payrollAddr = await payroll.getAddress();

  // Fund the Payroll contract with cUSD so claim() can transfer
  const seed = await fhevm
    .createEncryptedInput(cusdAddr, employer.address)
    .add64(1_000_000)
    .encrypt();
  await (await cusd.connect(employer).mint(payrollAddr, seed.handles[0], seed.inputProof)).wait();

  return { cusd, cusdAddr, payroll, payrollAddr };
}

async function setSalary(
  payroll: Payroll,
  payrollAddr: string,
  employer: HardhatEthersSigner,
  employee: string,
  amount: number,
) {
  const enc = await fhevm.createEncryptedInput(payrollAddr, employer.address).add64(amount).encrypt();
  await (await payroll.connect(employer).setSalary(employee, enc.handles[0], enc.inputProof)).wait();
}

describe("Payroll", function () {
  let signers: Signers;

  before(async function () {
    const s = await ethers.getSigners();
    signers = { employer: s[0], alice: s[1], bob: s[2], auditor: s[3], attacker: s[4] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("Tests must run in fhEVM mock mode");
      this.skip();
    }
  });

  it("deploys with auditor and rejects zero auditor", async function () {
    const { payroll } = await deployFixture(signers.employer, signers.auditor);
    expect(await payroll.auditor()).to.eq(signers.auditor.address);
    expect(await payroll.employer()).to.eq(signers.employer.address);

    const cusdFactory = (await ethers.getContractFactory("CUSD", signers.employer)) as CUSD__factory;
    const cusd = await cusdFactory.deploy(signers.employer.address);
    const payrollFactory = (await ethers.getContractFactory("Payroll", signers.employer)) as Payroll__factory;
    await expect(payrollFactory.deploy(await cusd.getAddress(), ethers.ZeroAddress)).to.be.revertedWithCustomError(
      payrollFactory,
      "AuditorRequired",
    );
  });

  it("only employer can manage employees and set salaries", async function () {
    const { payroll } = await deployFixture(signers.employer, signers.auditor);
    await expect(payroll.connect(signers.attacker).addEmployee(signers.alice.address)).to.be.revertedWithCustomError(
      payroll,
      "NotEmployer",
    );
  });

  it("setSalary stores ciphertext and grants ACL to employee + auditor (but not other employees)", async function () {
    const { payroll, payrollAddr } = await deployFixture(signers.employer, signers.auditor);
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await (await payroll.connect(signers.employer).addEmployee(signers.bob.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5000);

    const aliceSalary = await payroll.salaryOf(signers.alice.address);

    // Alice can decrypt her own salary
    const aliceClear = await fhevm.userDecryptEuint(FhevmType.euint64, aliceSalary, payrollAddr, signers.alice);
    expect(aliceClear).to.eq(5000n);

    // Auditor can decrypt Alice's salary
    const auditorClear = await fhevm.userDecryptEuint(FhevmType.euint64, aliceSalary, payrollAddr, signers.auditor);
    expect(auditorClear).to.eq(5000n);

    // Bob (different employee) CANNOT decrypt Alice's salary
    let bobThrew = false;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint64, aliceSalary, payrollAddr, signers.bob);
    } catch {
      bobThrew = true;
    }
    expect(bobThrew, "Bob should not be able to decrypt Alice's salary").to.eq(true);
  });

  it("runPayroll accrues each employee's salary", async function () {
    const { payroll, payrollAddr } = await deployFixture(signers.employer, signers.auditor);
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await (await payroll.connect(signers.employer).addEmployee(signers.bob.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5000);
    await setSalary(payroll, payrollAddr, signers.employer, signers.bob.address, 3500);

    await (await payroll.connect(signers.employer).runPayroll(0, 2)).wait();
    await (await payroll.connect(signers.employer).runPayroll(0, 2)).wait();

    const aliceAccrued = await payroll.accruedOf(signers.alice.address);
    const aliceClear = await fhevm.userDecryptEuint(FhevmType.euint64, aliceAccrued, payrollAddr, signers.alice);
    expect(aliceClear).to.eq(10000n);
  });

  it("claim transfers cUSD and zeroes accrued", async function () {
    const { cusd, cusdAddr, payroll, payrollAddr } = await deployFixture(signers.employer, signers.auditor);
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5000);
    await (await payroll.connect(signers.employer).runPayroll(0, 1)).wait();

    await (await payroll.connect(signers.alice).claim()).wait();

    const aliceBalance = await cusd.confidentialBalanceOf(signers.alice.address);
    const aliceClear = await fhevm.userDecryptEuint(FhevmType.euint64, aliceBalance, cusdAddr, signers.alice);
    expect(aliceClear).to.eq(5000n);

    // claim() clears accrued by writing bytes32(0) directly (HCU optimization),
    // so the handle is uninitialized after a successful claim.
    const aliceAccrued = await payroll.accruedOf(signers.alice.address);
    expect(aliceAccrued).to.eq(ethers.ZeroHash);
  });

  it("paused employee is skipped in runPayroll and cannot claim", async function () {
    const { payroll, payrollAddr } = await deployFixture(signers.employer, signers.auditor);
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5000);

    await (await payroll.connect(signers.employer).pauseEmployee(signers.alice.address, true)).wait();
    await (await payroll.connect(signers.employer).runPayroll(0, 1)).wait();

    const aliceAccrued = await payroll.accruedOf(signers.alice.address);
    // accrued was never initialized for Alice — handle is zero bytes32
    expect(aliceAccrued).to.eq(ethers.ZeroHash);

    await expect(payroll.connect(signers.alice).claim()).to.be.revertedWithCustomError(
      payroll,
      "EmployeePausedError",
    );
  });

  it("setAuditor rotation re-grants ACL on existing salaries", async function () {
    const { payroll, payrollAddr } = await deployFixture(signers.employer, signers.auditor);
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5000);

    const newAuditor = signers.attacker;
    await (await payroll.connect(signers.employer).setAuditor(newAuditor.address)).wait();

    const aliceSalary = await payroll.salaryOf(signers.alice.address);
    const newAuditorClear = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      aliceSalary,
      payrollAddr,
      newAuditor,
    );
    expect(newAuditorClear).to.eq(5000n);
  });
});

import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import {
  CUSD,
  CUSD__factory,
  IncomeOracle,
  IncomeOracle__factory,
  Payroll,
  Payroll__factory,
} from "../types";

type Signers = {
  employer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  auditor: HardhatEthersSigner;
};

async function deployStack(employer: HardhatEthersSigner, auditor: HardhatEthersSigner) {
  const cusdFactory = (await ethers.getContractFactory("CUSD", employer)) as CUSD__factory;
  const cusd = (await cusdFactory.deploy(employer.address)) as CUSD;

  const payrollFactory = (await ethers.getContractFactory("Payroll", employer)) as Payroll__factory;
  const payroll = (await payrollFactory.deploy(await cusd.getAddress(), auditor.address)) as Payroll;
  const payrollAddr = await payroll.getAddress();

  const oracleFactory = (await ethers.getContractFactory("IncomeOracle", employer)) as IncomeOracle__factory;
  const oracle = (await oracleFactory.deploy(payrollAddr)) as IncomeOracle;
  const oracleAddr = await oracle.getAddress();

  // Wire the oracle BEFORE setting any salaries so the salary-handle ACL grants include the oracle
  await (await payroll.connect(employer).setIncomeOracle(oracleAddr)).wait();

  return { cusd, payroll, payrollAddr, oracle, oracleAddr };
}

describe("IncomeOracle", function () {
  let signers: Signers;

  before(async function () {
    const s = await ethers.getSigners();
    signers = { employer: s[0], alice: s[1], auditor: s[3] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("Tests must run in fhEVM mock mode");
      this.skip();
    }
  });

  async function setupAlice(salary: number) {
    const { payroll, payrollAddr, oracle, oracleAddr } = await deployStack(signers.employer, signers.auditor);
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();

    const enc = await fhevm
      .createEncryptedInput(payrollAddr, signers.employer.address)
      .add64(salary)
      .encrypt();
    await (
      await payroll.connect(signers.employer).setSalary(signers.alice.address, enc.handles[0], enc.inputProof)
    ).wait();

    return { payroll, payrollAddr, oracle, oracleAddr };
  }

  it("issues a TRUE proof when salary >= threshold", async function () {
    const { oracle } = await setupAlice(5000);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4000)).wait();

    const rec = await oracle.getProof(signers.alice.address, 4000);
    expect(rec.handle).to.not.eq(ethers.ZeroHash);
    expect(rec.issuedAt).to.be.greaterThan(0n);

    const clear = await fhevm.publicDecryptEbool(rec.handle);
    expect(clear).to.eq(true);
  });

  it("issues a FALSE proof when salary < threshold", async function () {
    const { oracle } = await setupAlice(5000);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(10000)).wait();

    const rec = await oracle.getProof(signers.alice.address, 10000);
    const clear = await fhevm.publicDecryptEbool(rec.handle);
    expect(clear).to.eq(false);
  });

  it("isFresh returns false for missing proofs and true for recent ones", async function () {
    const { oracle } = await setupAlice(5000);
    expect(await oracle.isFresh(signers.alice.address, 4000)).to.eq(false);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4000)).wait();
    expect(await oracle.isFresh(signers.alice.address, 4000)).to.eq(true);
  });

  it("reverts for non-employees", async function () {
    const { oracle } = await deployStack(signers.employer, signers.auditor);
    await expect(oracle.connect(signers.alice).proveIncomeAtLeast(1000)).to.be.revertedWithCustomError(
      oracle,
      "UnknownEmployee",
    );
  });

  it("issues a TRUE range proof when low <= salary <= high", async function () {
    const { oracle } = await setupAlice(5000);
    await (await oracle.connect(signers.alice).proveIncomeBetween(3000, 7000)).wait();
    const rec = await oracle.getRangeProof(signers.alice.address, 3000, 7000);
    expect(rec.handle).to.not.eq(ethers.ZeroHash);
    expect(rec.issuedAt).to.be.greaterThan(0n);

    const clear = await fhevm.publicDecryptEbool(rec.handle);
    expect(clear).to.eq(true);
  });

  it("issues a FALSE range proof when salary > high", async function () {
    const { oracle } = await setupAlice(8000);
    await (await oracle.connect(signers.alice).proveIncomeBetween(3000, 7000)).wait();
    const rec = await oracle.getRangeProof(signers.alice.address, 3000, 7000);

    const clear = await fhevm.publicDecryptEbool(rec.handle);
    expect(clear).to.eq(false);
  });

  it("issues a FALSE range proof when salary < low", async function () {
    const { oracle } = await setupAlice(2000);
    await (await oracle.connect(signers.alice).proveIncomeBetween(3000, 7000)).wait();
    const rec = await oracle.getRangeProof(signers.alice.address, 3000, 7000);

    const clear = await fhevm.publicDecryptEbool(rec.handle);
    expect(clear).to.eq(false);
  });

  it("setIncomeOracle rotation re-grants ACL so a new oracle reads existing salaries", async function () {
    const { payroll, payrollAddr } = await setupAlice(5000);

    // Deploy a brand-new oracle and rotate Payroll's wiring to it.
    const oracleFactory = (await ethers.getContractFactory(
      "IncomeOracle",
      signers.employer,
    )) as IncomeOracle__factory;
    const newOracle = (await oracleFactory.deploy(payrollAddr)) as IncomeOracle;
    await (await payroll.connect(signers.employer).setIncomeOracle(await newOracle.getAddress())).wait();

    // Alice issues a proof through the NEW oracle — which only works if ACL was re-granted.
    await (await newOracle.connect(signers.alice).proveIncomeAtLeast(4000)).wait();
    const rec = await newOracle.getProof(signers.alice.address, 4000);
    const clear = await fhevm.publicDecryptEbool(rec.handle);
    expect(clear).to.eq(true);
  });
});

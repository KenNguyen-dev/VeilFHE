import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm, network } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";
import {
  CUSD,
  CUSD__factory,
  IncomeOracle,
  IncomeOracle__factory,
  LendingPool,
  LendingPool__factory,
  Payroll,
  Payroll__factory,
} from "../types";

type Signers = {
  employer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
  auditor: HardhatEthersSigner;
};

const MAX_U64 = (1n << 64n) - 1n;
const DEFAULT_MAX_LOAN_PER_PROOF = 50_000;

async function deployFullStack(
  employer: HardhatEthersSigner,
  auditor: HardhatEthersSigner,
  poolReserve: number,
  options: { maxLoanPerProof?: number; lenderAllowance?: { lender: string; cap: bigint }[] } = {},
) {
  const cusdFactory = (await ethers.getContractFactory("CUSD", employer)) as CUSD__factory;
  const cusd = (await cusdFactory.deploy(employer.address)) as CUSD;
  const cusdAddr = await cusd.getAddress();

  const payrollFactory = (await ethers.getContractFactory("Payroll", employer)) as Payroll__factory;
  const payroll = (await payrollFactory.deploy(cusdAddr, auditor.address)) as Payroll;
  const payrollAddr = await payroll.getAddress();

  const oracleFactory = (await ethers.getContractFactory("IncomeOracle", employer)) as IncomeOracle__factory;
  const oracle = (await oracleFactory.deploy(payrollAddr)) as IncomeOracle;
  const oracleAddr = await oracle.getAddress();

  await (await payroll.connect(employer).setIncomeOracle(oracleAddr)).wait();

  const poolFactory = (await ethers.getContractFactory("LendingPool", employer)) as LendingPool__factory;
  const pool = (await poolFactory.deploy(
    cusdAddr,
    oracleAddr,
    employer.address,
    options.maxLoanPerProof ?? DEFAULT_MAX_LOAN_PER_PROOF,
  )) as LendingPool;
  const poolAddr = await pool.getAddress();

  // Pre-fund the pool with cUSD reserve.
  const seed = await fhevm.createEncryptedInput(cusdAddr, employer.address).add64(poolReserve).encrypt();
  await (await cusd.connect(employer).mint(poolAddr, seed.handles[0], seed.inputProof)).wait();

  // Issue lender allowances. Default: every signer that exists in tests gets uint64.max
  // unless caller overrides.
  const allowances = options.lenderAllowance ?? [];
  for (const { lender, cap } of allowances) {
    await (await pool.connect(employer).setLenderAllowance(lender, cap)).wait();
  }

  return { cusd, cusdAddr, payroll, payrollAddr, oracle, oracleAddr, pool, poolAddr };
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

async function encryptPrincipal(poolAddr: string, lender: HardhatEthersSigner, amount: number) {
  return fhevm.createEncryptedInput(poolAddr, lender.address).add64(amount).encrypt();
}

describe("LendingPool", function () {
  let signers: Signers;

  before(async function () {
    const s = await ethers.getSigners();
    signers = { employer: s[0], alice: s[1], bob: s[2], auditor: s[3] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("Tests must run in fhEVM mock mode");
      this.skip();
    }
  });

  it("disburses cUSD to borrower when proof is fresh and TRUE", async function () {
    const { cusd, cusdAddr, payroll, payrollAddr, oracle, pool, poolAddr } = await deployFullStack(
      signers.employer,
      signers.auditor,
      20_000,
      { lenderAllowance: [{ lender: signers.alice.address, cap: MAX_U64 }] },
    );
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5_000);

    // Alice issues a $4K threshold proof.
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4_000)).wait();
    const rec = await oracle.getProof(signers.alice.address, 4_000);

    // Lender (Alice herself in the demo) fetches the public-decrypt bytes off-chain.
    const dec = await fhevm.publicDecrypt([rec.handle]);
    expect(dec.clearValues[rec.handle]).to.eq(true);

    // Lender encrypts a $5K loan principal targeting the pool.
    const enc = await encryptPrincipal(poolAddr, signers.alice, 5_000);

    await (
      await pool
        .connect(signers.alice)
        .approveLoan(
          signers.alice.address,
          4_000,
          5_000,
          enc.handles[0],
          enc.inputProof,
          dec.abiEncodedClearValues,
          dec.decryptionProof,
        )
    ).wait();

    // Alice's confidential cUSD balance should now hold the $5K loan.
    const aliceBalance = await cusd.confidentialBalanceOf(signers.alice.address);
    const aliceClear = await fhevm.userDecryptEuint(FhevmType.euint64, aliceBalance, cusdAddr, signers.alice);
    expect(aliceClear).to.eq(5_000n);

    // Loan record exists.
    expect(await pool.loanCount()).to.eq(1n);
    const loan = await pool.getLoan(1);
    expect(loan.borrower).to.eq(signers.alice.address);
    expect(loan.lender).to.eq(signers.alice.address);
    expect(loan.threshold).to.eq(4_000n);
    expect(loan.declaredPrincipal).to.eq(5_000n);
    expect(loan.principalHandle).to.not.eq(ethers.ZeroHash);

    // Lender consumption tracked.
    expect(await pool.lenderConsumed(signers.alice.address)).to.eq(5_000n);
  });

  it("reverts with NoProof when no proof was issued", async function () {
    const { pool, poolAddr } = await deployFullStack(signers.employer, signers.auditor, 10_000);
    const enc = await encryptPrincipal(poolAddr, signers.alice, 1_000);
    // Synthesize plausible proof bytes; they should never be examined because
    // the contract reverts on `NoProof` before reaching `checkSignatures`.
    const dummyClear = ethers.AbiCoder.defaultAbiCoder().encode(["bool"], [true]);
    const dummyProof = "0x00";
    await expect(
      pool
        .connect(signers.alice)
        .approveLoan(
          signers.alice.address,
          4_000,
          1_000,
          enc.handles[0],
          enc.inputProof,
          dummyClear,
          dummyProof,
        ),
    ).to.be.revertedWithCustomError(pool, "NoProof");
  });

  it("reverts with StaleProof past MAX_PROOF_AGE", async function () {
    const { payroll, payrollAddr, oracle, pool, poolAddr } = await deployFullStack(
      signers.employer,
      signers.auditor,
      20_000,
    );
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5_000);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4_000)).wait();
    const rec = await oracle.getProof(signers.alice.address, 4_000);
    const dec = await fhevm.publicDecrypt([rec.handle]);
    const enc = await encryptPrincipal(poolAddr, signers.alice, 1_000);

    // Fast-forward 25 hours to push the proof past the 24h staleness window.
    await network.provider.send("evm_increaseTime", [25 * 60 * 60]);
    await network.provider.send("evm_mine");

    await expect(
      pool
        .connect(signers.alice)
        .approveLoan(
          signers.alice.address,
          4_000,
          1_000,
          enc.handles[0],
          enc.inputProof,
          dec.abiEncodedClearValues,
          dec.decryptionProof,
        ),
    ).to.be.revertedWithCustomError(pool, "StaleProof");
  });

  it("reverts with IncomeBelowThreshold when proof boolean is FALSE", async function () {
    const { payroll, payrollAddr, oracle, pool, poolAddr } = await deployFullStack(
      signers.employer,
      signers.auditor,
      20_000,
    );
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 1_000);

    // Alice's salary $1K is < threshold $4K → proof boolean is false.
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4_000)).wait();
    const rec = await oracle.getProof(signers.alice.address, 4_000);
    const dec = await fhevm.publicDecrypt([rec.handle]);
    expect(dec.clearValues[rec.handle]).to.eq(false);

    const enc = await encryptPrincipal(poolAddr, signers.alice, 1_000);
    await expect(
      pool
        .connect(signers.alice)
        .approveLoan(
          signers.alice.address,
          4_000,
          1_000,
          enc.handles[0],
          enc.inputProof,
          dec.abiEncodedClearValues,
          dec.decryptionProof,
        ),
    ).to.be.revertedWithCustomError(pool, "IncomeBelowThreshold");
  });

  it("reverts when decryptionProof is tampered", async function () {
    const { payroll, payrollAddr, oracle, pool, poolAddr } = await deployFullStack(
      signers.employer,
      signers.auditor,
      20_000,
    );
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5_000);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4_000)).wait();
    const rec = await oracle.getProof(signers.alice.address, 4_000);
    const dec = await fhevm.publicDecrypt([rec.handle]);

    // Flip a byte in the decryptionProof to invalidate at least one signature.
    const tampered = ethers.concat([
      ethers.dataSlice(dec.decryptionProof, 0, 1),
      // Replace byte 1 with its bitwise complement.
      "0x" + (parseInt(dec.decryptionProof.slice(4, 6), 16) ^ 0xff).toString(16).padStart(2, "0"),
      ethers.dataSlice(dec.decryptionProof, 2),
    ]);

    const enc = await encryptPrincipal(poolAddr, signers.alice, 1_000);
    await expect(
      pool
        .connect(signers.alice)
        .approveLoan(
          signers.alice.address,
          4_000,
          1_000,
          enc.handles[0],
          enc.inputProof,
          dec.abiEncodedClearValues,
          tampered,
        ),
    ).to.be.reverted;
  });

  it("emits LoanApproved with correct fields", async function () {
    const { payroll, payrollAddr, oracle, pool, poolAddr } = await deployFullStack(
      signers.employer,
      signers.auditor,
      20_000,
      { lenderAllowance: [{ lender: signers.alice.address, cap: MAX_U64 }] },
    );
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5_000);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4_000)).wait();
    const rec = await oracle.getProof(signers.alice.address, 4_000);
    const dec = await fhevm.publicDecrypt([rec.handle]);
    const enc = await encryptPrincipal(poolAddr, signers.alice, 5_000);

    await expect(
      pool
        .connect(signers.alice)
        .approveLoan(
          signers.alice.address,
          4_000,
          5_000,
          enc.handles[0],
          enc.inputProof,
          dec.abiEncodedClearValues,
          dec.decryptionProof,
        ),
    )
      .to.emit(pool, "LoanApproved")
      .withArgs(
        1n,
        signers.alice.address,
        signers.alice.address,
        4_000n,
        5_000n,
        anyBytes32(),
        anyUint64(),
      );

    const ids = await pool.loansByBorrower(signers.alice.address);
    expect(ids.length).to.eq(1);
    expect(ids[0]).to.eq(1n);
  });

  it("reverts when declaredPrincipal exceeds maxLoanPerProof", async function () {
    const { payroll, payrollAddr, oracle, pool, poolAddr } = await deployFullStack(
      signers.employer,
      signers.auditor,
      200_000,
      {
        maxLoanPerProof: 10_000,
        lenderAllowance: [{ lender: signers.alice.address, cap: MAX_U64 }],
      },
    );
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 100_000);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4_000)).wait();
    const rec = await oracle.getProof(signers.alice.address, 4_000);
    const dec = await fhevm.publicDecrypt([rec.handle]);
    const enc = await encryptPrincipal(poolAddr, signers.alice, 20_000);

    await expect(
      pool
        .connect(signers.alice)
        .approveLoan(
          signers.alice.address,
          4_000,
          20_000, // exceeds maxLoanPerProof = 10_000
          enc.handles[0],
          enc.inputProof,
          dec.abiEncodedClearValues,
          dec.decryptionProof,
        ),
    )
      .to.be.revertedWithCustomError(pool, "LoanCapExceeded")
      .withArgs(20_000n, 10_000n);
  });

  it("reverts when declaredPrincipal exceeds 12 × threshold", async function () {
    const { payroll, payrollAddr, oracle, pool, poolAddr } = await deployFullStack(
      signers.employer,
      signers.auditor,
      200_000,
      {
        maxLoanPerProof: 1_000_000,
        lenderAllowance: [{ lender: signers.alice.address, cap: MAX_U64 }],
      },
    );
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5_000);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4_000)).wait();
    const rec = await oracle.getProof(signers.alice.address, 4_000);
    const dec = await fhevm.publicDecrypt([rec.handle]);
    const enc = await encryptPrincipal(poolAddr, signers.alice, 60_000);

    // 12 * 4_000 = 48_000 ratio cap
    await expect(
      pool
        .connect(signers.alice)
        .approveLoan(
          signers.alice.address,
          4_000,
          60_000,
          enc.handles[0],
          enc.inputProof,
          dec.abiEncodedClearValues,
          dec.decryptionProof,
        ),
    )
      .to.be.revertedWithCustomError(pool, "LoanCapExceeded")
      .withArgs(60_000n, 48_000n);
  });

  it("reverts when lender allowance is exhausted", async function () {
    const { payroll, payrollAddr, oracle, pool, poolAddr } = await deployFullStack(
      signers.employer,
      signers.auditor,
      200_000,
      { lenderAllowance: [{ lender: signers.alice.address, cap: 3_000n }] },
    );
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5_000);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4_000)).wait();
    const rec = await oracle.getProof(signers.alice.address, 4_000);
    const dec = await fhevm.publicDecrypt([rec.handle]);
    const enc = await encryptPrincipal(poolAddr, signers.alice, 5_000);

    await expect(
      pool
        .connect(signers.alice)
        .approveLoan(
          signers.alice.address,
          4_000,
          5_000, // > allowance(3_000)
          enc.handles[0],
          enc.inputProof,
          dec.abiEncodedClearValues,
          dec.decryptionProof,
        ),
    )
      .to.be.revertedWithCustomError(pool, "LenderAllowanceExceeded")
      .withArgs(5_000n, 3_000n);
  });

  it("borrower can userDecrypt the principal handle from the loan record", async function () {
    const { payroll, payrollAddr, oracle, pool, poolAddr } = await deployFullStack(
      signers.employer,
      signers.auditor,
      20_000,
      { lenderAllowance: [{ lender: signers.bob.address, cap: MAX_U64 }] },
    );
    await (await payroll.connect(signers.employer).addEmployee(signers.alice.address)).wait();
    await setSalary(payroll, payrollAddr, signers.employer, signers.alice.address, 5_000);
    await (await oracle.connect(signers.alice).proveIncomeAtLeast(4_000)).wait();
    const rec = await oracle.getProof(signers.alice.address, 4_000);
    const dec = await fhevm.publicDecrypt([rec.handle]);
    // Bob is the lender; Alice is the borrower. Both should be able to decrypt
    // the transferred principal handle thanks to the ACL grants in `_disburse`.
    const enc = await encryptPrincipal(poolAddr, signers.bob, 5_000);

    await (
      await pool
        .connect(signers.bob)
        .approveLoan(
          signers.alice.address,
          4_000,
          5_000,
          enc.handles[0],
          enc.inputProof,
          dec.abiEncodedClearValues,
          dec.decryptionProof,
        )
    ).wait();

    const loan = await pool.getLoan(1);
    const poolAddrStr = await pool.getAddress();

    // Borrower decrypts principal.
    const aliceClear = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      loan.principalHandle,
      poolAddrStr,
      signers.alice,
    );
    expect(aliceClear).to.eq(5_000n);

    // Lender decrypts principal.
    const bobClear = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      loan.principalHandle,
      poolAddrStr,
      signers.bob,
    );
    expect(bobClear).to.eq(5_000n);
  });
});

// Helpers for chai matchers
function anyBytes32() {
  return (v: string) => typeof v === "string" && v.startsWith("0x") && v.length === 66;
}
function anyUint64() {
  return (v: bigint) => typeof v === "bigint" && v > 0n;
}

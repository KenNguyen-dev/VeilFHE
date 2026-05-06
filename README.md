# VeilFHE

**Confidential income. Trustless lending. One primitive. Built on the [Zama Protocol](https://docs.zama.org).**

Confidential payroll already works on Ethereum mainnet. Bron is doing it. So are at least half a dozen hackathon projects (Blindroll, DripPay, BlocPaie, Paychain, cPay…). They all hit the same wall:

> *"On-chain confidential payroll is great, but employees still need to prove their income to banks, landlords, embassies, and lenders — and **every existing FHE payroll system fails here** because the salary is confidential but unverifiable to third parties."*
>
> — Zama Developer Program, Builder Track [bounty description](https://community.zama.org/c/bounty-track/)

VeilFHE closes that gap with two contracts that compose:

1. **`IncomeOracle.proveIncomeAtLeast(threshold)`** — issues a publicly-decryptable, KMS-signed `ebool` attesting the encrypted salary is ≥ threshold. Replay-protected with a 24h staleness window.
2. **`LendingPool.approveLoan(borrower, threshold, encPrincipal, …, abiEncodedClearValues, decryptionProof)`** — consumes the proof on-chain via `FHE.checkSignatures(...)` and disburses confidential cUSD. Trustless: a borrower can't get a loan without a fresh, KMS-quorum-signed proof; nobody can forge one.

Other Zama submissions stop at "encrypted salaries." VeilFHE is the only one that closes the loop with an on-chain trustless verifier — and hits two bounty tracks (Income Proof + Confidential Lending) with one repo.

> Submission for the **Zama Confidential Finance Bounty** — May 2026. Deadline 2026-05-10 23:59 AOE.

---

## What it does

```
1. Employer  →  encrypts a salary, sets it on-chain
2. Employee  →  decrypts only their own salary client-side; issues threshold proofs
3. Auditor   →  decrypts every salary (ACL granted by construction, not trust)
4. Verifier  →  reads "earns ≥ $4,000?" with a public KMS-signed proof, walletless
5. Lender    →  smart-contract verifies the same proof on-chain via FHE.checkSignatures
                and disburses confidential cUSD to the borrower — trustless, no KYC tx
```

Same encrypted state on-chain. Five different parties. Five different views. All governed by ACL grants in Solidity — and a KMS quorum the EVM itself can verify.

### Issue · Prove · Consume

```
┌────────────┐    ┌────────────┐    ┌────────────┐
│ Payroll    │ →  │IncomeOracle│ →  │LendingPool │ → cUSD to borrower
│ (issuer)   │    │ (proof)    │    │ (consumer) │
└────────────┘    └────────────┘    └────────────┘
   encrypted          ebool +           FHE.checkSignatures
   salary             KMS sig           reverts on bad proof
```

The income proof is a primitive, not a payroll feature. Any one of the three can be swapped (different issuer, different consumer) without changing the others.

### The income-proof primitive

```solidity
// IncomeOracle.sol
function proveIncomeAtLeast(uint64 threshold) external returns (bytes32 handle) {
    euint64 salary = payroll.salaryOf(msg.sender);
    ebool   ok     = FHE.ge(salary, FHE.asEuint64(threshold));
    FHE.allowThis(ok);
    FHE.makePubliclyDecryptable(ok);
    proofs[msg.sender][threshold] = ProofRecord({
        handle: FHE.toBytes32(ok),
        issuedAt: uint64(block.timestamp),
        employer: payroll.employer()
    });
}
```

Verifier (any third party with the URL) calls `instance.publicDecrypt([handle])` via the relayer SDK. The relayer returns the boolean cleartext + a KMS quorum signature. **Replay protection** is built in: every proof carries an `issuedAt` timestamp; verifiers reject proofs older than 24 hours.

### Trustless on-chain consumption

```solidity
// LendingPool.sol — the proof actually being consumed, not just claimed
function approveLoan(
    address borrower,
    uint64 threshold,
    externalEuint64 encryptedPrincipal,
    bytes calldata inputProof,
    bytes calldata abiEncodedCleartexts,
    bytes calldata decryptionProof
) external nonReentrant returns (uint256 loanId) {
    _verifyProof(borrower, threshold, abiEncodedCleartexts, decryptionProof);
    bytes32 principalHandle = _disburse(borrower, encryptedPrincipal, inputProof);
    loanId = _recordLoan(borrower, threshold, principalHandle);
}

function _verifyProof(...) private {
    IncomeOracle.ProofRecord memory rec = oracle.getProof(borrower, threshold);
    if (rec.issuedAt == 0) revert NoProof(borrower, threshold);
    if (block.timestamp - rec.issuedAt > oracle.MAX_PROOF_AGE())
        revert StaleProof(rec.issuedAt, ...);

    bytes32[] memory handles = new bytes32[](1);
    handles[0] = rec.handle;
    FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);
    //   ↑ reverts on InvalidKMSSignatures, emits PublicDecryptionVerified

    if (!abi.decode(abiEncodedCleartexts, (bool)))
        revert IncomeBelowThreshold(...);
}
```

Test #5 in `LendingPool.ts` proves the verification is real, not just claimed: flip a single byte in `decryptionProof` and the tx reverts.

---

## How this is different from prior work

This is a crowded space. Being honest about that:

| Prior project | What it does | What's missing |
|---|---|---|
| **[Bron + Zama mainnet payroll](https://www.zama.org/post/the-first-confidential-payroll-on-ethereum-mainnet)** (Jan 2026, production) | First confidential payroll on Ethereum mainnet via cUSDT. | No income-proof primitive — the salary is confidential to everyone outside the company. |
| **[Blindroll](https://community.zama.org/t/blindroll-encrypted-onchain-payroll-via-fhevm/4348)** (Mar 2026) | Confidential payroll with employer-grant auditor role. | No income proof. |
| **[BlocPaie](https://community.zama.org/t/blocpaie-gasless-confidential-on-chain-payroll-powered-by-zama-fhevm/4340)** (Mar 2026) | Gasless confidential payroll, ACL-based auditor. | "ZK audit proofs" roadmapped, not implemented. |
| **[DripPay](https://community.zama.org/t/drippay-confidential-onchain-payroll-with-fhe/4339)** (Mar 2026) | Privacy-first batch payroll with PDF payslips. | No auditor, no income proof. |
| **[Paychain](https://www.zama.org/post/announcing-the-developer-program-mainnet-season-1-winners)** (Season 1 winner) | Non-custodial payroll SaaS, GDPR-by-design. | No income proof. |
| **[TrustScore](https://community.zama.org/t/trustscore-confidential-credit-scoring-and-salary-benchmarking-on-fhevm-season-2-builder-track/4397)** | Selective disclosure of income/savings to specific lender addresses. | Not a threshold proof — each verifier needs its own ACL grant tx, no public verifier URL, no staleness window. |

**Where VeilFHE adds new ground:**

- ✅ Threshold proof primitive (`FHE.ge` + public decryption + KMS signature) — implemented and live on Sepolia, not roadmapped.
- ✅ **Public verifier URL** — `/verify/[employee]/[threshold]` works without a wallet. Anyone with the link gets a KMS-signed ✅/❌. No prior FHE payroll project ships this.
- ✅ **On-chain trustless consumer** — `LendingPool.approveLoan` calls `FHE.checkSignatures` and disburses confidential cUSD only when the KMS quorum verifies. **No other Zama bounty submission has this.** The income proof is genuinely consumable by other smart contracts, not just by humans clicking links.
- ✅ Explicit **replay protection** with `issuedAt` + 24h staleness window enforced both by the off-chain verifier and the on-chain LendingPool.
- ✅ **Auditor rotation that re-grants ACL** on every existing salary handle in one tx. Most "auditor" implementations grant ACL only at `setSalary` time — rotation silently breaks visibility into historical state.
- ✅ **Hits two bounty tracks with one repo** — Income Proof (the primitive) + Confidential Lending (the consumer). The lending pool is not a separate product; it's the proof's natural continuation.

What VeilFHE deliberately does **not** try to win on:

- Mainnet readiness — Bron has us beat there.
- Gasless UX — BlocPaie and others have account-abstracted flows.
- Document workflow integration (ISO 20022 import, payslip PDFs) — DripPay and cPay solve those.

---

## Architecture

```
@openzeppelin/confidential-contracts (ERC-7984)
    │  encrypted balances, FHESafeMath
    ▼
contracts/
├── CUSD.sol              ERC-7984 stablecoin (DEMO faucet — production wraps real USDC)
├── Payroll.sol           Per-employer payroll book; ACL-gated salaries; nonReentrant claim
├── IncomeOracle.sol      Replay-protected publicly-decryptable threshold proofs    ★
└── LendingPool.sol       Trustless on-chain consumer; FHE.checkSignatures + cUSD   ★★

frontend/                 Next.js 14 + Tailwind + shadcn-style UI + wagmi/viem
                          + @zama-fhe/relayer-sdk (web ESM entry, dynamic-imported)
├── /                     Landing — "Issue · Prove · Consume" hero + 5-role grid
├── /employer             Set salaries, run payroll, fund pool, rotate auditor, pause employee
├── /employee             Decrypt own salary + accrued, claim, generate proof URL with countdown
├── /auditor              Paginated decrypt of all salaries, CSV export
├── /verify/[emp]/[thr]   ★ Walletless proof verifier; surfaces on-chain bytes; KMS tooltip
└── /lender/[emp]/[thr]   ★★ Wallet-gated lender flow: encrypts principal, calls approveLoan
```

★ = the income-proof contribution. ★★ = the on-chain trustless consumer. The rest exists to make the primitive demonstrable end-to-end.

### ACL grants per ciphertext

| Ciphertext              | Granted to                                    |
| ----------------------- | --------------------------------------------- |
| `salaries[employee]`    | self (Payroll), employee, auditor, IncomeOracle |
| `accrued[employee]`     | self (Payroll), employee, auditor             |
| Income-proof boolean    | self (IncomeOracle), then `makePubliclyDecryptable` |
| Loan principal (ebool returned by `cusd.confidentialTransfer`) | self (LendingPool), cUSD; cUSD's internal ACL extends to the borrower |

### Security choices

- **Auditor is structurally enforced** — `Payroll` cannot deploy with `auditor == address(0)`. Rotation re-grants ACL on every existing salary handle in one tx, so the new auditor sees historical state immediately.
- **Income-proof replay protection** — `(employee, threshold)` proofs carry an `issuedAt`; the verifier rejects > 24h.
- **Reentrancy** — `claim()` follows checks-effects-interactions and uses OpenZeppelin's `ReentrancyGuard`. ERC-7984 transfers can hook recipients.
- **Gas-bounded payroll** — `runPayroll(start, end)` is paginated; UI calls multiple txs for large companies (each `FHE.add` ≈ 150–300k gas).
- **Compromised-wallet recovery** — `pauseEmployee(addr)` halts accrual + claim until the employer rotates the address.
- **Decryption session caching** — the EIP-712 signature for `userDecrypt` is cached in `sessionStorage` (per browser session, 7 days max), so demo flows aren't a parade of MetaMask prompts.

---

## Quick start

```bash
# 1. Install
pnpm install

# 2. Compile + test contracts (mock fhEVM, runs offline, ~500ms)
pnpm --filter contracts compile
pnpm --filter contracts test                     # 17/17 passing

# 3. Deploy locally for sanity
pnpm --filter contracts exec hardhat deploy

# 4. Frontend
pnpm --filter frontend dev                        # http://localhost:3000
```

### Deploy to Sepolia

```bash
cd contracts
npx hardhat vars set MNEMONIC                     # funded Sepolia mnemonic
npx hardhat vars set SEPOLIA_RPC_URL              # Alchemy / Infura / any Sepolia RPC URL
npx hardhat vars set ETHERSCAN_API_KEY            # optional, for verify

npx hardhat deploy --network sepolia
# Addresses auto-write to ../frontend/lib/addresses.json
# The LendingPool is auto-funded with 100k cUSD on a fresh Sepolia deploy.
# To top up later: npx hardhat veilfhe:fund-pool --amount 50000 --network sepolia
```

For the frontend on Sepolia, set the same RPC in `frontend/.env.local`:

```
NEXT_PUBLIC_SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY
```

(`NEXT_PUBLIC_*` is bundled into the public JS — set a usage cap on this key.)

---

## How the four flows work

### Employer — encrypt and set a salary

The browser uses `@zama-fhe/relayer-sdk` to encrypt the amount under the contract's public key:

```ts
const enc = await instance
  .createEncryptedInput(payrollAddress, employerAddress)
  .add64(5000)
  .encrypt();
// → { handles: [bytes32], inputProof: bytes }
```

The contract receives an `externalEuint64 + proof`, lifts it into the encrypted domain, and grants ACL via a private `_grantSalaryAcl` helper (so you can't forget):

```solidity
function setSalary(address e, externalEuint64 amount, bytes calldata inputProof) external onlyEmployer {
    require(auditor != address(0), "auditor required");
    euint64 v = FHE.fromExternal(amount, inputProof);
    _salaries[e] = v;
    _grantSalaryAcl(v, e); // self + employee + auditor + incomeOracle
}
```

### Employee — decrypt your own salary

The frontend signs a one-time EIP-712 request, generates a per-session keypair, and calls `userDecrypt`:

```ts
const map = await userDecryptBatch(
  [{ handle: salary, contractAddress: payrollAddress }],
  userAddress,
  signTypedDataAsync,
);
// map[salary] === 5000n
```

The signature is cached in `sessionStorage` for 7 days — subsequent decrypts in the session require no further prompts. A different employee tries the same call → the relayer enforces the ACL → decryption fails. **The contract is the access policy.**

### Auditor — decrypt the whole table

Same `userDecrypt` flow, but the auditor's wallet was granted ACL on every salary at `setSalary` time. The frontend batches handles in groups of 24 (each `euint64` = 64 bits; the SDK caps total handle bits at 2048 per call).

### Verifier — verify an income proof (walletless)

```ts
const { cleartext, abiEncodedClearValues, decryptionProof } = await publicDecryptHandle(handle);
//   ^ true | false               raw bytes for on-chain `FHE.checkSignatures`
```

The relayer returns the boolean cleartext, the abi-encoded cleartext, and a KMS-quorum decryption proof. The verifier sees `true` or `false` — never the salary.

### Lender — consume the proof on-chain

```ts
// 1. Fetch the proof bytes off-chain (no wallet needed for this part)
const { abiEncodedClearValues, decryptionProof } = await publicDecryptHandle(rec.handle);

// 2. Encrypt the loan principal client-side (lender's wallet)
const enc = await encryptUint64(LENDING_POOL_ADDRESS, lender, 5_000);

// 3. Submit the on-chain approval — the contract verifies KMS sigs and disburses
await writeContract({
  address: LENDING_POOL_ADDRESS,
  abi: LENDING_POOL_ABI,
  functionName: "approveLoan",
  args: [borrower, threshold, enc.handle, enc.inputProof, abiEncodedClearValues, decryptionProof],
});
// ↑ on-chain: FHE.checkSignatures(...) reverts on tamper; emits PublicDecryptionVerified;
//   abi.decode((bool)) gates IncomeBelowThreshold; cusd.confidentialTransfer disburses.
```

The borrower's confidential cUSD balance increases. Etherscan sees only the `LoanApproved` event with a ciphertext handle — no salary, no principal, no plaintext.

---

## Judging-rubric mapping

| Criterion              | How VeilFHE addresses it |
| ---------------------- | ------------------------ |
| **Innovation**         | First implementation of a public, replay-protected, threshold-based income-proof primitive on fhEVM **and** the first on-chain trustless consumer that disburses confidential cUSD via `FHE.checkSignatures`. Closes a gap [Zama has openly called out](https://community.zama.org/c/bounty-track/) as unsolved by every prior FHE payroll. |
| **Compliance awareness** | Auditor is structurally enforced (`require(auditor != address(0))`), rotation re-grants ACL on historical salaries, every salary emits a `SalarySet` event, every loan emits a `LoanApproved` event with a ciphertext principal handle. Employee pause for compromised-wallet recovery. |
| **Real-world potential** | Three markets at once: confidential payroll (Bron is already in production), public threshold-based credentialing (rental, embassy, KYC-lite), and on-chain under-collateralized lending. The lending pool turns "I earn ≥ X" into actual money movement, gated by a smart contract — the moat the income-proof angle was always pointing at. |
| **Technical implementation** | Full fhEVM surface: encrypted inputs (`fromExternal`), arithmetic (`add`), comparison (`ge`), selective ACL grants, public decryption, on-chain KMS signature verification (`FHE.checkSignatures`), ERC-7984 confidential token integration. |
| **Production readiness** | `nonReentrant` on both `claim` and `approveLoan`, paginated `runPayroll`, employee pause, replay-protected proofs, NatSpec on every external function, **17 passing unit tests** including a tamper test that flips a byte in `decryptionProof` and asserts revert. |
| **Usability**          | Five-role UX with a recurring visual primitive (lock → eye), session-cached signatures, live proof-expiry countdowns, KMS quorum tooltips, CSV export for auditors, **wallet-free public verifier page**, and a one-click on-chain "Approve loan" demo. |

---

## Repo layout

```
.
├── contracts/                  Hardhat workspace (forked from zama-ai/fhevm-hardhat-template)
│   ├── contracts/
│   │   ├── CUSD.sol
│   │   ├── Payroll.sol
│   │   ├── IncomeOracle.sol               ★ the primitive
│   │   └── LendingPool.sol                ★★ the on-chain trustless consumer
│   ├── deploy/deploy.ts        hardhat-deploy: CUSD → Payroll → IncomeOracle → LendingPool,
│   │                            wire references, mint pool reserve, export addresses + ABIs
│   ├── test/
│   │   ├── Payroll.ts          7 tests: ACL gating, auditor rotation, paginated payroll, claim, pause
│   │   ├── IncomeOracle.ts     4 tests: true/false proof, replay record, freshness, non-employee revert
│   │   └── LendingPool.ts      6 tests: disburse happy path, NoProof, StaleProof, IncomeBelowThreshold,
│   │                                   tampered decryptionProof revert, LoanApproved event
│   └── tasks/veilfhe.ts        CLI: status, add-employee, set-salary, run-payroll, fund-pool
└── frontend/                   Next.js 14 (App Router)
    ├── app/                    landing, employer, employee, auditor, verify, lender
    ├── components/
    │   ├── encrypted-amount.tsx  the lock→eye component
    │   ├── role-guard.tsx        on-chain ACL gate
    │   ├── proof-expiry.tsx      live countdown badge with auto-tick
    │   └── ui/                   shadcn-style primitives (button, card, badge, tooltip, …)
    └── lib/
        ├── relayer.ts          two singletons: wallet-bound + public (RPC-only) for the verifier
        ├── userDecrypt.ts      EIP-712 session cache, batched handles
        ├── publicDecrypt.ts    returns { cleartext, abiEncodedClearValues, decryptionProof }
        ├── encrypt-input.ts
        ├── wagmi.ts            injected connector only (no native deps)
        └── contracts.ts        deployed addresses + ABIs
```

---

## Versions (pinned)

- Solidity 0.8.27 (compiler), `pragma ^0.8.24`
- `@fhevm/solidity ^0.11.1` — namespace `FHE.*` (legacy `TFHE.*` removed)
- `@fhevm/hardhat-plugin ^0.4.2`
- `@openzeppelin/confidential-contracts ^0.4.0`
- `@zama-fhe/relayer-sdk 0.4.1` (exact pin — the hardhat plugin verifies this)
- Next.js 14, wagmi v2, viem 2.27, ethers 6.16
- Node ≥ 20, pnpm ≥ 9

---

## Acknowledgements

Built on top of the OpenZeppelin Confidential Contracts (ERC-7984), the `@fhevm/solidity` library, and the Zama Protocol's relayer infrastructure. Forked from `zama-ai/fhevm-hardhat-template`.

Credit where it's due: the confidential-payroll category was opened by **Paychain**, **Bron**, **Blindroll**, **DripPay**, **BlocPaie**, **cPay**, and others — VeilFHE wouldn't make sense as a project without them having paved the road. The contribution here is the missing primitive on top.

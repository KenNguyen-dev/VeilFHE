# VeilFHE

**Income proof for confidential payroll. Built on the [Zama Protocol](https://docs.zama.org).**

Confidential payroll already works on Ethereum mainnet. Bron is doing it. So are at least half a dozen hackathon projects (Blindroll, DripPay, BlocPaie, Paychain, cPay…). They all hit the same wall:

> *"On-chain confidential payroll is great, but employees still need to prove their income to banks, landlords, embassies, and lenders — and **every existing FHE payroll system fails here** because the salary is confidential but unverifiable to third parties."*
>
> — Zama Developer Program, Builder Track [bounty description](https://community.zama.org/c/bounty-track/)

VeilFHE closes that gap with a small, reusable primitive: **`proveIncomeAtLeast(threshold)`**. The contract reads the encrypted salary, computes `FHE.ge(salary, threshold)`, makes the resulting boolean publicly decryptable, and signs it with the Zama KMS quorum. A lender or landlord with the URL gets a verifiable ✅/❌ — and **never sees the salary**.

The payroll system is here as the test bed. The primitive is the contribution.

> Submission for the **Zama Confidential Finance Bounty** — May 2026. Deadline 2026-05-10 23:59 AOE.

---

## What it does

```
1. Employer  →  encrypts a salary, sets it on-chain
2. Employee  →  decrypts only their own salary client-side
3. Auditor   →  decrypts every salary (ACL granted by construction, not trust)
4. Verifier  →  reads "earns ≥ $4,000?" with a public KMS-signed proof,
                without ever seeing the salary itself
```

Same encrypted state on-chain. Four different parties. Four different views. All governed by ACL grants in Solidity.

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

Verifier (any third party with the URL) calls `instance.publicDecrypt([handle])` via the relayer SDK. The relayer returns the boolean cleartext + a KMS quorum signature. For trustless integrations a counterparty contract can call `FHE.checkSignatures(handles, abiEncodedClearValues, decryptionProof)` on-chain.

**Replay protection** is built in: every proof carries an `issuedAt` timestamp; the public verifier rejects proofs older than 24 hours.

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
- ✅ Explicit **replay protection** with `issuedAt` + 24h staleness window enforced by the verifier. None of the prior projects ship this.
- ✅ **Auditor rotation that re-grants ACL** on every existing salary handle in one tx. Most "auditor" implementations grant ACL only at `setSalary` time — rotation silently breaks visibility into historical state.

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
└── IncomeOracle.sol      Replay-protected publicly-decryptable threshold proofs   ★

frontend/                 Next.js 14 + Tailwind + shadcn-style UI + wagmi/viem
                          + @zama-fhe/relayer-sdk (web ESM entry, dynamic-imported)
├── /                     Landing — "world view vs your view" hero
├── /employer             Set salaries, run payroll, fund pool, rotate auditor, pause employee
├── /employee             Decrypt own salary + accrued, claim, generate income proof URL
├── /auditor              Paginated decrypt of all salaries, CSV export
└── /verify/[emp]/[thr]   ★ Public proof verifier — no wallet required
```

★ = the income-proof contribution. The rest exists to make the primitive demonstrable end-to-end.

### ACL grants per ciphertext

| Ciphertext              | Granted to                                    |
| ----------------------- | --------------------------------------------- |
| `salaries[employee]`    | self (Payroll), employee, auditor, IncomeOracle |
| `accrued[employee]`     | self (Payroll), employee, auditor             |
| Income-proof boolean    | self (IncomeOracle), then `makePubliclyDecryptable` |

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

# 2. Compile + test contracts (mock fhEVM, runs offline, ~300ms)
pnpm --filter contracts compile
pnpm --filter contracts test                     # 11/11 passing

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

### Verifier — verify an income proof

```ts
const { clearValues } = await instance.publicDecrypt([proofHandle]);
const ok = clearValues[proofHandle.toLowerCase()];   // true | false
```

The relayer returns the boolean cleartext, the abi-encoded cleartext, and a KMS-quorum decryption proof. The verifier sees `true` or `false` — never the salary. For trustless on-chain integrations, a counterparty contract can call `FHE.checkSignatures(handles, abiEncodedClearValues, decryptionProof)` (note: `internal`, not `view`, reverts on bad sigs).

---

## Judging-rubric mapping

| Criterion              | How VeilFHE addresses it |
| ---------------------- | ------------------------ |
| **Innovation**         | First implementation of a public, replay-protected, threshold-based income-proof primitive on fhEVM. Closes a gap [Zama has openly called out](https://community.zama.org/c/bounty-track/) as unsolved by every prior FHE payroll. |
| **Compliance awareness** | Auditor is structurally enforced (`require(auditor != address(0))`), rotation re-grants ACL on historical salaries, every salary emits a `SalarySet` event for off-chain indexing. Employee pause for compromised-wallet recovery. |
| **Real-world potential** | Two markets at once: confidential payroll (Bron is already in production) and threshold-based credentialing (under-collateralized lending, rental qualification, KYC-lite onboarding). |
| **Technical implementation** | Full fhEVM surface: encrypted inputs (`fromExternal`), arithmetic (`add`), comparison (`ge`), selective ACL grants, public decryption, KMS signature verification, ERC-7984 confidential token integration. |
| **Production readiness** | `nonReentrant` claim, paginated `runPayroll`, employee pause, replay-protected proofs, NatSpec on every external function, **11 passing unit tests** covering ACL gating + auditor rotation + claim integration + proof true/false. |
| **Usability**          | Four-role UX with a recurring visual primitive (lock → eye), session-cached signatures, 24-hour proof staleness UI, CSV export for auditors, **wallet-free public verifier page**. |

---

## Repo layout

```
.
├── contracts/                  Hardhat workspace (forked from zama-ai/fhevm-hardhat-template)
│   ├── contracts/
│   │   ├── CUSD.sol
│   │   ├── Payroll.sol
│   │   └── IncomeOracle.sol               ★ the primitive
│   ├── deploy/deploy.ts        hardhat-deploy: CUSD → Payroll → IncomeOracle, wire references,
│   │                            export addresses + ABIs to ../frontend/lib/
│   ├── test/
│   │   ├── Payroll.ts          7 tests: ACL gating, auditor rotation, paginated payroll, claim, pause
│   │   └── IncomeOracle.ts     4 tests: true/false proof, replay record, freshness, non-employee revert
│   └── tasks/veilfhe.ts        CLI: status, add-employee, set-salary, run-payroll
└── frontend/                   Next.js 14 (App Router)
    ├── app/                    landing, employer, employee, auditor, verify
    ├── components/
    │   ├── encrypted-amount.tsx  the lock→eye component
    │   ├── role-guard.tsx        on-chain ACL gate
    │   └── ui/                   shadcn-style primitives
    └── lib/
        ├── relayer.ts          two singletons: wallet-bound + public (RPC-only) for the verifier
        ├── userDecrypt.ts      EIP-712 session cache, batched handles
        ├── publicDecrypt.ts    unwraps SDK { clearValues, abiEncodedClearValues, decryptionProof }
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

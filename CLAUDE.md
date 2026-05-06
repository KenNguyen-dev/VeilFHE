# CLAUDE.md

Guidance for Claude Code when working in this repo.

## What this project is

**VeilFHE** — confidential income-proof primitive + on-chain trustless lending on the Zama Protocol (fhEVM). Submission for the Zama Confidential Finance bounty (deadline 2026-05-10 23:59 AOE). Three-tier composition: Payroll (issuer) → IncomeOracle (proof) → LendingPool (consumer that calls `FHE.checkSignatures`). Other Zama submissions stop at "encrypted salaries"; VeilFHE closes the loop with a trustless on-chain verifier that disburses confidential cUSD. See `README.md` for the product narrative; this file is purely for AI assistants.

## Repo layout

```
.                         pnpm workspace root
├── contracts/            Hardhat workspace, forked from zama-ai/fhevm-hardhat-template
│   ├── contracts/        CUSD.sol, Payroll.sol, IncomeOracle.sol, LendingPool.sol
│   ├── deploy/deploy.ts  hardhat-deploy: writes addresses + ABIs to ../frontend/lib/
│   ├── test/             17 mock-fhEVM tests
│   └── tasks/veilfhe.ts  CLI helpers (status, add-employee, set-salary, run-payroll, fund-pool)
└── frontend/             Next.js 14 (App Router), Tailwind, shadcn-style UI, wagmi v2
    ├── app/{employer,employee,auditor,verify/[employee]/[threshold],lender,lender/[employee]/[threshold]}/page.tsx
    ├── components/       encrypted-amount, role-guard, site-header, proof-expiry, ui/*
    └── lib/              relayer.ts, userDecrypt.ts, publicDecrypt.ts, encrypt-input.ts,
                          contracts.ts, addresses.json (auto-generated), abi/*.json
```

## Common commands

```bash
pnpm install                                       # workspace install
pnpm --filter contracts compile                    # solc + typechain
pnpm --filter contracts test                       # 17 tests, mock fhEVM, ~500ms
pnpm --filter contracts exec hardhat deploy        # local hardhat network sanity check
pnpm --filter contracts deploy:sepolia             # needs MNEMONIC + INFURA_API_KEY via `hardhat vars set`
pnpm --filter frontend dev                         # localhost:3000
pnpm --filter frontend exec next build             # type-check + production build
```

The deploy script auto-exports `addresses.json` to `frontend/lib/`. ABIs are exported manually after `compile`:

```bash
cd contracts && for c in Payroll CUSD IncomeOracle LendingPool; do \
  node -e "const a=require('./artifacts/contracts/${c}.sol/${c}.json').abi; \
  require('fs').writeFileSync('../frontend/lib/abi/${c}.json', JSON.stringify(a, null, 2))"; \
done
```

## Pinned versions (do NOT bump without thinking)

- Solidity compiler **0.8.27**, contract pragma `^0.8.24`
- `@fhevm/solidity ^0.11.1` — namespace is `FHE.*`, NOT legacy `TFHE.*`
- `@fhevm/hardhat-plugin ^0.4.2`
- `@openzeppelin/confidential-contracts ^0.4.0` — provides `ERC7984` (abstract)
- `@zama-fhe/relayer-sdk` **exact pin `0.4.1`** — the hardhat plugin verifies this version and crashes on mismatch
- Next.js 14, wagmi v2, viem 2.27, ethers 6.16
- Node ≥ 20, pnpm ≥ 9

## Verified fhEVM API gotchas

These came out of red-team review against live docs (`docs.zama.org`, May 2026). Don't assume otherwise:

- **Namespace**: `FHE.*` everywhere. `TFHE.*` is removed.
- **Network config contract**: `ZamaEthereumConfig` (was `SepoliaZamaFHEVMConfig`).
- **Encrypted input**: `FHE.fromExternal(externalEuint64, bytes proof) → euint64`.
- **Trivial encrypt**: `FHE.asEuint64(uint64)` — for plaintext constants used in encrypted ops.
- **Comparison**: `FHE.ge / gt / le / lt / eq / ne` — there is no `gte`.
- **`FHE.checkSignatures`** is `internal` and **NOT view** — it reverts on bad sigs and must be called from a state-changing tx.
- **`makePubliclyDecryptable(handle)`** requires `FHE.allowThis(handle)` first in the same tx.
- **`_mint` / `_transfer` / `_update` (ERC7984)** return `euint64 transferred` that can differ from `amount` on FHESafeMath overflow without reverting. Always treat the returned handle as authoritative.
- **`confidentialTransfer(to, euint64 amount)`** requires `FHE.isAllowed(amount, msg.sender)` — Payroll must `FHE.allow(accrued, address(cusd))` before calling it.
- **Cross-contract ACL**: persistent grants survive across txs. After computing a NEW handle (e.g. `FHE.add` result), the contract that produced it MUST call `FHE.allowThis(handle)` plus any caller grants.
- **`publicDecrypt` SDK return shape**: `{ clearValues, abiEncodedClearValues, decryptionProof }`. The cleartext lives under `result.clearValues["0x...handle"]` — iterating `Object.entries(result)` directly will get you the wrapper keys, not the values. Pass `abiEncodedClearValues` (NOT `clearValues`) into on-chain `FHE.checkSignatures`. The `lib/publicDecrypt.ts` wrapper returns all three fields as `PublicDecryptResult { cleartext, abiEncodedClearValues, decryptionProof }` so callers can both render the boolean AND submit bytes on-chain.
- **`userDecrypt` SDK return shape**: `ClearValues` directly (flat `Record<handle, value>`) — no `.clearValues` wrapper. Different from `publicDecrypt`.
- **`userDecrypt`** has 8 args (handles, privateKey, publicKey, signature, contractAddresses, userAddress, startTimeStamp:number, durationDays:number). Aggregate handle bits in one call must be **≤ 2048 bits** — auditor view batches in chunks of 24 (24 × 64 = 1536 bits).
- **Browser bootstrap**: `await initSDK()` exactly once before `createInstance` or the WASM throws "not initialized".
- **Use the `/web` entry, NOT `/bundle`.** The `/bundle` entry is a stub that re-exports `window.relayerSDK.*` — it's meant for HTML pages that load the SDK via a CDN `<script>` tag. In a Next.js app, those exports come back as `undefined` (you'll see `Cannot read properties of undefined (reading 'initSDK')`). The `/web` entry is the real ESM module and ships its own WASM.
- **SSR**: the SDK touches `window` at module load. Use a dynamic import inside a client-only singleton (`lib/relayer.ts`); never `import` it at the top of a server-rendered file.

## Architecture invariants

These are load-bearing — breaking them silently breaks ACL or correctness:

- **Auditor is structurally enforced.** `Payroll` constructor reverts on `auditor == address(0)`; every `setSalary` re-asserts `auditor != address(0)`. Don't add a code path that allows an unset auditor.
- **Auditor rotation re-grants ACL.** `setAuditor(newAuditor)` iterates `employees[]` and re-grants ACL on every existing salary + accrued handle so the new auditor sees historical state. If you change this loop, preserve the property.
- **Every storage write of a new euint handle** must immediately call ACL grants for self + employee + auditor (+ incomeOracle for salaries). The `_grantSalaryAcl` / `_grantAccruedAcl` private helpers in `Payroll.sol` exist precisely so you can't forget — use them.
- **`claim()` is checks-effects-interactions + `nonReentrant`.** Snapshot `accrued`, zero storage, *then* call `cusd.confidentialTransfer`. Don't reorder.
- **`runPayroll` is paginated.** Each `FHE.add` is ~150-300k gas; calling for >30 employees in one tx will OOG on Sepolia. The UI calls multiple txs for large companies.
- **Income proof handles are publicly decryptable.** `IncomeOracle.proveIncomeAtLeast` order is: compute `ebool ge`, `FHE.allowThis(ok)`, `FHE.makePubliclyDecryptable(ok)`, then write the `ProofRecord`. Reordering breaks public decryption.
- **Replay protection lives in `issuedAt`.** Verifiers (the `/verify` page, `LendingPool.approveLoan`, and any future on-chain integrator) MUST reject proofs older than `MAX_PROOF_AGE` (24h). Don't remove the timestamp.
- **`LendingPool.approveLoan` is checks-effects-interactions + `nonReentrant`.** Order: read proof, check freshness, `FHE.checkSignatures`, decode bool, materialize principal, ACL-grant for self + cusd, then transfer. Don't reorder. The function is also stack-tight — split into `_verifyProof` / `_disburse` / `_recordLoan` private helpers; collapsing them back inline triggers Solidity stack-too-deep.
- **`LendingPool` reserve is owner-pre-funded.** No on-pool deposit function for the demo; admin sends cUSD via `cusd.confidentialTransfer` (or `veilfhe:fund-pool` task). Production deployments would add per-lender allowances and a max-loan-vs-threshold cap.
- **`abi.decode(abiEncodedCleartexts, (bool))` is the canonical decode path** for an `ebool`-only proof inside a verifier contract. If a future proof carries multiple handles, the decode signature changes — revisit then.

## Frontend conventions

- **`getRelayerInstance()`** is the only legitimate way to obtain the relayer SDK instance. It's lazy, browser-only, and idempotent.
- **`userDecryptBatch()`** caches the EIP-712 signature in `sessionStorage` (key `veilfhe.userDecrypt.session`, 7-day duration). Don't bypass — every page that needs user-decrypt should funnel through it.
- **`encryptUint64()`** wraps `createEncryptedInput().add64().encrypt()` and normalizes handle/proof to `0x`-prefixed hex. Always use it; don't call the SDK builder directly.
- **`RoleGuard role={"employer"|"auditor"|"employee"}`** is the on-chain role gate (reads `Payroll.employer/auditor/isEmployee`). Wrap any role-scoped page in it.
- **`EncryptedAmount`** is the lock→eye visual primitive. Don't reinvent the icon dance — reuse it.
- **wagmi connectors**: only `injected()` is configured (covers MetaMask, Rabby, Brave). Do NOT add `metaMask()` — it pulls in `@react-native-async-storage` and breaks the build.

## When changing contracts, also do

1. `pnpm --filter contracts compile` (regenerates typechain types in `contracts/types/`)
2. Re-export ABIs to `frontend/lib/abi/` (snippet above)
3. Re-deploy: addresses written to `frontend/lib/addresses.json` automatically
4. `pnpm --filter contracts test` — must stay 17/17 green
5. `pnpm --filter frontend exec next build` — must build clean

## Test invariants worth preserving

`contracts/test/Payroll.ts`:
- "ACL gating: Bob cannot decrypt Alice's salary" — the headline security test
- "setAuditor rotation re-grants ACL on existing salaries" — the compliance differentiator
- "claim transfers cUSD and zeroes accrued" — the integration with ERC-7984

`contracts/test/IncomeOracle.ts`:
- TRUE proof + FALSE proof both round-trip through `publicDecryptEbool`
- `isFresh` — replay protection sanity check

`contracts/test/LendingPool.ts`:
- "disburses cUSD when proof is fresh and TRUE" — the headline lending demo
- "reverts when decryptionProof is tampered" — proves on-chain `FHE.checkSignatures` is enforced (not just claimed)
- "reverts with IncomeBelowThreshold when proof boolean is FALSE" — proves the `abi.decode((bool))` gate works

If a refactor breaks any of these, the property they protect is broken — don't paper over the test.

## Things explicitly NOT to do

- Don't add a subgraph. The auditor view client-decrypts directly; events (`SalarySet`, `LoanApproved`) are sufficient for the demo's data needs.
- Don't replace `injected()` with `metaMask()` — it breaks the Next.js build with `@react-native-async-storage/async-storage` resolution errors.
- Don't change the `@zama-fhe/relayer-sdk` version from `0.4.1` — the hardhat plugin pins it exactly.
- Don't merge `_verifyProof` / `_disburse` / `_recordLoan` back into the public `approveLoan` — Solidity will throw stack-too-deep at compile.
- Don't fold `/lender` back into `/verify`. v1 collapsed them; v2 split them because the lender flow needs wallet connect, an encrypted-input stage, and an on-chain tx. The walletless verifier (`/verify`) and wallet-gated lender (`/lender`) serve different audiences (landlords/embassies vs. lending counterparties).

## Where state lives

- Deployed addresses: `frontend/lib/addresses.json` (auto-written by `deploy.ts`)
- ABIs: `frontend/lib/abi/{Payroll,CUSD,IncomeOracle,LendingPool}.json`
- User decryption session: `sessionStorage["veilfhe.userDecrypt.session"]` in browser
- Hardhat secrets: `~/.hardhat/vars.json` (set via `npx hardhat vars set MNEMONIC` etc.)
- Plan file (design rationale): `/Users/ken/.claude/plans/humble-shimmying-engelbart.md`

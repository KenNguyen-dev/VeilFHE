"use client";

import { useEffect, useState } from "react";
import { useAccount, useReadContract, useSignTypedData, useWriteContract } from "wagmi";
import {
  CONTRACTS,
  PAYROLL_ABI,
  INCOME_ORACLE_ABI,
  CUSD_ABI,
  LENDING_POOL_ABI,
} from "@/lib/contracts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoleGuard } from "@/components/role-guard";
import { EncryptedAmount } from "@/components/encrypted-amount";
import { ProofExpiry } from "@/components/proof-expiry";
import { TxLink } from "@/components/tx-link";
import { userDecryptBatch } from "@/lib/userDecrypt";
import { formatUSD, shortAddr } from "@/lib/utils";
import {
  Banknote,
  FileSignature,
  Loader2,
  Copy,
  Check,
  Wallet,
  Eye,
  ArrowLeftRight,
} from "lucide-react";
import { toast } from "sonner";

type ProofMode = "threshold" | "range";
type IssuedProof =
  | { kind: "threshold"; t: number }
  | { kind: "range"; low: number; high: number };

export default function EmployeePage() {
  return (
    <RoleGuard role="employee">
      <EmployeeDashboard />
    </RoleGuard>
  );
}

function EmployeeDashboard() {
  const { address } = useAccount();
  const { signTypedDataAsync } = useSignTypedData();
  const { writeContractAsync } = useWriteContract();

  const { data: salary } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "salaryOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 4000 },
  });
  const { data: accrued, refetch: refetchAccrued } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "accruedOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 4000 },
  });
  const { data: balance, refetch: refetchBalance } = useReadContract({
    address: CONTRACTS.CUSD,
    abi: CUSD_ABI,
    functionName: "confidentialBalanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 4000 },
  });

  const [decryptedSalary, setDecryptedSalary] = useState<bigint | null>(null);
  const [decryptedAccrued, setDecryptedAccrued] = useState<bigint | null>(null);
  const [decryptedBalance, setDecryptedBalance] = useState<bigint | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [proofMode, setProofMode] = useState<ProofMode>("threshold");
  const [threshold, setThreshold] = useState("4000");
  const [low, setLow] = useState("3000");
  const [high, setHigh] = useState("8000");
  const [issued, setIssued] = useState<IssuedProof | null>(null);
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Read the on-chain issuedAt of the most recently issued proof so the countdown is real.
  const { data: thresholdRecord } = useReadContract({
    address: CONTRACTS.IncomeOracle,
    abi: INCOME_ORACLE_ABI,
    functionName: "getProof",
    args:
      address && issued?.kind === "threshold" ? [address, BigInt(issued.t)] : undefined,
    query: { enabled: !!address && issued?.kind === "threshold", refetchInterval: 4000 },
  });
  const { data: rangeRecord } = useReadContract({
    address: CONTRACTS.IncomeOracle,
    abi: INCOME_ORACLE_ABI,
    functionName: "getRangeProof",
    args:
      address && issued?.kind === "range"
        ? [address, BigInt(issued.low), BigInt(issued.high)]
        : undefined,
    query: { enabled: !!address && issued?.kind === "range", refetchInterval: 4000 },
  });
  const issuedAt =
    issued?.kind === "threshold"
      ? Number((thresholdRecord as any)?.issuedAt ?? 0)
      : Number((rangeRecord as any)?.issuedAt ?? 0);

  // Reset decrypted view if the underlying ciphertext rotates.
  useEffect(() => setDecryptedSalary(null), [salary]);
  useEffect(() => setDecryptedAccrued(null), [accrued]);
  useEffect(() => setDecryptedBalance(null), [balance]);

  const decrypt = async (
    label: string,
    handle: string,
    contractAddress: string,
    setter: (v: bigint) => void,
  ) => {
    try {
      setBusy(label);
      const map = await userDecryptBatch(
        [{ handle, contractAddress }],
        address!,
        ((typedData: any) => signTypedDataAsync(typedData)) as any,
      );
      const v = map.get(handle.toLowerCase());
      if (v === undefined) throw new Error("No value returned");
      setter(typeof v === "bigint" ? v : BigInt(v));
      toast.success(`${label} ✓`);
    } catch (e: any) {
      toast.error(`${label} failed`, { description: e?.shortMessage ?? e?.message });
    } finally {
      setBusy(null);
    }
  };

  const claim = async () => {
    try {
      setBusy("Claim");
      const hash = await writeContractAsync({
        address: CONTRACTS.Payroll,
        abi: PAYROLL_ABI,
        functionName: "claim",
        // Bypass viem's auto gas estimation: the fhEVM coprocessor pads estimates
        // for FHE-heavy txs and the padded number can overshoot Sepolia's block
        // gas limit, throwing "gas limit too high" before the tx is even submitted.
        // 5M is a comfortable ceiling for a single confidentialTransfer.
        gas: 5_000_000n,
      });
      toast.success("Claim submitted", { description: <TxLink hash={hash} /> });
      setTimeout(() => {
        refetchAccrued();
        refetchBalance();
      }, 4000);
    } catch (e: any) {
      toast.error("Claim failed", { description: e?.shortMessage ?? e?.message });
    } finally {
      setBusy(null);
    }
  };

  const generateProof = async () => {
    try {
      setBusy("Generate proof");
      let hash: `0x${string}`;
      let url: string;
      if (proofMode === "threshold") {
        const t = Number(threshold);
        if (!t || t <= 0) throw new Error("Enter a positive threshold");
        hash = await writeContractAsync({
          address: CONTRACTS.IncomeOracle,
          abi: INCOME_ORACLE_ABI,
          functionName: "proveIncomeAtLeast",
          args: [BigInt(t)],
          gas: 3_000_000n,
        });
        url = `${window.location.origin}/verify/${address}/${t}`;
        setIssued({ kind: "threshold", t });
      } else {
        const lo = Number(low);
        const hi = Number(high);
        if (!lo || lo <= 0 || !hi || hi <= 0) throw new Error("Enter positive low and high");
        if (hi < lo) throw new Error("High must be ≥ low");
        hash = await writeContractAsync({
          address: CONTRACTS.IncomeOracle,
          abi: INCOME_ORACLE_ABI,
          functionName: "proveIncomeBetween",
          args: [BigInt(lo), BigInt(hi)],
          gas: 5_000_000n,
        });
        url = `${window.location.origin}/verify/${address}/${lo}-${hi}`;
        setIssued({ kind: "range", low: lo, high: hi });
      }
      setProofUrl(url);
      toast.success("Income proof published", { description: <TxLink hash={hash} /> });
    } catch (e: any) {
      toast.error("Proof failed", { description: e?.shortMessage ?? e?.message });
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    if (!proofUrl) return;
    await navigator.clipboard.writeText(proofUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your salary</CardTitle>
            <CardDescription>
              Encrypted on-chain. Only you and the auditor hold a viewing key.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EncryptedAmount
              label="Monthly salary"
              handle={salary as string}
              decryptedValue={decryptedSalary}
              loading={busy === "Decrypt salary"}
              onDecrypt={() =>
                decrypt("Decrypt salary", salary as string, CONTRACTS.Payroll, setDecryptedSalary)
              }
            />
            <EncryptedAmount
              label="Accrued (unclaimed)"
              handle={accrued as string}
              decryptedValue={decryptedAccrued}
              loading={busy === "Decrypt accrued"}
              onDecrypt={() =>
                decrypt(
                  "Decrypt accrued",
                  accrued as string,
                  CONTRACTS.Payroll,
                  setDecryptedAccrued,
                )
              }
            />
            <EncryptedAmount
              label="cUSD wallet balance"
              handle={balance as string}
              decryptedValue={decryptedBalance}
              loading={busy === "Decrypt balance"}
              onDecrypt={() =>
                decrypt("Decrypt balance", balance as string, CONTRACTS.CUSD, setDecryptedBalance)
              }
            />
            <Button onClick={claim} disabled={busy === "Claim"} size="lg" className="w-full">
              {busy === "Claim" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Banknote className="h-4 w-4" />
              )}
              <span className="ml-2">Claim accrued</span>
            </Button>
          </CardContent>
        </Card>

        <Card className="border-accent/30">
          <CardHeader>
            <div className="mb-2 inline-flex w-fit items-center gap-1.5 rounded-full bg-accent/10 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-accent">
              The primitive
            </div>
            <CardTitle className="flex items-center gap-2">
              <FileSignature className="h-5 w-5 text-accent" />
              Income proof
            </CardTitle>
            <CardDescription>
              Prove your salary meets a threshold OR sits inside a tier. The shareable URL works for
              anyone, no wallet required. Verifiers reject proofs older than 24 hours.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ModeToggle mode={proofMode} onChange={setProofMode} />
            {proofMode === "threshold" ? (
              <div>
                <Label htmlFor="threshold">Threshold (USD)</Label>
                <Input
                  id="threshold"
                  type="number"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  className="mt-2 font-mono"
                  min={1}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Proves <span className="font-mono">salary ≥ {threshold || "?"}</span>. Compatible with
                  the LendingPool consumer.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="low">Low (USD)</Label>
                  <Input
                    id="low"
                    type="number"
                    value={low}
                    onChange={(e) => setLow(e.target.value)}
                    className="mt-2 font-mono"
                    min={1}
                  />
                </div>
                <div>
                  <Label htmlFor="high">High (USD)</Label>
                  <Input
                    id="high"
                    type="number"
                    value={high}
                    onChange={(e) => setHigh(e.target.value)}
                    className="mt-2 font-mono"
                    min={1}
                  />
                </div>
                <p className="col-span-2 -mt-1 text-xs text-muted-foreground">
                  Proves <span className="font-mono">{low || "?"} ≤ salary ≤ {high || "?"}</span>.
                  Used for tier-based qualification (mortgage tiers, accreditation bands). Not consumed
                  by LendingPool in v3.
                </p>
              </div>
            )}
            <Button
              onClick={generateProof}
              disabled={busy === "Generate proof"}
              size="lg"
              className="w-full"
            >
              {busy === "Generate proof" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileSignature className="h-4 w-4" />
              )}
              <span className="ml-2">Generate shareable proof</span>
            </Button>

            {proofUrl && (
              <div className="rounded-md border border-accent/30 bg-accent/5 p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs uppercase tracking-wider text-accent">Shareable link</span>
                  {issuedAt > 0 && <ProofExpiry issuedAt={issuedAt} />}
                </div>
                <div className="flex items-center gap-2">
                  <span className="flex-1 truncate font-mono text-xs">{proofUrl}</span>
                  <Button size="sm" variant="ghost" onClick={copyLink}>
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-veil-unlocked" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Anyone with this URL can verify the proof — they&apos;ll see ✅ true / ❌ false, but
                  never the salary.
                  {issued?.kind === "threshold" && (
                    <>
                      {" "}A lender contract can additionally consume the proof on-chain via{" "}
                      <span className="font-mono">FHE.checkSignatures</span> to disburse a loan.
                    </>
                  )}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {address && <BorrowerLoansCard borrower={address} signTypedDataAsync={signTypedDataAsync} />}
    </div>
  );
}

function ModeToggle({
  mode,
  onChange,
}: {
  mode: ProofMode;
  onChange: (m: ProofMode) => void;
}) {
  return (
    <div className="inline-flex w-full rounded-md border border-border/60 p-0.5 text-xs">
      <button
        type="button"
        onClick={() => onChange("threshold")}
        className={`flex-1 rounded-sm px-3 py-1.5 transition-colors ${
          mode === "threshold" ? "bg-accent/15 text-accent" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Threshold proof
      </button>
      <button
        type="button"
        onClick={() => onChange("range")}
        className={`flex-1 rounded-sm px-3 py-1.5 transition-colors ${
          mode === "range" ? "bg-accent/15 text-accent" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Range proof
      </button>
    </div>
  );
}

function BorrowerLoansCard({
  borrower,
  signTypedDataAsync,
}: {
  borrower: `0x${string}`;
  signTypedDataAsync: (args: any) => Promise<`0x${string}`>;
}) {
  const { data: ids } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "loansByBorrower",
    args: [borrower],
    query: { refetchInterval: 8000 },
  });
  const idArr = ((ids as bigint[] | undefined) ?? []).slice().reverse(); // most recent first

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Wallet className="h-5 w-5 text-primary" />
          Loans received
        </CardTitle>
        <CardDescription>
          Disbursed by the LendingPool against your income proofs. Only you and the lender can decrypt
          the principal.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {idArr.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No loans yet. Generate a threshold proof and visit{" "}
            <span className="font-mono">/lender/{shortAddr(borrower)}/[threshold]</span> to approve one.
          </p>
        ) : (
          <div className="space-y-3">
            {idArr.slice(0, 5).map((id) => (
              <LoanRow
                key={id.toString()}
                loanId={id}
                borrower={borrower}
                signTypedDataAsync={signTypedDataAsync}
              />
            ))}
            {idArr.length > 5 && (
              <p className="text-xs text-muted-foreground">
                Showing 5 most recent of {idArr.length} total.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function LoanRow({
  loanId,
  borrower,
  signTypedDataAsync,
}: {
  loanId: bigint;
  borrower: `0x${string}`;
  signTypedDataAsync: (args: any) => Promise<`0x${string}`>;
}) {
  const { data: loan } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "getLoan",
    args: [loanId],
  });
  const [decrypted, setDecrypted] = useState<bigint | null>(null);
  const [busy, setBusy] = useState(false);
  if (!loan) return <div className="h-16 animate-pulse rounded-md bg-muted/30" />;
  const l = loan as any;

  const decrypt = async () => {
    try {
      setBusy(true);
      const map = await userDecryptBatch(
        [{ handle: l.principalHandle as string, contractAddress: CONTRACTS.LendingPool }],
        borrower,
        ((typedData: any) => signTypedDataAsync(typedData)) as any,
      );
      const v = map.get((l.principalHandle as string).toLowerCase());
      if (v === undefined) throw new Error("No value returned");
      setDecrypted(typeof v === "bigint" ? v : BigInt(v));
      toast.success("Principal decrypted");
    } catch (e: any) {
      toast.error("Decrypt failed", { description: e?.shortMessage ?? e?.message });
    } finally {
      setBusy(false);
    }
  };

  const date = new Date(Number(l.approvedAt) * 1000).toLocaleString();

  return (
    <div className="rounded-md border border-border/60 bg-muted/20 p-3 text-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-medium">
            Loan #{loanId.toString()}
            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
              {formatUSD(Number(l.threshold))} threshold
            </span>
          </div>
          <div className="text-muted-foreground">
            From <span className="font-mono">{shortAddr(l.lender, 8, 6)}</span> · {date}
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <span>Principal handle:</span>
            <span className="font-mono">{shortAddr(l.principalHandle, 10, 6)}</span>
          </div>
        </div>
        <div className="text-right">
          {decrypted !== null ? (
            <div className="font-mono text-sm font-semibold text-veil-unlocked">
              {formatUSD(Number(decrypted))}
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={decrypt} disabled={busy}>
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              <span className="ml-1">Decrypt</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

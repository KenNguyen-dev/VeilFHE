"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useAccount, usePublicClient, useReadContract, useWriteContract, useSignTypedData } from "wagmi";
import { decodeEventLog } from "viem";
import { CONTRACTS, INCOME_ORACLE_ABI, LENDING_POOL_ABI, CUSD_ABI } from "@/lib/contracts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ConnectButton } from "@/components/connect-button";
import { ProofExpiry } from "@/components/proof-expiry";
import { TxLink } from "@/components/tx-link";
import { publicDecryptHandle, type PublicDecryptResult } from "@/lib/publicDecrypt";
import { encryptUint64 } from "@/lib/encrypt-input";
import { userDecryptBatch } from "@/lib/userDecrypt";
import { formatUSD, shortAddr } from "@/lib/utils";
import {
  Banknote,
  Coins,
  Loader2,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Lock,
  Eye,
} from "lucide-react";
import { toast } from "sonner";

const MAX_AGE = 24 * 60 * 60;

type ProofState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "stale"; issuedAt: number }
  | { kind: "false"; issuedAt: number; bytes: PublicDecryptResult }
  | { kind: "ready"; issuedAt: number; bytes: PublicDecryptResult }
  | { kind: "error"; message: string };

export default function LenderFlow() {
  const params = useParams<{ employee: string; threshold: string }>();
  const borrower = params.employee as `0x${string}`;
  const thresholdNum = Number(params.threshold);

  const { address: lender, isConnected } = useAccount();
  const { writeContractAsync } = useWriteContract();
  const { signTypedDataAsync } = useSignTypedData();
  const publicClient = usePublicClient();

  const { data: proof, isLoading: proofLoading } = useReadContract({
    address: CONTRACTS.IncomeOracle,
    abi: INCOME_ORACLE_ABI,
    functionName: "getProof",
    args: [borrower, BigInt(thresholdNum)],
    query: { enabled: !!borrower && !!thresholdNum, refetchInterval: 6000 },
  });

  const { data: poolReserveHandle } = useReadContract({
    address: CONTRACTS.CUSD,
    abi: CUSD_ABI,
    functionName: "confidentialBalanceOf",
    args: [CONTRACTS.LendingPool],
    query: { enabled: true, refetchInterval: 8000 },
  });

  const { data: maxLoanPerProof } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "maxLoanPerProof",
  });
  const { data: allowance } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "lenderAllowance",
    args: lender ? [lender] : undefined,
    query: { enabled: !!lender, refetchInterval: 8000 },
  });
  const { data: consumed } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "lenderConsumed",
    args: lender ? [lender] : undefined,
    query: { enabled: !!lender, refetchInterval: 8000 },
  });

  const [state, setState] = useState<ProofState>({ kind: "loading" });
  const [principal, setPrincipal] = useState("5000");
  const [busy, setBusy] = useState(false);
  const [approvedLoanId, setApprovedLoanId] = useState<bigint | null>(null);
  const [decryptedPrincipal, setDecryptedPrincipal] = useState<bigint | null>(null);

  const record = proof as { handle: string; issuedAt: bigint; employer: string } | undefined;
  const ZERO = "0x0000000000000000000000000000000000000000000000000000000000000000";

  // Effective cap = min(maxLoanPerProof, 12 × threshold, lenderAllowance - lenderConsumed)
  const ratioCap = BigInt(thresholdNum) * 12n;
  const remainingAllowance =
    typeof allowance === "bigint" && typeof consumed === "bigint"
      ? allowance > consumed
        ? allowance - consumed
        : 0n
      : null;
  const effectiveCap =
    typeof maxLoanPerProof === "bigint" && remainingAllowance !== null
      ? bigintMin(maxLoanPerProof as bigint, ratioCap, remainingAllowance)
      : null;
  const principalNum = Number(principal);
  const overCap =
    effectiveCap !== null && Number.isFinite(principalNum) && BigInt(principalNum) > effectiveCap;

  const { data: loanData } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "getLoan",
    args: approvedLoanId !== null ? [approvedLoanId] : undefined,
    query: { enabled: approvedLoanId !== null, refetchInterval: 6000 },
  });
  const loan = loanData as
    | {
        lender: `0x${string}`;
        borrower: `0x${string}`;
        threshold: bigint;
        declaredPrincipal: bigint;
        principalHandle: `0x${string}`;
        approvedAt: bigint;
      }
    | undefined;

  useEffect(() => {
    if (proofLoading) {
      setState({ kind: "loading" });
      return;
    }
    if (!record || !record.handle || record.handle === ZERO || record.issuedAt === 0n) {
      setState({ kind: "missing" });
      return;
    }
    const issuedAt = Number(record.issuedAt);
    const ageSec = Math.floor(Date.now() / 1000) - issuedAt;
    if (ageSec > MAX_AGE) {
      setState({ kind: "stale", issuedAt });
      return;
    }
    setState({ kind: "loading" });
    publicDecryptHandle(record.handle)
      .then((bytes) => {
        if (bytes.cleartext) setState({ kind: "ready", issuedAt, bytes });
        else setState({ kind: "false", issuedAt, bytes });
      })
      .catch((e) => setState({ kind: "error", message: e?.message ?? "Decryption failed" }));
  }, [proofLoading, record?.handle, record?.issuedAt]);

  const approve = async () => {
    if (state.kind !== "ready" || !lender || !publicClient) return;
    try {
      setBusy(true);
      const amt = Number(principal);
      if (!amt || amt <= 0) throw new Error("Enter a positive principal amount");
      if (overCap) throw new Error(`Exceeds approvable cap (${formatUSD(Number(effectiveCap))})`);

      const enc = await encryptUint64(CONTRACTS.LendingPool, lender, amt);
      const hash = await writeContractAsync({
        address: CONTRACTS.LendingPool,
        abi: LENDING_POOL_ABI,
        functionName: "approveLoan",
        args: [
          borrower,
          BigInt(thresholdNum),
          BigInt(amt), // declaredPrincipal — same plaintext as encrypted
          enc.handle,
          enc.inputProof,
          state.bytes.abiEncodedClearValues,
          state.bytes.decryptionProof,
        ],
        // FHE.checkSignatures + confidentialTransfer = the heaviest tx in the app.
        // Bypass viem's inflated estimate; 8M is comfortable for a single disbursement.
        gas: 8_000_000n,
      });

      // Wait for the receipt and decode the LoanApproved event for the real id.
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      let loanId: bigint | null = null;
      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({
            abi: LENDING_POOL_ABI,
            data: log.data,
            topics: log.topics,
          });
          if (decoded.eventName === "LoanApproved") {
            loanId = (decoded.args as any).loanId as bigint;
            break;
          }
        } catch {
          // skip non-LendingPool logs (cUSD transfer, KMS verification events)
        }
      }
      setApprovedLoanId(loanId);
      setDecryptedPrincipal(null);
      toast.success("Loan approved on-chain", { description: <TxLink hash={hash} /> });
    } catch (e: any) {
      toast.error("Approve failed", { description: e?.shortMessage ?? e?.message });
    } finally {
      setBusy(false);
    }
  };

  const decryptPrincipal = async () => {
    if (!loan || !lender) return;
    try {
      const map = await userDecryptBatch(
        [{ handle: loan.principalHandle, contractAddress: CONTRACTS.LendingPool }],
        lender,
        ((typedData: any) => signTypedDataAsync(typedData)) as any,
      );
      const v = map.get(loan.principalHandle.toLowerCase());
      if (v === undefined) throw new Error("No value returned");
      setDecryptedPrincipal(typeof v === "bigint" ? v : BigInt(v));
    } catch (e: any) {
      toast.error("Decrypt failed", { description: e?.shortMessage ?? e?.message });
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Confidential lender</h1>
        <p className="text-sm text-muted-foreground">
          Borrower {shortAddr(borrower)} · Threshold{" "}
          <span className="font-mono">{formatUSD(thresholdNum)}</span>
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-accent" />
            Step 1 · Income proof
          </CardTitle>
          <CardDescription>
            Walletless: anyone can fetch + verify. The relayer returns the cleartext boolean and the
            on-chain bytes the lender contract needs.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {state.kind === "loading" && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Decrypting via Zama relayer…
            </div>
          )}
          {state.kind === "missing" && (
            <div className="rounded-md border border-veil-danger/30 bg-veil-danger/5 p-3 text-sm">
              <div className="font-semibold text-veil-danger">No proof on chain</div>
              <p className="mt-1 text-muted-foreground">
                Ask the borrower to call{" "}
                <span className="font-mono">proveIncomeAtLeast({thresholdNum})</span> on the IncomeOracle.
              </p>
            </div>
          )}
          {state.kind === "stale" && (
            <div className="rounded-md border border-veil-danger/30 bg-veil-danger/5 p-3 text-sm">
              <div className="font-semibold text-veil-danger">Proof is stale</div>
              <p className="mt-1 text-muted-foreground">
                Issued more than 24 hours ago. The pool will reject this — ask the borrower to re-issue.
              </p>
            </div>
          )}
          {state.kind === "false" && (
            <div className="rounded-md border border-veil-danger/40 bg-veil-danger/10 p-3 text-sm text-veil-danger">
              <div className="flex items-center gap-2 font-semibold">
                <XCircle className="h-4 w-4" />
                Income below threshold
              </div>
              <p className="mt-1 opacity-90">
                The KMS attested boolean is <span className="font-mono">false</span> — the borrower&apos;s
                salary does not meet the requested threshold. Approval is not possible.
              </p>
            </div>
          )}
          {state.kind === "error" && (
            <div className="rounded-md border border-veil-danger/40 bg-veil-danger/10 p-3 text-sm text-veil-danger">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4" />
                Verification error
              </div>
              <p className="mt-1 opacity-90">{state.message}</p>
            </div>
          )}
          {state.kind === "ready" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-md border border-veil-unlocked/40 bg-veil-unlocked/10 p-3 text-sm text-veil-unlocked">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4" />
                  Verified — earns at least {formatUSD(thresholdNum)}
                </div>
                <ProofExpiry issuedAt={state.issuedAt} maxAgeSeconds={MAX_AGE} />
              </div>
              <div className="grid gap-2 rounded-md border border-border/60 bg-muted/20 p-3 text-xs">
                <Row label="Proof handle" value={shortAddr(record!.handle, 12, 8)} mono />
                <Row
                  label="ABI-encoded cleartext"
                  value={shortAddr(state.bytes.abiEncodedClearValues, 12, 8)}
                  mono
                />
                <Row
                  label="KMS decryption proof"
                  value={shortAddr(state.bytes.decryptionProof, 12, 8)}
                  mono
                />
                <p className="pt-1 text-muted-foreground">
                  These bytes are submitted on-chain to{" "}
                  <span className="font-mono">FHE.checkSignatures</span>; the pool reverts on a tampered
                  proof.
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className={state.kind === "ready" ? "border-primary/30" : "opacity-60"}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Coins className="h-5 w-5 text-primary" />
            Step 2 · Loan terms
          </CardTitle>
          <CardDescription>
            Pool reserve and your loan principal are both ciphertext on-chain. The borrower sees the
            credit; nobody else does.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-2 text-xs">
            <Lock className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="text-muted-foreground">Pool reserve handle:</span>
            <span className="font-mono">
              {poolReserveHandle ? shortAddr(poolReserveHandle as string, 10, 6) : "loading…"}
            </span>
            <Badge variant="muted">encrypted</Badge>
          </div>
          <div className="space-y-2">
            <Label htmlFor="principal">Loan principal (USD)</Label>
            <Input
              id="principal"
              type="number"
              value={principal}
              onChange={(e) => setPrincipal(e.target.value)}
              className="font-mono"
              min={1}
              disabled={state.kind !== "ready" || busy}
            />
            <CapHint
              effectiveCap={effectiveCap}
              maxLoanPerProof={maxLoanPerProof as bigint | undefined}
              ratioCap={ratioCap}
              remainingAllowance={remainingAllowance}
              isConnected={isConnected}
              overCap={overCap}
            />
          </div>
          <div className="space-y-2">
            {!isConnected ? (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  Connect a lender wallet to submit the on-chain approval transaction.
                </p>
                <ConnectButton />
              </div>
            ) : (
              <Button
                size="lg"
                className="w-full"
                onClick={approve}
                disabled={state.kind !== "ready" || busy || overCap}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Banknote className="h-4 w-4" />}
                <span className="ml-2">Approve loan on-chain</span>
              </Button>
            )}
            {approvedLoanId !== null && (
              <div className="rounded-md border border-veil-unlocked/40 bg-veil-unlocked/10 p-3 text-sm text-veil-unlocked">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4" /> Loan #{approvedLoanId.toString()} disbursed
                </div>
                <p className="mt-1 opacity-90">
                  The borrower&apos;s confidential cUSD balance has increased by the encrypted principal.
                  The Etherscan event shows only the ciphertext handle.
                </p>
                {loan && (
                  <div className="mt-3 grid gap-2 rounded-md border border-veil-unlocked/30 bg-background/30 p-3 text-xs text-foreground">
                    <Row label="Principal handle" value={shortAddr(loan.principalHandle, 10, 6)} mono />
                    <Row label="Borrower" value={shortAddr(loan.borrower, 10, 6)} mono />
                    <Row
                      label="Declared principal"
                      value={formatUSD(Number(loan.declaredPrincipal))}
                    />
                    <div className="pt-1">
                      {decryptedPrincipal !== null ? (
                        <span className="font-mono text-veil-unlocked">
                          ✓ Decrypted: {formatUSD(Number(decryptedPrincipal))}
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={decryptPrincipal}
                          className="w-full"
                        >
                          <Eye className="mr-2 h-3.5 w-3.5" /> Decrypt principal as lender
                        </Button>
                      )}
                    </div>
                  </div>
                )}
                <Link
                  href={`/employee`}
                  className="mt-2 inline-flex items-center gap-1 text-xs underline"
                >
                  View borrower receipt <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <p className="text-center text-xs text-muted-foreground">
        On-chain path:{" "}
        <span className="font-mono">
          LendingPool.approveLoan(borrower, threshold, declaredPrincipal, encPrincipal, inputProof,
          abiEncodedClearValues, decryptionProof)
        </span>
      </p>
    </div>
  );
}

function CapHint({
  effectiveCap,
  maxLoanPerProof,
  ratioCap,
  remainingAllowance,
  isConnected,
  overCap,
}: {
  effectiveCap: bigint | null;
  maxLoanPerProof: bigint | undefined;
  ratioCap: bigint;
  remainingAllowance: bigint | null;
  isConnected: boolean;
  overCap: boolean;
}) {
  if (!isConnected) {
    return (
      <p className="text-xs text-muted-foreground">
        Caps surface after you connect a lender wallet (per-lender allowance is read on-chain).
      </p>
    );
  }
  if (effectiveCap === null) {
    return <p className="text-xs text-muted-foreground">Loading cap…</p>;
  }
  const cap = formatUSD(Number(effectiveCap));
  const reasons: string[] = [];
  if (maxLoanPerProof !== undefined) reasons.push(`pool max ${formatUSD(Number(maxLoanPerProof))}`);
  reasons.push(`12 × threshold = ${formatUSD(Number(ratioCap))}`);
  if (remainingAllowance !== null) reasons.push(`remaining allowance ${formatUSD(Number(remainingAllowance))}`);
  return (
    <p className={`text-xs ${overCap ? "text-veil-danger" : "text-muted-foreground"}`}>
      Max approvable: <span className="font-mono">{cap}</span>{" "}
      <span className="opacity-70">— min of: {reasons.join(", ")}</span>
    </p>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={mono ? "font-mono" : ""}>{value}</span>
    </div>
  );
}

function bigintMin(...vals: bigint[]): bigint {
  return vals.reduce((a, b) => (a < b ? a : b));
}

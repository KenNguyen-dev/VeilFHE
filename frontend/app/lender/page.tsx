"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { isAddress } from "viem";
import { useAccount, useReadContract, useWriteContract } from "wagmi";
import { CONTRACTS, CUSD_ABI, LENDING_POOL_ABI } from "@/lib/contracts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ConnectButton } from "@/components/connect-button";
import { TxLink } from "@/components/tx-link";
import { formatUSD, shortAddr } from "@/lib/utils";
import {
  Banknote,
  ArrowRight,
  Coins,
  Lock,
  ShieldCheck,
  Wallet,
  Settings,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";

const MAX_U64 = (1n << 64n) - 1n;

export default function LenderEntry() {
  const router = useRouter();
  const { address: lender, isConnected } = useAccount();
  const [borrower, setBorrower] = useState("");
  const [threshold, setThreshold] = useState("4000");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isAddress(borrower)) {
      setError("Enter a valid 0x… borrower address");
      return;
    }
    const t = Number(threshold);
    if (!t || t <= 0) {
      setError("Enter a positive threshold");
      return;
    }
    router.push(`/lender/${borrower}/${t}`);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-3 text-center">
        <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium uppercase tracking-wider text-primary">
          <Banknote className="h-3.5 w-3.5" /> Confidential lending · Trustless on-chain verification
        </div>
        <h1 className="font-display text-4xl font-semibold tracking-tight">Lender desk</h1>
        <p className="mx-auto max-w-2xl text-muted-foreground">
          The lender pool consumes a KMS-signed income-threshold proof on-chain via{" "}
          <span className="font-mono">FHE.checkSignatures</span>, then disburses encrypted cUSD to the
          borrower. Neither the salary nor the loan principal touch the public mempool in plaintext.
        </p>
      </div>

      <PoolStats />

      {isConnected && lender && <LenderStatus lender={lender} />}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Coins className="h-5 w-5 text-primary" />
            Approve a loan
          </CardTitle>
          <CardDescription>
            Or open a borrower URL directly:{" "}
            <span className="font-mono text-foreground">/lender/[borrower]/[threshold]</span>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="borrower">Borrower address</Label>
              <Input
                id="borrower"
                placeholder="0x..."
                value={borrower}
                onChange={(e) => setBorrower(e.target.value.trim())}
                className="font-mono"
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="threshold">Income threshold (USD)</Label>
              <Input
                id="threshold"
                type="number"
                placeholder="4000"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="font-mono"
                min={1}
              />
              <p className="text-xs text-muted-foreground">
                Must match the threshold the borrower issued their proof for.
              </p>
            </div>
            {error && (
              <div className="rounded-md border border-veil-danger/40 bg-veil-danger/10 p-3 text-sm text-veil-danger">
                {error}
              </div>
            )}
            <Button type="submit" size="lg" className="w-full">
              Continue <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </form>
        </CardContent>
      </Card>

      {!isConnected && (
        <Card className="border-border/40 bg-muted/10">
          <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
            <Wallet className="h-6 w-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Connect a lender wallet to view your allowance and approve loans.
            </p>
            <ConnectButton />
          </CardContent>
        </Card>
      )}

      {isConnected && lender && <AdminPanel lender={lender} />}

      <p className="text-center text-xs text-muted-foreground">
        On-chain verification: <span className="font-mono">LendingPool.approveLoan(...)</span> calls{" "}
        <span className="font-mono">FHE.checkSignatures</span> against the Zama KMS quorum before
        disbursing.
      </p>
    </div>
  );
}

function PoolStats() {
  const { data: maxLoanPerProof } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "maxLoanPerProof",
  });
  const { data: loanCount } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "loanCount",
    query: { refetchInterval: 8000 },
  });
  const { data: reserveHandle } = useReadContract({
    address: CONTRACTS.CUSD,
    abi: CUSD_ABI,
    functionName: "confidentialBalanceOf",
    args: [CONTRACTS.LendingPool],
    query: { refetchInterval: 8000 },
  });
  const { data: admin } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "admin",
  });
  const ZERO = "0x0000000000000000000000000000000000000000000000000000000000000000";
  const reserveSet = reserveHandle && (reserveHandle as string) !== ZERO;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4 text-primary" />
          Pool snapshot
        </CardTitle>
        <CardDescription>
          {CONTRACTS.LendingPool && (
            <span className="font-mono">{shortAddr(CONTRACTS.LendingPool, 10, 8)}</span>
          )}
          {admin !== undefined && (
            <>
              {" "}
              · admin{" "}
              <span className="font-mono">{shortAddr(admin as string, 6, 4)}</span>
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat
            label="Max loan per proof"
            value={
              typeof maxLoanPerProof === "bigint" ? formatUSD(Number(maxLoanPerProof)) : "—"
            }
            sub={`× threshold cap: ${MAX_LOAN_RATIO_LABEL}`}
          />
          <Stat
            label="Loans approved"
            value={typeof loanCount === "bigint" ? loanCount.toString() : "—"}
            sub="lifetime, all lenders"
          />
          <Stat
            label="Reserve"
            value={
              reserveSet ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                  <Lock className="h-3 w-3" /> {shortAddr(reserveHandle as string, 8, 4)}
                </span>
              ) : (
                <span className="text-veil-danger">unfunded</span>
              )
            }
            sub={reserveSet ? "encrypted; only admin can decrypt" : "click 'Mint' on /employer"}
          />
        </div>
      </CardContent>
    </Card>
  );
}

const MAX_LOAN_RATIO_LABEL = "12 × threshold";

function LenderStatus({ lender }: { lender: `0x${string}` }) {
  const { data: allowance } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "lenderAllowance",
    args: [lender],
    query: { refetchInterval: 8000 },
  });
  const { data: consumed } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "lenderConsumed",
    args: [lender],
    query: { refetchInterval: 8000 },
  });

  const allowanceN = typeof allowance === "bigint" ? (allowance as bigint) : 0n;
  const consumedN = typeof consumed === "bigint" ? (consumed as bigint) : 0n;
  const remaining = allowanceN > consumedN ? allowanceN - consumedN : 0n;
  const unlimited = allowanceN === MAX_U64;

  return (
    <Card className="border-primary/30 bg-primary/[0.02]">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Wallet className="h-4 w-4 text-primary" />
          Your lender authority
        </CardTitle>
        <CardDescription>
          <span className="font-mono">{shortAddr(lender, 10, 8)}</span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {allowanceN === 0n ? (
          <div className="rounded-md border border-veil-danger/40 bg-veil-danger/10 p-3 text-sm text-veil-danger">
            <div className="font-semibold">Not authorized to lend</div>
            <p className="mt-1 opacity-90">
              The pool admin has not granted you an allowance. Ask them to call{" "}
              <span className="font-mono">setLenderAllowance(your address, cap)</span> — or, if
              you&apos;re the admin yourself, use the panel below.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat
              label="Allowance"
              value={unlimited ? "∞ (max uint64)" : formatUSD(Number(allowanceN))}
              sub={unlimited ? "unlimited — demo wallet" : "set by pool admin"}
            />
            <Stat
              label="Consumed"
              value={formatUSD(Number(consumedN))}
              sub="cumulative declared principal"
            />
            <Stat
              label="Remaining"
              value={
                <span className="text-veil-unlocked">
                  {unlimited ? "∞" : formatUSD(Number(remaining))}
                </span>
              }
              sub={
                remaining === 0n && !unlimited
                  ? "exhausted — request more"
                  : "what you can still approve"
              }
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AdminPanel({ lender }: { lender: `0x${string}` }) {
  const { data: admin } = useReadContract({
    address: CONTRACTS.LendingPool,
    abi: LENDING_POOL_ABI,
    functionName: "admin",
  });
  const isAdmin =
    typeof admin === "string" && admin.toLowerCase() === lender.toLowerCase();

  if (!isAdmin) return null;

  return <AdminControls />;
}

function AdminControls() {
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);
  const [allowanceTarget, setAllowanceTarget] = useState("");
  const [allowanceCap, setAllowanceCap] = useState("100000");
  const [newMaxLoan, setNewMaxLoan] = useState("");

  const setAllowance = async () => {
    try {
      setBusy("allowance");
      if (!isAddress(allowanceTarget)) throw new Error("Enter a valid 0x… address");
      const cap = Number(allowanceCap);
      if (cap < 0 || !Number.isFinite(cap)) throw new Error("Cap must be ≥ 0");
      const hash = await writeContractAsync({
        address: CONTRACTS.LendingPool,
        abi: LENDING_POOL_ABI,
        functionName: "setLenderAllowance",
        args: [allowanceTarget as `0x${string}`, BigInt(cap)],
      });
      toast.success("Lender allowance updated", { description: <TxLink hash={hash} /> });
      setAllowanceTarget("");
    } catch (e: any) {
      toast.error("setLenderAllowance failed", {
        description: e?.shortMessage ?? e?.message,
      });
    } finally {
      setBusy(null);
    }
  };

  const setMax = async () => {
    try {
      setBusy("max");
      const v = Number(newMaxLoan);
      if (!v || v <= 0) throw new Error("Enter a positive max loan");
      const hash = await writeContractAsync({
        address: CONTRACTS.LendingPool,
        abi: LENDING_POOL_ABI,
        functionName: "setMaxLoanPerProof",
        args: [BigInt(v)],
      });
      toast.success("maxLoanPerProof updated", { description: <TxLink hash={hash} /> });
      setNewMaxLoan("");
    } catch (e: any) {
      toast.error("setMaxLoanPerProof failed", {
        description: e?.shortMessage ?? e?.message,
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="border-veil-auditor/30 bg-veil-auditor/[0.04]">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Settings className="h-4 w-4 text-veil-auditor" />
          Pool admin
          <Badge variant="warning">you are admin</Badge>
        </CardTitle>
        <CardDescription>
          Authorize lender counterparties and tune the per-loan ceiling. Production deployments
          would gate this behind a multisig or governance.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <Label className="text-xs uppercase tracking-wider text-muted-foreground">
            Authorize a lender
          </Label>
          <div className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
            <Input
              placeholder="0xLenderAddress…"
              value={allowanceTarget}
              onChange={(e) => setAllowanceTarget(e.target.value.trim())}
              className="font-mono"
            />
            <Input
              type="number"
              placeholder="Cap (USD)"
              value={allowanceCap}
              onChange={(e) => setAllowanceCap(e.target.value)}
              className="font-mono"
              min={0}
            />
            <Button onClick={setAllowance} disabled={busy === "allowance"} size="default">
              {busy === "allowance" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Set allowance"
              )}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Sets <span className="font-mono">lenderAllowance[lender] = cap</span>. Pass 0 to
            revoke. Resets <span className="font-mono">lenderConsumed</span> reset is implicit (set
            to a higher cap to allow more approvals; the consumed counter only goes up).
          </p>
        </div>
        <div className="space-y-2">
          <Label className="text-xs uppercase tracking-wider text-muted-foreground">
            Update per-loan ceiling
          </Label>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <Input
              type="number"
              placeholder="New maxLoanPerProof (USD)"
              value={newMaxLoan}
              onChange={(e) => setNewMaxLoan(e.target.value)}
              className="font-mono"
              min={1}
            />
            <Button onClick={setMax} disabled={busy === "max"} size="default">
              {busy === "max" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Set max"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Hard upper bound on a single loan&apos;s declared principal. The 12 × threshold ratio
            cap is enforced separately; the smaller of the two wins per approval.
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          Need to mint more cUSD into the pool reserve?{" "}
          <Link href="/employer" className="underline">
            /employer → Fund pool
          </Link>{" "}
          mints cUSD to whichever address you choose.
        </p>
      </CardContent>
    </Card>
  );
}

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
}) {
  return (
    <div className="rounded-md border border-border/60 bg-muted/20 p-3">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 font-display text-lg font-semibold">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

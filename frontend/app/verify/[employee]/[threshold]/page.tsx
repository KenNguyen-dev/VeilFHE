"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useReadContract } from "wagmi";
import { CONTRACTS, INCOME_ORACLE_ABI } from "@/lib/contracts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ProofExpiry } from "@/components/proof-expiry";
import { publicDecryptHandle, type PublicDecryptResult } from "@/lib/publicDecrypt";
import { formatRelativeTime, formatUSD, shortAddr } from "@/lib/utils";
import {
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  Loader2,
  AlertTriangle,
  Info,
  Copy,
  Check,
  Banknote,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";

const MAX_AGE = 24 * 60 * 60; // 24h

type Mode =
  | { kind: "threshold"; threshold: number }
  | { kind: "range"; low: number; high: number };

function parseSegment(seg: string | undefined): Mode | null {
  if (!seg) return null;
  const m = seg.match(/^(\d+)(?:-(\d+))?$/);
  if (!m) return null;
  const lo = Number(m[1]);
  if (!lo || lo <= 0) return null;
  if (m[2] === undefined) return { kind: "threshold", threshold: lo };
  const hi = Number(m[2]);
  if (!hi || hi <= 0 || hi < lo) return null;
  return { kind: "range", low: lo, high: hi };
}

export default function VerifyPage() {
  const params = useParams<{ employee: string; threshold: string }>();
  const employee = params.employee as `0x${string}`;
  const mode = useMemo(() => parseSegment(params.threshold), [params.threshold]);

  if (!mode) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card>
          <CardContent className="pt-6">
            <div className="rounded-md border border-veil-danger/30 bg-veil-danger/5 p-3 text-sm text-veil-danger">
              Invalid threshold segment. Expected <span className="font-mono">/verify/[addr]/[N]</span> or{" "}
              <span className="font-mono">/verify/[addr]/[low]-[high]</span>.
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }
  return mode.kind === "threshold" ? (
    <ThresholdVerify employee={employee} threshold={mode.threshold} />
  ) : (
    <RangeVerify employee={employee} low={mode.low} high={mode.high} />
  );
}

function ThresholdVerify({ employee, threshold }: { employee: `0x${string}`; threshold: number }) {
  const { data: proof, isLoading: proofLoading } = useReadContract({
    address: CONTRACTS.IncomeOracle,
    abi: INCOME_ORACLE_ABI,
    functionName: "getProof",
    args: [employee, BigInt(threshold)],
    query: { enabled: !!employee, refetchInterval: 5000 },
  });

  return (
    <VerifyView
      employee={employee}
      proof={proof}
      proofLoading={proofLoading}
      headerSubject={
        <>
          Verifying that {shortAddr(employee)} earns at least{" "}
          <span className="font-mono">{formatUSD(threshold)}</span>. The on-chain proof is signed by the{" "}
          <KmsTooltip />.
        </>
      }
      truthLabel={`Verified — earns at least ${formatUSD(threshold)}`}
      falseLabel={`Not verified — does not meet ${formatUSD(threshold)}`}
      lenderHref={`/lender/${employee}/${threshold}`}
      missingExplain={
        <>
          The employee <span className="font-mono">{shortAddr(employee)}</span> has not issued a proof for
          threshold <span className="font-mono">{formatUSD(threshold)}</span>. They need to call{" "}
          <span className="font-mono">proveIncomeAtLeast({threshold})</span> on IncomeOracle first.
        </>
      }
    />
  );
}

function RangeVerify({
  employee,
  low,
  high,
}: {
  employee: `0x${string}`;
  low: number;
  high: number;
}) {
  const { data: proof, isLoading: proofLoading } = useReadContract({
    address: CONTRACTS.IncomeOracle,
    abi: INCOME_ORACLE_ABI,
    functionName: "getRangeProof",
    args: [employee, BigInt(low), BigInt(high)],
    query: { enabled: !!employee, refetchInterval: 5000 },
  });

  return (
    <VerifyView
      employee={employee}
      proof={proof}
      proofLoading={proofLoading}
      headerSubject={
        <>
          Verifying that {shortAddr(employee)} earns between{" "}
          <span className="font-mono">{formatUSD(low)}</span> and{" "}
          <span className="font-mono">{formatUSD(high)}</span>. The on-chain proof is signed by the{" "}
          <KmsTooltip />.
        </>
      }
      truthLabel={`Verified — earns between ${formatUSD(low)} and ${formatUSD(high)}`}
      falseLabel={`Not in range — outside ${formatUSD(low)}–${formatUSD(high)}`}
      lenderHref={null} // range proofs not consumable by LendingPool
      missingExplain={
        <>
          The employee <span className="font-mono">{shortAddr(employee)}</span> has not issued a range
          proof for{" "}
          <span className="font-mono">
            [{formatUSD(low)}, {formatUSD(high)}]
          </span>
          . They need to call{" "}
          <span className="font-mono">
            proveIncomeBetween({low}, {high})
          </span>{" "}
          on IncomeOracle first.
        </>
      }
    />
  );
}

function VerifyView({
  employee,
  proof,
  proofLoading,
  headerSubject,
  truthLabel,
  falseLabel,
  lenderHref,
  missingExplain,
}: {
  employee: `0x${string}`;
  proof: unknown;
  proofLoading: boolean;
  headerSubject: React.ReactNode;
  truthLabel: string;
  falseLabel: string;
  lenderHref: string | null;
  missingExplain: React.ReactNode;
}) {
  const [verifyState, setVerifyState] = useState<"idle" | "checking" | "true" | "false" | "error">(
    "idle",
  );
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [bytes, setBytes] = useState<PublicDecryptResult | null>(null);

  const record = proof as { handle: string; issuedAt: bigint; employer: string } | undefined;
  const handle = record?.handle;
  const issuedAt = record?.issuedAt ? Number(record.issuedAt) : 0;
  const ZERO = "0x0000000000000000000000000000000000000000000000000000000000000000";
  const exists = handle && handle !== ZERO;
  const ageSec = issuedAt ? Math.floor(Date.now() / 1000) - issuedAt : 0;
  const stale = exists && ageSec > MAX_AGE;

  useEffect(() => {
    if (!exists || stale) return;
    setVerifyState("checking");
    publicDecryptHandle(handle as string)
      .then((r) => {
        setBytes(r);
        setVerifyState(r.cleartext ? "true" : "false");
      })
      .catch((e) => {
        setVerifyState("error");
        setErrorMsg(e?.message ?? "Decryption failed");
      });
  }, [handle, exists, stale]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-accent" />
            Income proof verification
          </CardTitle>
          <CardDescription>{headerSubject}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {proofLoading && <Skel />}

          {!proofLoading && !exists && <NoProofBox explain={missingExplain} />}

          {!proofLoading && exists && stale && (
            <Banner
              icon={<Clock className="h-5 w-5" />}
              tone="danger"
              title="Proof is stale"
              body={`Issued ${formatRelativeTime(ageSec)}, exceeds the 24h freshness window. Ask the employee to re-issue.`}
            />
          )}

          {!proofLoading && exists && !stale && (
            <>
              {verifyState === "checking" && (
                <Banner
                  icon={<Loader2 className="h-5 w-5 animate-spin" />}
                  tone="muted"
                  title="Decrypting proof"
                  body="Fetching the cleartext + KMS signature from the Zama relayer…"
                />
              )}
              {verifyState === "true" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-md border border-veil-unlocked/40 bg-veil-unlocked/10 p-4">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 text-veil-unlocked" />
                      <div className="space-y-1">
                        <div className="text-base font-semibold text-veil-unlocked">{truthLabel}</div>
                        <div className="text-sm text-veil-unlocked/90">
                          Boolean was decrypted publicly and signed by the Zama KMS quorum. The actual
                          salary remains encrypted on-chain.
                        </div>
                      </div>
                    </div>
                    <ProofExpiry issuedAt={issuedAt} maxAgeSeconds={MAX_AGE} />
                  </div>

                  {lenderHref && (
                    <Link
                      href={lenderHref}
                      className="block rounded-md border border-primary/30 bg-primary/10 p-4 transition-colors hover:bg-primary/15"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="flex items-center gap-2 text-sm font-semibold text-primary">
                            <Banknote className="h-4 w-4" /> Are you a lender?
                          </div>
                          <p className="mt-1 text-xs text-primary/80">
                            Disburse cUSD to {shortAddr(employee)} via{" "}
                            <span className="font-mono">LendingPool.approveLoan</span>. The pool verifies
                            this proof on-chain via{" "}
                            <span className="font-mono">FHE.checkSignatures</span>.
                          </p>
                        </div>
                        <ArrowRight className="h-4 w-4 text-primary" />
                      </div>
                    </Link>
                  )}
                  {!lenderHref && (
                    <div className="rounded-md border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground">
                      Range proofs aren&apos;t consumed by the LendingPool in v3 — they&apos;re intended
                      for tier qualification (e.g. mortgage tiers, accreditation bands). The trustless
                      lending integration only accepts threshold proofs.
                    </div>
                  )}
                </div>
              )}
              {verifyState === "false" && (
                <Banner
                  icon={<XCircle className="h-5 w-5" />}
                  tone="danger"
                  title={falseLabel}
                  body="The encrypted comparison evaluated to false."
                />
              )}
              {verifyState === "error" && (
                <Banner
                  icon={<AlertTriangle className="h-5 w-5" />}
                  tone="danger"
                  title="Verification error"
                  body={errorMsg}
                />
              )}
            </>
          )}

          {exists && (
            <div className="grid gap-2 rounded-md border border-border/60 bg-muted/20 p-4 text-xs">
              <Row label="Employee" value={shortAddr(employee, 10, 8)} mono />
              <Row
                label="Issued"
                value={`${formatRelativeTime(ageSec)} (${new Date(issuedAt * 1000).toLocaleString()})`}
              />
              <Row label="Employer" value={shortAddr(record!.employer, 10, 8)} mono />
              <Row label="Proof handle" value={shortAddr(handle as string, 12, 8)} mono />
            </div>
          )}
        </CardContent>
      </Card>

      {bytes && verifyState === "true" && <ProofBytesCard bytes={bytes} handle={handle as string} />}

      <p className="text-center text-xs text-muted-foreground">
        Powered by the Zama Protocol · No wallet connection required to verify
      </p>
    </div>
  );
}

function KmsTooltip() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex cursor-help items-center gap-0.5 underline decoration-dotted underline-offset-2">
          Zama KMS quorum
          <Info className="h-3 w-3" />
        </span>
      </TooltipTrigger>
      <TooltipContent>
        The Zama KMS is a threshold-signature quorum. A proof is valid only if at least N-of-M registered
        signers attest to the boolean. Any verifier contract can enforce this on-chain via{" "}
        <span className="font-mono">FHE.checkSignatures</span>, so neither the employer nor the borrower
        can forge a proof.
      </TooltipContent>
    </Tooltip>
  );
}

function ProofBytesCard({ bytes, handle }: { bytes: PublicDecryptResult; handle: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4 text-primary" />
          On-chain verification bytes
        </CardTitle>
        <CardDescription>
          Pass these into a verifier contract&apos;s{" "}
          <span className="font-mono">
            FHE.checkSignatures(handles, abiEncodedClearValues, decryptionProof)
          </span>{" "}
          to enforce the proof trustlessly. The VeilFHE LendingPool already does this — see the
          &ldquo;lender&rdquo; flow above.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <CopyBlock label="handle" value={handle} />
        <CopyBlock label="abiEncodedClearValues" value={bytes.abiEncodedClearValues} />
        <CopyBlock label="decryptionProof" value={bytes.decryptionProof} />
      </CardContent>
    </Card>
  );
}

function CopyBlock({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    toast.success(`Copied ${label}`);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</span>
        <Button size="sm" variant="ghost" onClick={copy} className="h-6 px-2 text-xs">
          {copied ? <Check className="h-3 w-3 text-veil-unlocked" /> : <Copy className="h-3 w-3" />}
          <span className="ml-1">{copied ? "Copied" : "Copy"}</span>
        </Button>
      </div>
      <div className="break-all rounded-md border border-border/60 bg-background/50 p-2 font-mono text-[10px] text-muted-foreground">
        {value}
      </div>
    </div>
  );
}

function Banner({
  icon,
  tone,
  title,
  body,
}: {
  icon: React.ReactNode;
  tone: "success" | "danger" | "muted";
  title: string;
  body: string;
}) {
  const tones = {
    success: "border-veil-unlocked/40 bg-veil-unlocked/10 text-veil-unlocked",
    danger: "border-veil-danger/40 bg-veil-danger/10 text-veil-danger",
    muted: "border-border/60 bg-muted/30 text-muted-foreground",
  } as const;
  return (
    <div className={`flex items-start gap-3 rounded-md border p-4 ${tones[tone]}`}>
      <div className="mt-0.5">{icon}</div>
      <div className="space-y-1">
        <div className="text-base font-semibold">{title}</div>
        <div className="text-sm opacity-90">{body}</div>
      </div>
    </div>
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

function NoProofBox({ explain }: { explain: React.ReactNode }) {
  return (
    <div className="rounded-md border border-veil-danger/30 bg-veil-danger/5 p-4 text-sm">
      <div className="font-semibold text-veil-danger">No proof found</div>
      <div className="mt-1 text-muted-foreground">{explain}</div>
    </div>
  );
}

function Skel() {
  return <div className="h-24 animate-pulse rounded-md bg-muted/40" />;
}

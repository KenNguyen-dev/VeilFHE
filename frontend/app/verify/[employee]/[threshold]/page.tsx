"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useReadContract } from "wagmi";
import { CONTRACTS, INCOME_ORACLE_ABI } from "@/lib/contracts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { publicDecryptHandle } from "@/lib/publicDecrypt";
import { formatRelativeTime, formatUSD, shortAddr } from "@/lib/utils";
import { CheckCircle2, XCircle, Clock, ShieldCheck, Loader2, AlertTriangle } from "lucide-react";

const MAX_AGE = 24 * 60 * 60; // 24h

export default function VerifyPage() {
  const params = useParams<{ employee: string; threshold: string }>();
  const employee = params.employee as `0x${string}`;
  const thresholdNum = Number(params.threshold);

  const { data: proof, isLoading: proofLoading } = useReadContract({
    address: CONTRACTS.IncomeOracle,
    abi: INCOME_ORACLE_ABI,
    functionName: "getProof",
    args: [employee, BigInt(thresholdNum)],
    query: { enabled: !!employee && !!thresholdNum, refetchInterval: 5000 },
  });

  const [verifyState, setVerifyState] = useState<"idle" | "checking" | "true" | "false" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string>("");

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
      .then((v) => setVerifyState(v ? "true" : "false"))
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
          <CardDescription>
            Verifying that {shortAddr(employee)} earns at least <span className="font-mono">{formatUSD(thresholdNum)}</span>.
            The on-chain proof is signed by the Zama KMS quorum.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {proofLoading && <Skel />}

          {!proofLoading && !exists && <NoProof employee={employee} threshold={thresholdNum} />}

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
                <Banner
                  icon={<CheckCircle2 className="h-5 w-5" />}
                  tone="success"
                  title={`Verified — earns at least ${formatUSD(thresholdNum)}`}
                  body="Boolean was decrypted publicly and signed by the Zama KMS. The actual salary remains encrypted."
                />
              )}
              {verifyState === "false" && (
                <Banner
                  icon={<XCircle className="h-5 w-5" />}
                  tone="danger"
                  title={`Not verified — does not meet ${formatUSD(thresholdNum)}`}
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
              <Row label="Threshold" value={formatUSD(thresholdNum)} />
              <Row label="Issued" value={`${formatRelativeTime(ageSec)} (${new Date(issuedAt * 1000).toLocaleString()})`} />
              <Row label="Employer" value={shortAddr(record!.employer, 10, 8)} mono />
              <Row label="Proof handle" value={shortAddr(handle as string, 12, 8)} mono />
            </div>
          )}
        </CardContent>
      </Card>

      <p className="text-center text-xs text-muted-foreground">
        Powered by the Zama Protocol · No wallet connection required to verify
      </p>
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

function NoProof({ employee, threshold }: { employee: string; threshold: number }) {
  return (
    <div className="rounded-md border border-veil-danger/30 bg-veil-danger/5 p-4 text-sm">
      <div className="font-semibold text-veil-danger">No proof found</div>
      <div className="mt-1 text-muted-foreground">
        The employee <span className="font-mono">{shortAddr(employee)}</span> has not issued a proof for threshold{" "}
        <span className="font-mono">{formatUSD(threshold)}</span>. They need to call{" "}
        <span className="font-mono">proveIncomeAtLeast({threshold})</span> on IncomeOracle first.
      </div>
    </div>
  );
}

function Skel() {
  return <div className="h-24 animate-pulse rounded-md bg-muted/40" />;
}

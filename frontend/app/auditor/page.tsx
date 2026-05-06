"use client";

import { useState } from "react";
import { useAccount, useReadContract, useReadContracts, useSignTypedData } from "wagmi";
import { CONTRACTS, PAYROLL_ABI } from "@/lib/contracts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RoleGuard } from "@/components/role-guard";
import { userDecryptBatch } from "@/lib/userDecrypt";
import { formatUSD, shortAddr } from "@/lib/utils";
import { Download, Eye, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

const BATCH = 24; // stay well under the 2048-bit aggregate handle limit (24 × 64 = 1536 bits)

export default function AuditorPage() {
  return (
    <RoleGuard role="auditor">
      <AuditorDashboard />
    </RoleGuard>
  );
}

function AuditorDashboard() {
  const { address } = useAccount();
  const { signTypedDataAsync } = useSignTypedData();
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<Record<string, { salary?: bigint; accrued?: bigint }>>({});

  const { data: employees } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "getEmployees",
  });

  const list = (employees ?? []) as string[];

  const handles = useReadContracts({
    contracts: list.flatMap((e) => [
      { address: CONTRACTS.Payroll, abi: PAYROLL_ABI, functionName: "salaryOf", args: [e] },
      { address: CONTRACTS.Payroll, abi: PAYROLL_ABI, functionName: "accruedOf", args: [e] },
    ]) as any,
  });

  const decryptAll = async () => {
    try {
      setBusy(true);
      if (!handles.data) throw new Error("Handles not loaded yet");
      const ZERO = "0x0000000000000000000000000000000000000000000000000000000000000000";
      const tasks: { handle: string; contractAddress: string; employee: string; kind: "salary" | "accrued" }[] = [];
      list.forEach((emp, i) => {
        const s = handles.data?.[i * 2]?.result as string | undefined;
        const a = handles.data?.[i * 2 + 1]?.result as string | undefined;
        if (s && s !== ZERO) tasks.push({ handle: s, contractAddress: CONTRACTS.Payroll, employee: emp, kind: "salary" });
        if (a && a !== ZERO) tasks.push({ handle: a, contractAddress: CONTRACTS.Payroll, employee: emp, kind: "accrued" });
      });

      const next: typeof rows = {};
      for (let i = 0; i < tasks.length; i += BATCH) {
        const batch = tasks.slice(i, i + BATCH);
        const map = await userDecryptBatch(
          batch.map((t) => ({ handle: t.handle, contractAddress: t.contractAddress })),
          address!,
          ((typedData: any) => signTypedDataAsync(typedData)) as any,
        );
        for (const t of batch) {
          const v = map.get(t.handle.toLowerCase());
          if (v === undefined) continue;
          next[t.employee] = next[t.employee] ?? {};
          (next[t.employee] as any)[t.kind] = typeof v === "bigint" ? v : BigInt(v);
        }
      }
      setRows(next);
      toast.success(`Decrypted ${Object.keys(next).length} employees`);
    } catch (e: any) {
      toast.error("Decrypt failed", { description: e?.shortMessage ?? e?.message });
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const header = "address,salary_usd,accrued_usd\n";
    const body = list
      .map((e) => {
        const r = rows[e];
        const s = r?.salary !== undefined ? r.salary.toString() : "";
        const a = r?.accrued !== undefined ? r.accrued.toString() : "";
        return `${e},${s},${a}`;
      })
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `veilfhe-payroll-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totals = list.reduce(
    (acc, e) => {
      const r = rows[e];
      if (r?.salary) acc.salary += Number(r.salary);
      if (r?.accrued) acc.accrued += Number(r.accrued);
      return acc;
    },
    { salary: 0, accrued: 0 },
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-veil-auditor" />
                Auditor view
              </CardTitle>
              <CardDescription>
                {list.length} employees · your viewing key was granted by the contract on every salary handle.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button onClick={decryptAll} disabled={busy || list.length === 0}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                <span className="ml-2">Decrypt all</span>
              </Button>
              <Button onClick={exportCsv} variant="outline" disabled={Object.keys(rows).length === 0}>
                <Download className="h-4 w-4" />
                <span className="ml-2">CSV</span>
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2">
            <SummaryStat label="Monthly salary total" value={totals.salary} known={Object.keys(rows).length > 0} />
            <SummaryStat label="Outstanding accrued" value={totals.accrued} known={Object.keys(rows).length > 0} />
          </div>

          <div className="overflow-hidden rounded-md border border-border/60">
            <table className="w-full text-sm">
              <thead className="bg-muted/30 text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="p-3 text-left">Employee</th>
                  <th className="p-3 text-right">Monthly salary</th>
                  <th className="p-3 text-right">Accrued</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {list.map((e) => {
                  const r = rows[e];
                  return (
                    <tr key={e} className="hover:bg-muted/20">
                      <td className="p-3 font-mono text-xs">{shortAddr(e, 10, 8)}</td>
                      <td className="p-3 text-right font-mono">
                        {r?.salary !== undefined ? formatUSD(r.salary) : <Locked />}
                      </td>
                      <td className="p-3 text-right font-mono">
                        {r?.accrued !== undefined ? formatUSD(r.accrued) : <Locked />}
                      </td>
                    </tr>
                  );
                })}
                {list.length === 0 && (
                  <tr>
                    <td colSpan={3} className="p-8 text-center text-muted-foreground">
                      No employees in this payroll yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-muted-foreground">
            Decryption is performed client-side via the Zama relayer. Each row pulls the ciphertext from on-chain
            storage and resolves it under your auditor key. Up to {BATCH} handles are batched per request to stay
            within the 2048-bit aggregate handle limit.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function Locked() {
  return <span className="veil-mono text-muted-foreground/60">🔒 encrypted</span>;
}

function SummaryStat({ label, value, known }: { label: string; value: number; known: boolean }) {
  return (
    <div className="rounded-md border border-veil-auditor/20 bg-veil-auditor/5 p-4">
      <div className="text-xs uppercase tracking-wider text-veil-auditor/80">{label}</div>
      <div className="mt-1 font-display text-2xl font-semibold">
        {known ? formatUSD(value) : <span className="veil-mono text-muted-foreground/60">🔒</span>}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useAccount, useReadContract, useWriteContract } from "wagmi";
import { CONTRACTS, PAYROLL_ABI, CUSD_ABI } from "@/lib/contracts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoleGuard } from "@/components/role-guard";
import { encryptUint64 } from "@/lib/encrypt-input";
import { shortAddr } from "@/lib/utils";
import { Plus, Play, Banknote, ShieldCheck, Pause, Loader2 } from "lucide-react";
import { toast } from "sonner";

export default function EmployerPage() {
  return (
    <RoleGuard role="employer">
      <EmployerDashboard />
    </RoleGuard>
  );
}

function EmployerDashboard() {
  const { address } = useAccount();
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);

  const { data: auditor, refetch: refetchAuditor } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "auditor",
  });
  const { data: oracleAddr } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "incomeOracle",
  });
  const { data: count, refetch: refetchCount } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "employeeCount",
  });
  const { data: employeeAddrs, refetch: refetchList } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "getEmployees",
  });

  const employees = (employeeAddrs ?? []) as string[];

  const [newEmployee, setNewEmployee] = useState("");
  const [salaryInputs, setSalaryInputs] = useState<Record<string, string>>({});
  const [newAuditor, setNewAuditor] = useState("");
  const [fundAmount, setFundAmount] = useState("100000");

  async function handle<T>(label: string, fn: () => Promise<T>) {
    try {
      setBusy(label);
      await fn();
      toast.success(`${label} ✓`);
      refetchList();
      refetchCount();
      refetchAuditor();
    } catch (e: any) {
      toast.error(`${label} failed`, { description: e?.shortMessage ?? e?.message });
    } finally {
      setBusy(null);
    }
  }

  const addEmployee = () =>
    handle("Add employee", async () => {
      await writeContractAsync({
        address: CONTRACTS.Payroll,
        abi: PAYROLL_ABI,
        functionName: "addEmployee",
        args: [newEmployee as `0x${string}`],
      });
      setNewEmployee("");
    });

  const setSalary = (employee: string) =>
    handle(`Set salary for ${shortAddr(employee)}`, async () => {
      const value = Number(salaryInputs[employee] ?? "0");
      if (!value || value <= 0) throw new Error("Enter a positive salary");
      const { handle, inputProof } = await encryptUint64(CONTRACTS.Payroll, address!, value);
      await writeContractAsync({
        address: CONTRACTS.Payroll,
        abi: PAYROLL_ABI,
        functionName: "setSalary",
        args: [employee as `0x${string}`, handle, inputProof],
      });
      setSalaryInputs((s) => ({ ...s, [employee]: "" }));
    });

  const runPayroll = () =>
    handle("Run payroll", async () => {
      if (!count || (count as bigint) === 0n) throw new Error("No employees");
      await writeContractAsync({
        address: CONTRACTS.Payroll,
        abi: PAYROLL_ABI,
        functionName: "runPayroll",
        args: [0n, count as bigint],
      });
    });

  const fundPool = () =>
    handle("Fund pool", async () => {
      const value = Number(fundAmount);
      if (!value || value <= 0) throw new Error("Enter a positive amount");
      const { handle, inputProof } = await encryptUint64(CONTRACTS.CUSD, address!, value);
      await writeContractAsync({
        address: CONTRACTS.CUSD,
        abi: CUSD_ABI,
        functionName: "mint",
        args: [CONTRACTS.Payroll, handle, inputProof],
      });
    });

  const setAuditor = () =>
    handle("Rotate auditor", async () => {
      if (!newAuditor.startsWith("0x")) throw new Error("Invalid address");
      await writeContractAsync({
        address: CONTRACTS.Payroll,
        abi: PAYROLL_ABI,
        functionName: "setAuditor",
        args: [newAuditor as `0x${string}`],
      });
      setNewAuditor("");
    });

  const togglePause = (employee: string, currentlyPaused: boolean) =>
    handle(`${currentlyPaused ? "Unpause" : "Pause"} ${shortAddr(employee)}`, async () => {
      await writeContractAsync({
        address: CONTRACTS.Payroll,
        abi: PAYROLL_ABI,
        functionName: "pauseEmployee",
        args: [employee as `0x${string}`, !currentlyPaused],
      });
    });

  return (
    <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Employees</CardTitle>
            <CardDescription>
              {(count ?? 0n).toString()} on the books · auditor{" "}
              <span className="veil-mono text-foreground">{shortAddr(auditor as string)}</span>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2">
              <Input
                placeholder="0xEmployeeAddress…"
                value={newEmployee}
                onChange={(e) => setNewEmployee(e.target.value)}
                className="font-mono"
              />
              <Button onClick={addEmployee} disabled={busy === "Add employee"}>
                {busy === "Add employee" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                <span className="ml-1.5">Add</span>
              </Button>
            </div>

            {employees.length > 0 ? (
              <div className="divide-y divide-border/60 rounded-md border border-border/60">
                {employees.map((e) => (
                  <EmployeeRow
                    key={e}
                    employee={e}
                    salaryInput={salaryInputs[e] ?? ""}
                    onSalaryChange={(v) => setSalaryInputs((s) => ({ ...s, [e]: v }))}
                    onSetSalary={() => setSalary(e)}
                    onTogglePause={togglePause}
                    busyLabel={busy}
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-md bg-muted/30 p-4 text-sm text-muted-foreground">
                No employees yet. Add an address above to get started.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Run payroll</CardTitle>
            <CardDescription>
              Add this period&apos;s salary to every employee&apos;s accrued balance.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={runPayroll} disabled={busy === "Run payroll"} size="lg" className="w-full">
              {busy === "Run payroll" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              <span className="ml-2">Run payroll</span>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Fund pool</CardTitle>
            <CardDescription>Mint cUSD to the Payroll contract (DEMO faucet).</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2">
              <Input
                type="number"
                value={fundAmount}
                onChange={(e) => setFundAmount(e.target.value)}
                className="font-mono"
              />
              <Button onClick={fundPool} disabled={busy === "Fund pool"}>
                {busy === "Fund pool" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Banknote className="h-4 w-4" />}
                <span className="ml-1.5">Mint</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Auditor</CardTitle>
            <CardDescription>
              Rotation re-grants ACL on every existing salary handle in one tx.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-md border border-veil-auditor/30 bg-veil-auditor/5 p-3 text-xs">
              <div className="text-muted-foreground">Current</div>
              <div className="veil-mono text-foreground">{auditor as string}</div>
            </div>
            <div className="flex gap-2">
              <Input
                placeholder="0xNewAuditor…"
                value={newAuditor}
                onChange={(e) => setNewAuditor(e.target.value)}
                className="font-mono"
              />
              <Button onClick={setAuditor} disabled={busy === "Rotate auditor"} variant="outline">
                {busy === "Rotate auditor" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                <span className="ml-1.5">Rotate</span>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Income oracle: <span className="veil-mono">{shortAddr(oracleAddr as string)}</span>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function EmployeeRow({
  employee,
  salaryInput,
  onSalaryChange,
  onSetSalary,
  onTogglePause,
  busyLabel,
}: {
  employee: string;
  salaryInput: string;
  onSalaryChange: (v: string) => void;
  onSetSalary: () => void;
  onTogglePause: (employee: string, paused: boolean) => void;
  busyLabel: string | null;
}) {
  const { data: salary } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "salaryOf",
    args: [employee as `0x${string}`],
  });
  const { data: paused } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "paused",
    args: [employee as `0x${string}`],
  });

  const ZERO = "0x0000000000000000000000000000000000000000000000000000000000000000";
  const hasSalary = salary && (salary as string) !== ZERO;
  const isPaused = !!paused;
  const setLabel = `Set salary for ${shortAddr(employee)}`;
  const pauseLabel = `${isPaused ? "Unpause" : "Pause"} ${shortAddr(employee)}`;

  return (
    <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col">
        <span className="font-mono text-sm">{shortAddr(employee, 10, 8)}</span>
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
          {hasSalary ? "salary set" : "no salary yet"}
          {isPaused ? " · paused" : ""}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Input
          type="number"
          placeholder={hasSalary ? "Update amount" : "Salary amount"}
          value={salaryInput}
          onChange={(e) => onSalaryChange(e.target.value)}
          className="w-36 font-mono"
        />
        <Button size="sm" variant="outline" onClick={onSetSalary} disabled={busyLabel === setLabel}>
          {busyLabel === setLabel ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Encrypt & set"}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          onClick={() => onTogglePause(employee, isPaused)}
          disabled={busyLabel === pauseLabel}
          title={isPaused ? "Unpause" : "Pause"}
        >
          {busyLabel === pauseLabel ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Pause className={`h-3.5 w-3.5 ${isPaused ? "text-veil-danger" : ""}`} />
          )}
        </Button>
      </div>
    </div>
  );
}

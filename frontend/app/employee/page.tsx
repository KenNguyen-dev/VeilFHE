"use client";

import { useEffect, useMemo, useState } from "react";
import { useAccount, useReadContract, useSignTypedData, useWriteContract } from "wagmi";
import { CONTRACTS, PAYROLL_ABI, INCOME_ORACLE_ABI, CUSD_ABI } from "@/lib/contracts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoleGuard } from "@/components/role-guard";
import { EncryptedAmount } from "@/components/encrypted-amount";
import { userDecryptBatch } from "@/lib/userDecrypt";
import { Banknote, FileSignature, Loader2, Copy, Check } from "lucide-react";
import { toast } from "sonner";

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

  const [threshold, setThreshold] = useState("4000");
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
      await writeContractAsync({
        address: CONTRACTS.Payroll,
        abi: PAYROLL_ABI,
        functionName: "claim",
      });
      toast.success("Claim submitted ✓");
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
      const t = Number(threshold);
      if (!t || t <= 0) throw new Error("Enter a positive threshold");
      await writeContractAsync({
        address: CONTRACTS.IncomeOracle,
        abi: INCOME_ORACLE_ABI,
        functionName: "proveIncomeAtLeast",
        args: [BigInt(t)],
      });
      const url = `${window.location.origin}/verify/${address}/${t}`;
      setProofUrl(url);
      toast.success("Income proof published", { description: "Shareable link copied below." });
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
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Your salary</CardTitle>
          <CardDescription>Encrypted on-chain. Only you and the auditor hold a viewing key.</CardDescription>
        </CardHeader>
        <CardContent>
          <EncryptedAmount
            label="Monthly salary"
            handle={salary as string}
            decryptedValue={decryptedSalary}
            loading={busy === "Decrypt salary"}
            onDecrypt={() => decrypt("Decrypt salary", salary as string, CONTRACTS.Payroll, setDecryptedSalary)}
          />
          <EncryptedAmount
            label="Accrued (unclaimed)"
            handle={accrued as string}
            decryptedValue={decryptedAccrued}
            loading={busy === "Decrypt accrued"}
            onDecrypt={() => decrypt("Decrypt accrued", accrued as string, CONTRACTS.Payroll, setDecryptedAccrued)}
          />
          <EncryptedAmount
            label="cUSD wallet balance"
            handle={balance as string}
            decryptedValue={decryptedBalance}
            loading={busy === "Decrypt balance"}
            onDecrypt={() => decrypt("Decrypt balance", balance as string, CONTRACTS.CUSD, setDecryptedBalance)}
          />
          <Button onClick={claim} disabled={busy === "Claim"} size="lg" className="w-full">
            {busy === "Claim" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Banknote className="h-4 w-4" />}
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
            Prove <span className="font-mono">salary ≥ X</span> to a bank, landlord, or lender — without
            revealing your salary. The shareable URL works for anyone, no wallet required. Verifiers reject
            proofs older than 24 hours.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div>
            <Label htmlFor="threshold">Threshold (USD)</Label>
            <Input
              id="threshold"
              type="number"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              className="mt-2 font-mono"
            />
          </div>
          <Button onClick={generateProof} disabled={busy === "Generate proof"} size="lg" className="w-full">
            {busy === "Generate proof" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSignature className="h-4 w-4" />}
            <span className="ml-2">Generate shareable proof</span>
          </Button>

          {proofUrl && (
            <div className="rounded-md border border-accent/30 bg-accent/5 p-3">
              <div className="mb-1 text-xs uppercase tracking-wider text-accent">Shareable link</div>
              <div className="flex items-center gap-2">
                <span className="flex-1 truncate font-mono text-xs">{proofUrl}</span>
                <Button size="sm" variant="ghost" onClick={copyLink}>
                  {copied ? <Check className="h-3.5 w-3.5 text-veil-unlocked" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Anyone with this URL can verify the proof — they&apos;ll see ✅ true / ❌ false, but never the salary.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

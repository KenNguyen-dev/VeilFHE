"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { isAddress } from "viem";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Banknote, ArrowRight, Coins } from "lucide-react";

export default function LenderEntry() {
  const router = useRouter();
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
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="space-y-3 text-center">
        <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium uppercase tracking-wider text-primary">
          <Banknote className="h-3.5 w-3.5" /> Confidential lending · Trustless on-chain verification
        </div>
        <h1 className="font-display text-4xl font-semibold tracking-tight">
          Approve a confidential loan
        </h1>
        <p className="text-muted-foreground">
          The lender pool consumes a KMS-signed income-threshold proof on-chain via{" "}
          <span className="font-mono">FHE.checkSignatures</span>, then disburses encrypted cUSD to the
          borrower. Neither the salary nor the loan principal touch the public mempool in plaintext.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Coins className="h-5 w-5 text-primary" />
            Borrower lookup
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

      <p className="text-center text-xs text-muted-foreground">
        On-chain verification: <span className="font-mono">LendingPool.approveLoan(...)</span> calls{" "}
        <span className="font-mono">FHE.checkSignatures</span> against the Zama KMS quorum before disbursing.
      </p>
    </div>
  );
}

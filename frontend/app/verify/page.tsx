"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { isAddress } from "viem";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ShieldCheck, ArrowRight, FileSignature } from "lucide-react";

export default function VerifyEntry() {
  const router = useRouter();
  const [employee, setEmployee] = useState("");
  const [threshold, setThreshold] = useState("4000");
  const [highBound, setHighBound] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isAddress(employee)) {
      setError("Enter a valid 0x… employee address");
      return;
    }
    const t = Number(threshold);
    if (!t || t <= 0) {
      setError("Enter a positive threshold");
      return;
    }
    if (highBound.trim() === "") {
      router.push(`/verify/${employee}/${t}`);
      return;
    }
    const hi = Number(highBound);
    if (!hi || hi <= 0) {
      setError("Enter a positive high bound or leave it empty");
      return;
    }
    if (hi < t) {
      setError("High must be ≥ low");
      return;
    }
    router.push(`/verify/${employee}/${t}-${hi}`);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="space-y-3 text-center">
        <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-medium uppercase tracking-wider text-accent">
          <ShieldCheck className="h-3.5 w-3.5" /> Public verifier · No wallet required
        </div>
        <h1 className="font-display text-4xl font-semibold tracking-tight">
          Verify an income proof
        </h1>
        <p className="text-muted-foreground">
          Paste an employee&apos;s address and the threshold the proof was issued for. The relayer will
          fetch the on-chain ciphertext, decrypt the boolean, and return the KMS quorum signature. The
          actual salary stays encrypted.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileSignature className="h-5 w-5 text-accent" />
            Proof lookup
          </CardTitle>
          <CardDescription>
            Threshold proof:{" "}
            <span className="font-mono text-foreground">/verify/[employee]/[threshold]</span>
            <br />
            Range proof:{" "}
            <span className="font-mono text-foreground">/verify/[employee]/[low]-[high]</span>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="employee">Employee address</Label>
              <Input
                id="employee"
                placeholder="0x..."
                value={employee}
                onChange={(e) => setEmployee(e.target.value.trim())}
                className="font-mono"
                autoFocus
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="threshold">Threshold (USD)</Label>
                <Input
                  id="threshold"
                  type="number"
                  placeholder="4000"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  className="font-mono"
                  min={1}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="highBound">
                  To <span className="text-muted-foreground">(optional, range)</span>
                </Label>
                <Input
                  id="highBound"
                  type="number"
                  placeholder="—"
                  value={highBound}
                  onChange={(e) => setHighBound(e.target.value)}
                  className="font-mono"
                  min={1}
                />
              </div>
              <p className="col-span-2 -mt-1 text-xs text-muted-foreground">
                Leave the right field empty for a threshold proof (≥). Fill it for a range proof
                (low ≤ salary ≤ high).
              </p>
            </div>
            {error && (
              <div className="rounded-md border border-veil-danger/40 bg-veil-danger/10 p-3 text-sm text-veil-danger">
                {error}
              </div>
            )}
            <Button type="submit" size="lg" className="w-full">
              Verify proof <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </form>
        </CardContent>
      </Card>

      <p className="text-center text-xs text-muted-foreground">
        Verifiers can also verify on-chain via{" "}
        <span className="font-mono">FHE.checkSignatures(handles, abiEncodedClearValues, decryptionProof)</span>{" "}
        — see the README for the trustless integration path.
      </p>
    </div>
  );
}

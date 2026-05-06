"use client";

import { useAccount } from "wagmi";
import { useReadContract } from "wagmi";
import { CONTRACTS, PAYROLL_ABI } from "@/lib/contracts";
import { ShieldAlert, Wallet } from "lucide-react";
import { ConnectButton } from "./connect-button";
import { shortAddr } from "@/lib/utils";

type Role = "employer" | "auditor" | "employee";

export function RoleGuard({ role, children }: { role: Role; children: React.ReactNode }) {
  const { address, isConnected } = useAccount();
  const { data: employer } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "employer",
  });
  const { data: auditor } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "auditor",
  });
  const { data: isEmployee } = useReadContract({
    address: CONTRACTS.Payroll,
    abi: PAYROLL_ABI,
    functionName: "isEmployee",
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  if (!isConnected) {
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <Wallet className="h-10 w-10 text-muted-foreground" />
        <div>
          <h2 className="text-xl font-semibold">Connect your wallet</h2>
          <p className="mt-1 text-sm text-muted-foreground">This page is gated by an on-chain role.</p>
        </div>
        <ConnectButton />
      </div>
    );
  }

  let allowed = false;
  let expected = "";
  if (role === "employer") {
    allowed = !!address && !!employer && (employer as string).toLowerCase() === address.toLowerCase();
    expected = (employer as string) ?? "";
  } else if (role === "auditor") {
    allowed = !!address && !!auditor && (auditor as string).toLowerCase() === address.toLowerCase();
    expected = (auditor as string) ?? "";
  } else {
    allowed = !!isEmployee;
  }

  if (!allowed) {
    return (
      <div className="veil-card mx-auto max-w-lg p-8 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-veil-danger" />
        <h2 className="mt-3 text-xl font-semibold">Access denied</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          This page requires the <span className="font-semibold text-foreground">{role}</span> role.
        </p>
        <div className="mt-4 grid gap-1 text-xs text-muted-foreground">
          <span>Connected as <span className="veil-mono text-foreground">{shortAddr(address)}</span></span>
          {role !== "employee" && (
            <span>Expected <span className="veil-mono text-foreground">{shortAddr(expected)}</span></span>
          )}
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

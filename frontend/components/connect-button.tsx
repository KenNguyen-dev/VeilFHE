"use client";

import { useAccount, useConnect, useDisconnect } from "wagmi";
import { Button } from "./ui/button";
import { shortAddr } from "@/lib/utils";
import { Wallet, LogOut } from "lucide-react";

export function ConnectButton() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  if (isConnected && address) {
    return (
      <div className="flex items-center gap-2">
        <span className="handle-pill" title={address}>
          <Wallet className="h-3.5 w-3.5" />
          {shortAddr(address)}
        </span>
        <Button variant="ghost" size="sm" onClick={() => disconnect()} aria-label="Disconnect">
          <LogOut className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  const injected = connectors.find((c) => c.id === "injected") ?? connectors[0];
  return (
    <Button
      onClick={() => injected && connect({ connector: injected })}
      disabled={isPending || !injected}
      size="sm"
    >
      <Wallet className="h-4 w-4 mr-2" />
      {isPending ? "Connecting…" : "Connect wallet"}
    </Button>
  );
}

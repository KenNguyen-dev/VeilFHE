"use client";

import { ExternalLink } from "lucide-react";
import { txUrl } from "@/lib/etherscan";

/**
 * Inline link to an Etherscan tx page. Use as the `description` of a `toast.success`
 * call after a confirmed write. Falls back to the provided `fallback` text when the
 * current chain doesn't have a known explorer (e.g., local hardhat).
 */
export function TxLink({ hash, fallback }: { hash: string; fallback?: string }) {
  const url = txUrl(hash);
  if (!url) return <span>{fallback ?? `tx ${hash.slice(0, 10)}…${hash.slice(-6)}`}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
    >
      View on Etherscan <ExternalLink className="h-3 w-3" />
    </a>
  );
}

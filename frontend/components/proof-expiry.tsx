"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";

const DEFAULT_MAX_AGE = 24 * 60 * 60; // 24h

function format(remainingSec: number): string {
  if (remainingSec <= 0) return "Expired";
  const h = Math.floor(remainingSec / 3600);
  const m = Math.floor((remainingSec % 3600) / 60);
  const s = remainingSec % 60;
  if (h > 0) return `Expires in ${h}h ${m}m`;
  if (m > 0) return `Expires in ${m}m ${s}s`;
  return `Expires in ${s}s`;
}

function variantFor(remainingSec: number): "success" | "warning" | "danger" {
  if (remainingSec <= 0) return "danger";
  if (remainingSec < 60 * 60) return "danger"; // < 1h
  if (remainingSec < 6 * 60 * 60) return "warning"; // < 6h
  return "success";
}

/**
 * Live countdown for an income-proof's freshness window.
 *
 * @param issuedAt Unix seconds when the proof was issued on-chain.
 * @param maxAgeSeconds Staleness window (default = `IncomeOracle.MAX_PROOF_AGE` = 24h).
 */
export function ProofExpiry({
  issuedAt,
  maxAgeSeconds = DEFAULT_MAX_AGE,
}: {
  issuedAt: number;
  maxAgeSeconds?: number;
}) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const remaining = issuedAt + maxAgeSeconds - now;

  useEffect(() => {
    if (remaining <= 0) return;
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    // Tick every second when < 5min, otherwise every 30s.
    const interval = remaining < 300 ? 1000 : 30000;
    const id = setInterval(tick, interval);
    return () => clearInterval(id);
  }, [remaining]);

  return (
    <Badge variant={variantFor(remaining)}>
      <Clock className="h-3 w-3" />
      {format(remaining)}
    </Badge>
  );
}

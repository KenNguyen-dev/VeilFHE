"use client";

import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { cn, formatUSD, shortAddr } from "@/lib/utils";
import { Button } from "./ui/button";

type Props = {
  handle?: string;
  decryptedValue?: bigint | null;
  onDecrypt?: () => Promise<void> | void;
  loading?: boolean;
  className?: string;
  /** When set, renders the decrypted amount as USD; otherwise shows the bigint. */
  asCurrency?: boolean;
  label?: string;
};

const ZERO_HASH = "0x0000000000000000000000000000000000000000000000000000000000000000";

/**
 * The lock→eye component. The visual hook of the demo:
 * shows a ciphertext handle until the viewer presses "Decrypt to me",
 * then reveals the cleartext with a glow animation.
 */
export function EncryptedAmount({
  handle,
  decryptedValue,
  onDecrypt,
  loading,
  className,
  asCurrency = true,
  label,
}: Props) {
  const [busy, setBusy] = useState(false);
  const isUninitialized = !handle || handle === ZERO_HASH;

  if (isUninitialized) {
    return (
      <div className={cn("flex items-center gap-2 text-muted-foreground/60", className)}>
        <span className="veil-mono">— uninitialized —</span>
      </div>
    );
  }

  const decrypted = decryptedValue !== undefined && decryptedValue !== null;

  const displayValue = decrypted
    ? asCurrency
      ? formatUSD(decryptedValue!)
      : decryptedValue!.toString()
    : null;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {label && <span className="text-xs uppercase tracking-wider text-muted-foreground">{label}</span>}
      {decrypted ? (
        <div
          className="inline-flex items-center gap-2 rounded-md border border-veil-unlocked/30 bg-veil-unlocked/10 px-3 py-2 animate-decrypt-glow"
          aria-label="Decrypted amount"
        >
          <Eye className="h-4 w-4 text-veil-unlocked" />
          <span className="font-display text-lg font-semibold text-veil-unlocked">{displayValue}</span>
          <span className="text-[10px] uppercase tracking-wider text-veil-unlocked/70">decrypted to you</span>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <div className="handle-pill" title={handle}>
            <EyeOff className="h-3.5 w-3.5" />
            <span>{shortAddr(handle, 10, 6)}</span>
            <span className="text-[10px] uppercase opacity-70">encrypted on-chain</span>
          </div>
          {onDecrypt && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || loading}
              onClick={async () => {
                try {
                  setBusy(true);
                  await onDecrypt();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy || loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
              <span className="ml-1.5">Decrypt</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

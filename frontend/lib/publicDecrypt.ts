"use client";

import { getPublicRelayerInstance } from "./relayer";

/**
 * Decrypt a publicly-decryptable handle via the Zama relayer (no wallet required).
 *
 * The SDK shape is:
 *   { clearValues: { "0x...handle": value }, abiEncodedClearValues, decryptionProof }
 * The cleartext lives under `clearValues`, NOT at the top level of the result.
 */
export async function publicDecryptHandle(handle: string): Promise<bigint | boolean> {
  const instance = await getPublicRelayerInstance();
  const { clearValues } = await instance.publicDecrypt([handle]);
  const target = handle.toLowerCase();
  for (const [k, v] of Object.entries(clearValues)) {
    if (k.toLowerCase() === target) {
      if (typeof v === "boolean") return v;
      if (typeof v === "bigint") return v;
      // Hex string fallback (e.g. for euint256 the value is `0x...`)
      return BigInt(v as string);
    }
  }
  throw new Error("Public decryption result missing for handle");
}

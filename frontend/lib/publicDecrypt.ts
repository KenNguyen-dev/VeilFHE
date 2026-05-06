"use client";

import { getPublicRelayerInstance } from "./relayer";

/**
 * Result of a public decryption: the cleartext for the requested handle plus the
 * raw bytes a verifier contract needs to call `FHE.checkSignatures` on-chain.
 */
export type PublicDecryptResult = {
  /** Decoded cleartext (boolean for `ebool`, bigint for `euintN`). */
  cleartext: bigint | boolean;
  /** ABI-encoded ordered cleartexts — pass directly to `FHE.checkSignatures`. */
  abiEncodedClearValues: `0x${string}`;
  /** KMS quorum signature bundle — pass directly to `FHE.checkSignatures`. */
  decryptionProof: `0x${string}`;
};

/**
 * Decrypt a publicly-decryptable handle via the Zama relayer (no wallet required).
 *
 * The SDK shape is:
 *   { clearValues: { "0x...handle": value }, abiEncodedClearValues, decryptionProof }
 * We surface all three so the caller can both display the cleartext AND submit the
 * raw bytes into a verifier contract's `FHE.checkSignatures(...)` call.
 */
export async function publicDecryptHandle(handle: string): Promise<PublicDecryptResult> {
  const instance = await getPublicRelayerInstance();
  const result = await instance.publicDecrypt([handle]);
  const { clearValues, abiEncodedClearValues, decryptionProof } = result;
  const target = handle.toLowerCase();
  for (const [k, v] of Object.entries(clearValues)) {
    if (k.toLowerCase() === target) {
      let cleartext: bigint | boolean;
      if (typeof v === "boolean") cleartext = v;
      else if (typeof v === "bigint") cleartext = v;
      else cleartext = BigInt(v as string); // hex string fallback (e.g. euint256)
      return { cleartext, abiEncodedClearValues, decryptionProof };
    }
  }
  throw new Error("Public decryption result missing for handle");
}

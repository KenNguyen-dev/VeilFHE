"use client";

import { getRelayerInstance } from "./relayer";

/**
 * Encrypt a single 64-bit value as input for a target contract function call.
 * Returns the handle and proof to pass to a contract function that accepts
 * (externalEuint64, bytes inputProof).
 */
export async function encryptUint64(
  contractAddress: string,
  userAddress: string,
  value: bigint | number,
): Promise<{ handle: `0x${string}`; inputProof: `0x${string}` }> {
  const instance = await getRelayerInstance();
  const builder = instance.createEncryptedInput(contractAddress, userAddress);
  builder.add64(typeof value === "bigint" ? value : BigInt(value));
  const result = await builder.encrypt();
  const handle = result.handles[0];
  const handleHex = (typeof handle === "string" ? handle : "0x" + Buffer.from(handle).toString("hex")) as `0x${string}`;
  const proof = result.inputProof;
  const proofHex = (typeof proof === "string" ? proof : "0x" + Buffer.from(proof).toString("hex")) as `0x${string}`;
  return { handle: handleHex, inputProof: proofHex };
}

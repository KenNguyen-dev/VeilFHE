"use client";

import { getRelayerInstance } from "./relayer";

const SESSION_KEY = "veilfhe.userDecrypt.session";
const DURATION_DAYS = 7;

type SessionPayload = {
  privateKey: string;
  publicKey: string;
  signature: string;
  startTimeStamp: number;
  contractAddresses: string[];
  userAddress: string;
};

function loadSession(userAddress: string, contractAddresses: string[]): SessionPayload | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionPayload;
    if (parsed.userAddress.toLowerCase() !== userAddress.toLowerCase()) return null;
    const stored = new Set(parsed.contractAddresses.map((a) => a.toLowerCase()));
    for (const c of contractAddresses) if (!stored.has(c.toLowerCase())) return null;
    const elapsed = (Date.now() / 1000 - parsed.startTimeStamp) / 86400;
    if (elapsed > DURATION_DAYS - 0.25) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveSession(p: SessionPayload) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(p));
}

/**
 * Decrypt one or more ciphertext handles for the connected user.
 * Caches the EIP-712 signature in sessionStorage so the user only signs once
 * per browser session (not once per route).
 *
 * @param handles  Array of { handle, contractAddress } pairs (≤ 32 per call to stay
 *                 under the 2048-bit aggregate handle limit).
 * @param signTypedData  EIP-712 signer (e.g. wagmi's signTypedDataAsync).
 * @returns        Map of handle → bigint clear value.
 */
export async function userDecryptBatch(
  handles: { handle: string; contractAddress: string }[],
  userAddress: string,
  signTypedData: (typedData: {
    domain: any;
    types: any;
    primaryType: string;
    message: any;
  }) => Promise<string>,
): Promise<Map<string, bigint>> {
  if (handles.length === 0) return new Map();
  const instance = await getRelayerInstance();
  const contractAddresses = Array.from(new Set(handles.map((h) => h.contractAddress)));

  let session = loadSession(userAddress, contractAddresses);
  if (!session) {
    const keypair = instance.generateKeypair();
    const startTimeStamp = Math.floor(Date.now() / 1000);
    const eip712 = instance.createEIP712(keypair.publicKey, contractAddresses, startTimeStamp, DURATION_DAYS);
    const signature = await signTypedData({
      domain: eip712.domain,
      types: { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
      primaryType: "UserDecryptRequestVerification",
      message: eip712.message,
    });
    session = {
      privateKey: keypair.privateKey,
      publicKey: keypair.publicKey,
      signature: signature.replace(/^0x/, ""),
      startTimeStamp,
      contractAddresses,
      userAddress,
    };
    saveSession(session);
  }

  const result = await instance.userDecrypt(
    handles.map((h) => ({ handle: h.handle, contractAddress: h.contractAddress })),
    session.privateKey,
    session.publicKey,
    session.signature,
    session.contractAddresses,
    session.userAddress,
    session.startTimeStamp,
    DURATION_DAYS,
  );

  const out = new Map<string, bigint>();
  for (const [k, v] of Object.entries(result)) {
    out.set(k.toLowerCase(), typeof v === "bigint" ? v : BigInt(v as any));
  }
  return out;
}

export function clearDecryptionSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

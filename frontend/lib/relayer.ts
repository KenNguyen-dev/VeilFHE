"use client";

// Resolve the instance type from the dynamic-imported function so we don't pull
// the relayer-sdk module graph during SSR / prerender.
type RelayerSdk = typeof import("@zama-fhe/relayer-sdk/web");
type FhevmInstance = Awaited<ReturnType<RelayerSdk["createInstance"]>>;

let _walletInstance: FhevmInstance | null = null;
let _walletInitPromise: Promise<FhevmInstance> | null = null;
let _publicInstance: FhevmInstance | null = null;
let _publicInitPromise: Promise<FhevmInstance> | null = null;

/**
 * Why the /web entry, not /bundle:
 *   The /bundle entry is a thin shim that reads `window.relayerSDK` — it expects
 *   a CDN <script> tag to populate that global, and otherwise returns undefined
 *   for every export. We import /web directly (real ESM, ships its own WASM),
 *   which works without any HTML script-tag wiring.
 *
 * Why dynamic import:
 *   The SDK touches `window` during module load. A static top-level import
 *   crashes Next.js prerendering with "window is not defined." Dynamic-import
 *   inside these client-only functions avoids the SSR phase.
 *
 * Why initSDK first:
 *   `await initSDK()` exactly once before `createInstance`, or the underlying
 *   WASM throws "not initialized." Both helpers below share that bootstrap.
 */
async function loadSdk() {
  if (typeof window === "undefined") throw new Error("Relayer SDK requires a browser environment");
  const sdk = await import("@zama-fhe/relayer-sdk/web");
  await sdk.initSDK();
  return sdk;
}

/**
 * Wallet-bound instance — required for `userDecrypt` and `createEncryptedInput`,
 * which need access to the connected wallet's signing keys + address.
 */
export async function getRelayerInstance(): Promise<FhevmInstance> {
  if (_walletInstance) return _walletInstance;
  if (_walletInitPromise) return _walletInitPromise;
  _walletInitPromise = (async () => {
    if (!(window as any).ethereum) throw new Error("No injected provider (window.ethereum) detected");
    const sdk = await loadSdk();
    const inst = await sdk.createInstance({ ...sdk.SepoliaConfig, network: (window as any).ethereum });
    _walletInstance = inst;
    return inst;
  })();
  return _walletInitPromise;
}

/**
 * Public (read-only) instance — for `publicDecrypt`. Uses an RPC URL string
 * so the verify page works for visitors who have no wallet installed.
 *
 * Falls back to the env-configured Sepolia RPC, then a known public endpoint.
 */
export async function getPublicRelayerInstance(): Promise<FhevmInstance> {
  if (_publicInstance) return _publicInstance;
  if (_publicInitPromise) return _publicInitPromise;
  _publicInitPromise = (async () => {
    const rpc =
      process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ||
      (typeof window !== "undefined" && (window as any).ethereum) ||
      "https://ethereum-sepolia-rpc.publicnode.com";
    const sdk = await loadSdk();
    const inst = await sdk.createInstance({ ...sdk.SepoliaConfig, network: rpc });
    _publicInstance = inst;
    return inst;
  })();
  return _publicInitPromise;
}

export type { FhevmInstance };

import { CHAIN_ID } from "./contracts";

const EXPLORERS: Record<number, string> = {
  1: "https://etherscan.io",
  11155111: "https://sepolia.etherscan.io",
  // Local hardhat (31337) intentionally absent — returns null below.
};

export function txUrl(hash: string, chainId: number = CHAIN_ID): string | null {
  const base = EXPLORERS[chainId];
  return base ? `${base}/tx/${hash}` : null;
}

export function addrUrl(addr: string, chainId: number = CHAIN_ID): string | null {
  const base = EXPLORERS[chainId];
  return base ? `${base}/address/${addr}` : null;
}

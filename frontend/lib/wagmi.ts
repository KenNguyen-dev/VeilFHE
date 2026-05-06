import { createConfig, http } from "wagmi";
import { sepolia, hardhat } from "wagmi/chains";
import { injected } from "wagmi/connectors";

// Use only the injected connector — covers MetaMask, Rabby, Brave, etc. without
// the metaMask() connector's heavy native-deps tail (avoids @react-native-* warnings).
// NEXT_PUBLIC_SEPOLIA_RPC_URL flows from frontend/.env.local. If unset, viem
// falls back to its public Sepolia endpoint (rate-limited; fine for casual use).
const SEPOLIA_RPC_URL = process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL;

export const wagmiConfig = createConfig({
  chains: [sepolia, hardhat],
  connectors: [injected({ shimDisconnect: true })],
  transports: {
    [sepolia.id]: SEPOLIA_RPC_URL ? http(SEPOLIA_RPC_URL) : http(),
    [hardhat.id]: http("http://127.0.0.1:8545"),
  },
  ssr: true,
});

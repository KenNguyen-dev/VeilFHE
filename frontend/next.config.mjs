/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  webpack: (config) => {
    // The relayer SDK ships a WASM-backed worker bundle; it expects to run client-side.
    config.resolve.fallback = { ...config.resolve.fallback, fs: false, net: false, tls: false };
    return config;
  },
  experimental: {
    serverComponentsExternalPackages: ["@zama-fhe/relayer-sdk"],
  },
};
export default nextConfig;

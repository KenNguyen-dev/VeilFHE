import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Toaster } from "sonner";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "VeilFHE — Income proof for confidential payroll",
  description:
    "On-chain confidential payroll already works. Proving your income to a bank, landlord, or lender does not — until now. VeilFHE issues KMS-signed, replay-protected income-threshold proofs from encrypted salaries on the Zama Protocol.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen veil-grain">
        <Providers>
          <SiteHeader />
          <main className="container py-10">{children}</main>
          <Toaster theme="dark" richColors closeButton />
        </Providers>
      </body>
    </html>
  );
}

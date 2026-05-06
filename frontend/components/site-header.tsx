"use client";

import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { ConnectButton } from "./connect-button";

const NAV = [
  { href: "/employer", label: "Employer" },
  { href: "/employee", label: "Employee" },
  { href: "/auditor", label: "Auditor" },
  { href: "/verify", label: "Verify proof" },
  { href: "/lender", label: "Lender" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-background/70 backdrop-blur-md">
      <div className="container flex h-14 items-center justify-between">
        <Link href="/" className="flex items-center gap-2 font-display font-semibold tracking-tight">
          <span className="relative inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary/15 ring-1 ring-primary/30">
            <EyeOff className="absolute h-4 w-4 text-primary opacity-80" />
            <Eye className="h-4 w-4 text-primary opacity-0 transition-opacity group-hover:opacity-100" />
          </span>
          VeilFHE
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className="rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {n.label}
            </Link>
          ))}
          <div className="ml-2">
            <ConnectButton />
          </div>
        </nav>
      </div>
    </header>
  );
}

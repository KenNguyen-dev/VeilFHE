import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  FileSignature,
  Briefcase,
  User,
  CheckCircle2,
  XCircle,
  Sparkles,
  Banknote,
  Zap,
} from "lucide-react";
import { CONTRACTS, NETWORK } from "@/lib/contracts";
import { shortAddr } from "@/lib/utils";

export default function Landing() {
  return (
    <div className="space-y-24">
      {/* Hero */}
      <section className="grid gap-12 lg:grid-cols-2 lg:items-center">
        <div className="space-y-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-medium uppercase tracking-wider text-primary">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
            </span>
            Live on {NETWORK} · Powered by Zama Protocol
          </span>
          <h1 className="font-display text-5xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
            Confidential income.{" "}
            <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
              Trustless lending.
            </span>{" "}
            One primitive.
          </h1>
          <p className="max-w-xl text-lg text-muted-foreground">
            Other payroll projects stop at &ldquo;encrypted salaries.&rdquo; VeilFHE issues KMS-signed
            income-threshold proofs from encrypted salaries — and lets any smart contract gate logic
            on them via{" "}
            <span className="font-mono text-foreground">FHE.checkSignatures</span>. Payroll is just one
            issuer. Lending is the proof of impact.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/lender">
                Approve a confidential loan <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/employee">Generate a proof</Link>
            </Button>
          </div>
        </div>

        {/* Side-by-side hero card */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="veil-card p-5">
            <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
              <EyeOff className="h-3.5 w-3.5" /> What the lender sees
            </div>
            <div className="space-y-3 font-mono text-xs leading-relaxed">
              <div className="rounded bg-muted/40 p-2">
                <div className="text-muted-foreground/70">salaryOf(0xAlice…)</div>
                <div className="break-all text-muted-foreground">0x7f3a…b9c1 (encrypted)</div>
              </div>
              <div className="rounded border border-veil-unlocked/40 bg-veil-unlocked/5 p-2">
                <div className="text-muted-foreground/70">earns ≥ $4,000?</div>
                <div className="flex items-center gap-1.5 text-veil-unlocked">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span className="font-semibold">true</span>
                  <span className="text-[10px] uppercase opacity-70 not-italic">— KMS-signed</span>
                </div>
              </div>
            </div>
          </div>
          <div className="veil-card border-veil-unlocked/30 p-5">
            <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-veil-unlocked">
              <Eye className="h-3.5 w-3.5" /> What Alice sees
            </div>
            <div className="space-y-3">
              <div>
                <div className="text-xs text-muted-foreground">monthly salary</div>
                <div className="font-display text-2xl font-semibold text-veil-unlocked">$5,000.00</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">accrued</div>
                <div className="font-display text-2xl font-semibold text-veil-unlocked">$10,000.00</div>
              </div>
              <div className="text-[10px] uppercase tracking-wider text-veil-unlocked/70">
                Decrypted client-side under her ACL grant
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* The primitive */}
      <section id="verify" className="grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:items-center">
        <div className="space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-accent">
            <Sparkles className="h-4 w-4" /> The primitive
          </div>
          <h2 className="font-display text-3xl font-semibold tracking-tight">
            Encrypted comparison. Public boolean. Zero salary leakage.
          </h2>
          <p className="text-muted-foreground">
            The contract reads the encrypted salary, computes{" "}
            <span className="font-mono text-foreground">FHE.ge(salary, threshold)</span>, makes the resulting
            boolean publicly decryptable, and signs it with the Zama KMS quorum. Anyone with the URL gets a
            verifiable ✅/❌ — and never sees the salary. Replay protection is built in: every proof carries
            an <span className="font-mono text-foreground">issuedAt</span> timestamp; the verifier rejects
            anything older than 24 hours.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/employee">
                Try it as Alice <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
        <div className="veil-card space-y-3 p-5 font-mono text-xs leading-relaxed">
          <div className="text-muted-foreground/70">// IncomeOracle.sol</div>
          <pre className="overflow-x-auto whitespace-pre-wrap text-foreground">
{`function proveIncomeAtLeast(uint64 t)
  external returns (bytes32 handle)
{
  euint64 salary = payroll.salaryOf(msg.sender);
  ebool   ok     = FHE.ge(salary, FHE.asEuint64(t));
  FHE.allowThis(ok);
  FHE.makePubliclyDecryptable(ok);
  proofs[msg.sender][t] = ProofRecord({
    handle:   FHE.toBytes32(ok),
    issuedAt: uint64(block.timestamp),
    employer: payroll.employer()
  });
}`}
          </pre>
        </div>
      </section>

      {/* Differentiation */}
      <section className="space-y-6">
        <div className="space-y-2">
          <h2 className="font-display text-3xl font-semibold tracking-tight">
            Confidential payroll already exists. We built what was missing.
          </h2>
          <p className="max-w-3xl text-muted-foreground">
            Bron is paying salaries in encrypted USDT on Ethereum mainnet today. Blindroll, BlocPaie, DripPay,
            Paychain, cPay all ship working confidential payroll on fhEVM. None of them solve income proof —
            and Zama&apos;s own bounty program calls that out as the unsolved gap. VeilFHE is the missing primitive,
            with payroll as the test bed.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <CompareRow
            project="Bron + Zama (production)"
            has="First confidential payroll on Ethereum mainnet"
            missing="No public income-proof primitive"
          />
          <CompareRow
            project="Blindroll, BlocPaie"
            has="Confidential payroll with auditor ACL grants"
            missing="No threshold proofs · BlocPaie roadmaps ZK proofs (unbuilt)"
          />
          <CompareRow
            project="DripPay, Paychain, cPay"
            has="Privacy-first batch payroll, GDPR-by-design, ISO 20022 import"
            missing="No third-party income verification"
          />
          <CompareRow
            project="TrustScore"
            has="Selective ACL disclosure of income to specific lender addresses"
            missing="Per-lender ACL tx · no public verifier URL · no staleness window"
            highlight
          />
        </div>
      </section>

      {/* How it composes */}
      <section className="space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-primary">
            <Zap className="h-4 w-4" /> How it composes
          </div>
          <h2 className="font-display text-3xl font-semibold tracking-tight">
            Issue · Prove · Consume.
          </h2>
          <p className="max-w-3xl text-muted-foreground">
            The income proof isn&apos;t a payroll feature — it&apos;s a primitive. Three contracts, three
            jobs. Any one of them can be swapped (different issuer, different verifier) without changing the
            others.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <ComposeStep
            num="1"
            title="Issue"
            contract="Payroll.sol"
            description="Encrypted salaries. ACL-gated viewing keys. Employer + auditor + employee see cleartext under their respective keys."
          />
          <ComposeStep
            num="2"
            title="Prove"
            contract="IncomeOracle.sol"
            description="proveIncomeAtLeast(t) → publicly-decryptable ebool with a 24h replay-protection window."
            highlight
          />
          <ComposeStep
            num="3"
            title="Consume"
            contract="LendingPool.sol"
            description="approveLoan() calls FHE.checkSignatures on-chain, then disburses confidential cUSD to the borrower. Trustless."
          />
        </div>
      </section>

      {/* Five roles */}
      <section className="space-y-8">
        <div className="space-y-2">
          <h2 className="font-display text-3xl font-semibold tracking-tight">
            One contract surface. Five viewing keys.
          </h2>
          <p className="max-w-2xl text-muted-foreground">
            Same encrypted state on-chain. Different parties get different cleartext, governed by ACL grants
            in Solidity — not by trust.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <RoleCard
            icon={<Briefcase className="h-5 w-5" />}
            title="Employer"
            tag="ACL: write"
            href="/employer"
            description="Set encrypted salaries, run payroll, fund pool, rotate auditor."
          />
          <RoleCard
            icon={<User className="h-5 w-5" />}
            title="Employee"
            tag="ACL: read self"
            href="/employee"
            description="Decrypt your own salary client-side. Claim. Generate a shareable income proof in one click."
            tone="primary"
          />
          <RoleCard
            icon={<ShieldCheck className="h-5 w-5" />}
            title="Auditor"
            tag="ACL: read all"
            href="/auditor"
            description="Holds a viewing key over every salary by construction. Decrypts the full table, exports CSV."
            tone="auditor"
          />
          <RoleCard
            icon={<FileSignature className="h-5 w-5" />}
            title="Verifier"
            tag="No wallet"
            href="/verify"
            description="Anyone with a proof URL sees ✅/❌ and the KMS attribution — without ever seeing the salary."
            tone="accent"
          />
          <RoleCard
            icon={<Banknote className="h-5 w-5" />}
            title="Lender"
            tag="On-chain verifier"
            href="/lender"
            description="Confidential cUSD disbursed only after FHE.checkSignatures verifies the KMS quorum on-chain. Trustless."
            tone="primary"
            badge="The integration"
          />
        </div>
      </section>

      {/* Footer addresses */}
      <section className="rounded-xl border border-border/60 bg-muted/20 p-6 text-xs text-muted-foreground">
        <div className="mb-2 font-medium uppercase tracking-wider">Deployed contracts ({NETWORK})</div>
        <div className="grid gap-1 font-mono">
          <div>
            CUSD &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;
            <span className="text-foreground">{shortAddr(CONTRACTS.CUSD, 10, 8)}</span>
          </div>
          <div>
            Payroll &nbsp;&nbsp;&nbsp;
            <span className="text-foreground">{shortAddr(CONTRACTS.Payroll, 10, 8)}</span>
          </div>
          <div>
            Oracle &nbsp;&nbsp;&nbsp;&nbsp;
            <span className="text-foreground">{shortAddr(CONTRACTS.IncomeOracle, 10, 8)}</span>
          </div>
          <div>
            LendingPool &nbsp;
            <span className="text-foreground">{shortAddr(CONTRACTS.LendingPool, 10, 8)}</span>
          </div>
        </div>
      </section>
    </div>
  );
}

function ComposeStep({
  num,
  title,
  contract,
  description,
  highlight,
}: {
  num: string;
  title: string;
  contract: string;
  description: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`veil-card flex flex-col gap-3 p-5 ${
        highlight ? "border-accent/40 bg-accent/[0.04]" : ""
      }`}
    >
      <div className="flex items-center gap-3">
        <div
          className={`flex h-7 w-7 items-center justify-center rounded-full font-mono text-xs ${
            highlight ? "bg-accent/20 text-accent" : "bg-muted text-muted-foreground"
          }`}
        >
          {num}
        </div>
        <div className="font-display text-lg font-semibold">{title}</div>
      </div>
      <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{contract}</div>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

function RoleCard({
  icon,
  title,
  tag,
  description,
  href,
  tone = "default",
  badge,
}: {
  icon: React.ReactNode;
  title: string;
  tag: string;
  description: string;
  href: string;
  tone?: "default" | "primary" | "auditor" | "accent";
  badge?: string;
}) {
  const ring =
    tone === "primary"
      ? "hover:border-primary/40 hover:bg-primary/[0.04]"
      : tone === "auditor"
        ? "hover:border-veil-auditor/40 hover:bg-veil-auditor/[0.05]"
        : tone === "accent"
          ? "border-accent/30 hover:border-accent/60 hover:bg-accent/[0.06]"
          : "hover:border-foreground/20";
  const iconBg =
    tone === "primary"
      ? "bg-primary/10 text-primary"
      : tone === "auditor"
        ? "bg-veil-auditor/10 text-veil-auditor"
        : tone === "accent"
          ? "bg-accent/15 text-accent"
          : "bg-muted text-foreground";
  return (
    <Link href={href} className={`veil-card group flex flex-col gap-4 p-6 transition-colors ${ring}`}>
      <div className="flex items-center justify-between">
        <div className={`flex h-9 w-9 items-center justify-center rounded-md ${iconBg}`}>{icon}</div>
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{tag}</span>
      </div>
      <div>
        <div className="flex items-center gap-2">
          <h3 className="font-display text-xl font-semibold">{title}</h3>
          {badge && (
            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-accent">
              {badge}
            </span>
          )}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="mt-auto flex items-center text-sm font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">
        Open <ArrowRight className="ml-1 h-3.5 w-3.5" />
      </div>
    </Link>
  );
}

function CompareRow({
  project,
  has,
  missing,
  highlight,
}: {
  project: string;
  has: string;
  missing: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`veil-card flex flex-col gap-2 p-4 ${
        highlight ? "border-accent/30" : ""
      }`}
    >
      <div className="text-xs font-medium uppercase tracking-wider text-foreground">{project}</div>
      <div className="flex items-start gap-2 text-sm">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-veil-unlocked" />
        <span className="text-muted-foreground">{has}</span>
      </div>
      <div className="flex items-start gap-2 text-sm">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-veil-danger/80" />
        <span className="text-muted-foreground">{missing}</span>
      </div>
    </div>
  );
}

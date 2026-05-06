import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider transition-colors",
  {
    variants: {
      variant: {
        default: "border-border/60 bg-muted/40 text-muted-foreground",
        success: "border-veil-unlocked/40 bg-veil-unlocked/10 text-veil-unlocked",
        warning: "border-amber-500/40 bg-amber-500/10 text-amber-400",
        danger: "border-veil-danger/40 bg-veil-danger/10 text-veil-danger",
        accent: "border-accent/40 bg-accent/10 text-accent",
        muted: "border-border/40 bg-muted/20 text-muted-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, className }))} {...props} />;
}

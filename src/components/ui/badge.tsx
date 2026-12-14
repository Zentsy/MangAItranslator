import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold tracking-tight transition-colors",
  {
    variants: {
      variant: {
        default: "border-app-accent/40 bg-app-accent/15 text-app-accent",
        solid: "border-transparent bg-app-accent text-white",
        success: "border-app-success/40 bg-app-success/15 text-app-success",
        muted: "border-app-border/75 bg-app-bg text-app-text-secondary",
        outline: "border-app-border/80 bg-transparent text-app-text-primary",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };

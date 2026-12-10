import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md" | "icon" | "xs";

const VARIANTS: Record<Variant, string> = {
  primary: "btn-brand",
  secondary: "btn-secondary",
  ghost: "btn-ghost",
  danger: "btn-danger",
  subtle: "btn-subtle",
};

const SIZES: Record<Size, string> = {
  xs: "h-6 px-2 text-[length:var(--type-meta)] gap-1",
  sm: "h-7 px-2.5 text-[length:var(--type-chrome)] gap-1.5",
  md: "h-8 px-3 text-[length:var(--type-ui)] gap-1.5",
  icon: "h-7 w-7 justify-center",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children?: ReactNode;
}

export function Button({ variant = "secondary", size = "md", className, children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center whitespace-nowrap font-medium transition-colors duration-[var(--duration-hover)] ease-linear disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

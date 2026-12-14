import {
  forwardRef,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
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
  icon: "h-7 w-7 justify-center px-0",
};

interface ButtonBaseProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** Leading icon (or the only content of an icon button). */
  icon?: ReactNode;
  /**
   * The button opened a menu that is still open: keep the hover/active look
   * instead of dropping it back to rest while the panel is visible.
   */
  menuOpen?: boolean;
  /**
   * Busy state: shows a three-dot spinner over the label, blocks clicks and
   * Enter/Space, keeps the normal colours (a disabled look would read as
   * "cannot be used" instead of "working").
   */
  loading?: boolean;
}

type TextButtonProps = ButtonBaseProps & {
  size?: Exclude<Size, "icon">;
  children?: ReactNode;
};

// An icon-only button must carry an accessible name: the types reject a bare
// <Button size="icon">…</Button> without aria-label or aria-labelledby.
type IconButtonProps = ButtonBaseProps & {
  size: "icon";
  children?: ReactNode;
} & ({ "aria-label": string } | { "aria-labelledby": string });

export type ButtonProps = TextButtonProps | IconButtonProps;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", className, children, icon, menuOpen, loading, onClick, onKeyDown, ...props },
  ref,
) {
  const busy = Boolean(loading);
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(event);
    if (busy && (event.key === "Enter" || event.key === " ")) event.preventDefault();
  };
  return (
    <button
      ref={ref}
      type="button"
      {...props}
      className={cn(
        "relative inline-flex items-center justify-center whitespace-nowrap font-medium transition-colors duration-[var(--duration-hover)] ease-linear",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      data-menu-open={menuOpen ? "true" : undefined}
      data-loading={busy ? "true" : undefined}
      aria-busy={busy || undefined}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {icon ? (
        <span className={cn("inline-flex shrink-0 items-center justify-center [&>svg]:h-3.5 [&>svg]:w-3.5", busy && "opacity-0")}>
          {icon}
        </span>
      ) : null}
      {children !== undefined && children !== null ? (
        <span className={cn("inline-flex min-w-0 items-center gap-1.5", busy && "opacity-0")}>
          {children}
        </span>
      ) : null}
      {busy ? (
        <span className="btn-dots pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </button>
  );
});

import { LoaderCircle } from "lucide-react";
import { cn } from "../../lib/cn";

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span role="status" aria-live="polite" className={cn("inline-flex items-center gap-2 text-theme-text-tertiary", className)}>
      <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
      {label ? <span className="text-[length:var(--type-chrome)]">{label}</span> : null}
    </span>
  );
}

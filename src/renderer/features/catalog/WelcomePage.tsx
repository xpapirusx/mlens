import { lazy, Suspense, useState, type ReactNode } from "react";
import { ChevronRight, LayoutList, SquareTerminal } from "lucide-react";
import { MlensLogo } from "../../design-system/components/MlensLogo";
import { Spinner } from "../../design-system/components/Spinner";
import type { TerminalTarget } from "../../stores/session-store";
import { tr } from "../../lib/i18n";

// The welcome shell does not need xterm until the terminal row is used, so the
// lazy import keeps the renderer entry chunk as small as the dock keeps it.
const TerminalView = lazy(() =>
  import("../terminal/TerminalView").then((module) => ({ default: module.TerminalView })),
);

const LOCAL_SHELL: TerminalTarget = { type: "local" };

/**
 * Freelens' welcome page adapted to mLens: a centered mark, a short honest
 * explanation of where clusters come from, and the two entry points Freelens
 * offers (catalog + terminal). The terminal is a real local shell without a
 * cluster context — the PTY path does not require a KUBECONFIG.
 */
export function WelcomePage({ onBrowseClusters }: { onBrowseClusters: () => void }) {
  const [terminalOpen, setTerminalOpen] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-theme-base" data-testid="welcome-page">
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto px-6 py-10">
        <div className="w-full max-w-[400px] text-center">
          <MlensLogo className="mx-auto h-24 w-24 shadow-theme-lg" />
          <h1 className="mt-6 text-[length:var(--type-display)] font-semibold tracking-tight text-accent-text">
            {tr("Welcome to mLens!")}
          </h1>
          <p className="mx-auto mt-3 max-w-[380px] text-[length:var(--type-body)] leading-relaxed text-theme-text-secondary">
            {tr("mLens read your kubeconfig files on start and listed their clusters in the catalog — your centralized view for managing every cluster and its resources.")}
            <br />
            <br />
            {tr("Pick a cluster to connect, or open a local shell that belongs to no cluster.")}
          </p>

          <ul className="mt-6 space-y-2 text-left" data-testid="welcome-menu">
            <WelcomeAction
              icon={<LayoutList className="h-4 w-4" />}
              title={tr("Browse Clusters in Catalog")}
              onClick={onBrowseClusters}
            />
            <WelcomeAction
              icon={<SquareTerminal className="h-4 w-4" />}
              title={tr("Open a Terminal")}
              active={terminalOpen}
              onClick={() => setTerminalOpen(true)}
            />
          </ul>
        </div>
      </div>

      {terminalOpen ? (
        <div
          className="relative h-[340px] shrink-0 border-t border-theme-border bg-theme-surface"
          data-testid="welcome-terminal"
        >
          <Suspense fallback={<Spinner label={tr("Opening terminal…")} className="m-4" />}>
            <TerminalView target={LOCAL_SHELL} active onClose={() => setTerminalOpen(false)} />
          </Suspense>
        </div>
      ) : null}
    </div>
  );
}

function WelcomeAction({
  icon,
  title,
  active,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={[
          "focus-ring group flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
          active
            ? "border-skyhook-500/50 bg-skyhook-500/10"
            : "border-theme-border bg-theme-surface hover:border-skyhook-500/40 hover:bg-theme-hover",
        ].join(" ")}
      >
        <span className="text-theme-text-tertiary transition-colors group-hover:text-accent-text">
          {icon}
        </span>
        <span className="flex-1 text-[length:var(--type-body)] font-medium text-theme-text-primary">
          {title}
        </span>
        <ChevronRight className="h-4 w-4 text-theme-text-tertiary transition-colors group-hover:text-accent-text" />
      </button>
    </li>
  );
}

import { getCurrentLanguage, tr } from "./i18n";

function formatLocale(): string | undefined {
  return getCurrentLanguage() === "ru" ? "ru-RU" : undefined;
}

export function formatAge(timestamp?: string, now = Date.now()): string {
  if (!timestamp) return "–";
  const started = new Date(timestamp).getTime();
  if (Number.isNaN(started)) return "–";
  const seconds = Math.max(0, Math.round((now - started) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.round(hours / 24);
  return `${days}d`;
}

export function formatRelativeTime(timestamp?: string, now = Date.now()): string {
  if (!timestamp) return "–";
  const age = formatAge(timestamp, now);
  return age === "–" ? age : `${age} ${tr("ago")}`;
}

/**
 * Global timestamp display preference. AppShell calls this on every settings
 * change; all `formatTimestamp` call sites respect it without threading the
 * setting through every component.
 */
let preferredTimeZone: string | undefined;

export function setTimeZonePreference(value?: "local" | "utc"): void {
  preferredTimeZone = value === "utc" ? "UTC" : undefined;
}

export function formatTimestamp(timestamp?: string): string {
  if (!timestamp) return "–";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  return date.toLocaleString(formatLocale(), {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    ...(preferredTimeZone ? { timeZone: preferredTimeZone } : {}),
  });
}

/** Compact time-of-day for chart x-axes; honours the UTC preference. */
export function formatTimeOfDay(timestamp: number, withSeconds = false): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(formatLocale(), {
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    ...(preferredTimeZone ? { timeZone: preferredTimeZone } : {}),
  });
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) return "–";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB", "TiB", "PiB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

/** Parses Kubernetes CPU quantities ("100m", "2", "1.5") into millicores. */
export function parseCpu(value?: string | number): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "number") return value * 1000;
  const match = /^([0-9.]+)([a-zµ]*)$/i.exec(String(value).trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (Number.isNaN(amount)) return undefined;
  switch (match[2]) {
    case "n":
      return amount / 1e6;
    case "u":
    case "µ":
      return amount / 1000;
    case "m":
      return amount;
    default:
      return amount * 1000;
  }
}

/** Parses Kubernetes memory quantities into bytes. */
export function parseMemory(value?: string | number): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "number") return value;
  const text = String(value).trim();
  // Kubernetes quantities may use decimal exponents (`1e3`, `1E-3`).
  const scientific = /^([0-9.]+)[eE]([+-]?\d+)$/.exec(text);
  if (scientific) {
    const amount = Number(scientific[1]);
    const exponent = Number(scientific[2]);
    return Number.isFinite(amount) && Number.isFinite(exponent) ? amount * 10 ** exponent : undefined;
  }
  const match = /^([0-9.]+)([a-zA-Zµ]*)$/.exec(text);
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return undefined;
  const units: Record<string, number> = {
    "": 1,
    k: 1e3,
    K: 1e3,
    M: 1e6,
    G: 1e9,
    T: 1e12,
    P: 1e15,
    E: 1e18,
    m: 1e-3,
    u: 1e-6,
    µ: 1e-6,
    n: 1e-9,
    Ki: 1024,
    Mi: 1024 ** 2,
    Gi: 1024 ** 3,
    Ti: 1024 ** 4,
    Pi: 1024 ** 5,
    Ei: 1024 ** 6,
  };
  const factor = units[match[2]];
  return factor === undefined ? undefined : amount * factor;
}

export function formatCpu(millicores?: number): string {
  if (millicores === undefined) return "–";
  if (millicores >= 1000) return `${(millicores / 1000).toFixed(millicores % 1000 === 0 ? 0 : 1)}`;
  return `${Math.round(millicores)}m`;
}

/** Radar's compact CPU format for table bars: always millicores. */
export function formatCpuMilli(millicores?: number): string {
  if (millicores === undefined || Number.isNaN(millicores)) return "–";
  return `${Math.round(millicores)}m`;
}

/**
 * Radar's compact memory format for table bars: `2.4Gi` above a GiB, `512Mi`
 * below it — short units, no `iB`, one decimal only when it helps.
 */
export function formatMemoryShort(bytes?: number): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) return "–";
  const gib = bytes / (1024 * 1024 * 1024);
  if (gib >= 1) return `${gib.toFixed(1)}Gi`;
  return `${Math.round(bytes / (1024 * 1024))}Mi`;
}

/** Kubernetes Quantity → number, for counts such as `allocatable.pods` (`110`, `1k`). */
export function parseQuantityCount(value?: string | number): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "number") return value;
  const match = /^([0-9.]+)([A-Za-z]+)?$/.exec(String(value).trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return undefined;
  const suffix = match[2];
  if (!suffix) return amount;
  const factor: Record<string, number> = {
    k: 1e3,
    K: 1e3,
    M: 1e6,
    G: 1e9,
    T: 1e12,
    Ki: 1024,
    Mi: 1024 ** 2,
    Gi: 1024 ** 3,
    Ti: 1024 ** 4,
  };
  return amount * (factor[suffix] ?? 1);
}

export function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "–";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${Math.round(seconds % 60)}s`.replace(" 0s", "");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

export function truncateMiddle(value: string, max = 48): string {
  if (value.length <= max) return value;
  const half = Math.floor((max - 1) / 2);
  return `${value.slice(0, half)}…${value.slice(-half)}`;
}

export function basename(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  return normalized.slice(normalized.lastIndexOf("/") + 1) || path;
}

export function titleCase(value: string): string {
  return value.replace(/[-_]/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

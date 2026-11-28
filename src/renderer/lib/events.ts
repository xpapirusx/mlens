import type { KubeObject } from "@shared/types";

/**
 * One Event can arrive in two shapes: the core `v1/Event` (lastTimestamp,
 * count, involvedObject) and `events.k8s.io/v1` (eventTime, series,
 * deprecatedCount, regarding). kubectl folds both into "last seen" and
 * "count"; the UI must do the same instead of reading only core fields.
 */
export interface EventFacts {
  type: string;
  reason: string;
  message: string;
  /** Latest of series.lastObservedTime, lastTimestamp, eventTime, … */
  timestamp?: string;
  firstTimestamp?: string;
  /** series.count ?? count ?? deprecatedCount ?? 1 */
  count: number;
  source?: { component?: string; host?: string };
  regarding: {
    kind?: string;
    name?: string;
    namespace?: string;
    uid?: string;
  };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** MicroTime has six fractional digits; normalise to milliseconds for Date.parse. */
function parseEventTime(value: string): number {
  return Date.parse(value.replace(/(\.\d{3})\d+/, "$1"));
}

/** Milliseconds for sorting; 0 when the event carries no usable time. */
export function eventTimestampValue(facts: EventFacts): number {
  if (!facts.timestamp) return 0;
  const parsed = parseEventTime(facts.timestamp);
  return Number.isFinite(parsed) ? parsed : 0;
}

function latest(values: Array<string | undefined>): string | undefined {
  let best: string | undefined;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (!value) continue;
    const parsed = parseEventTime(value);
    if (Number.isFinite(parsed) && parsed > bestValue) {
      best = value;
      bestValue = parsed;
    }
  }
  return best;
}

export function eventFacts(event: KubeObject): EventFacts {
  const raw = event as Record<string, any>;
  const series = raw.series as { count?: number; lastObservedTime?: string } | undefined;
  const regarding = (raw.regarding ?? raw.involvedObject ?? {}) as Record<string, unknown>;
  const legacySource = raw.source as { component?: string; host?: string } | undefined;
  const deprecatedSource = raw.deprecatedSource as { component?: string; host?: string } | undefined;
  const reportingController = text(raw.reportingController);
  const reportingInstance = text(raw.reportingInstance);
  const source = deprecatedSource ?? legacySource;
  const count = Number(series?.count ?? raw.count ?? raw.deprecatedCount ?? 1);

  return {
    type: text(raw.type) || "Normal",
    reason: text(raw.reason),
    message: text(raw.note) || text(raw.message),
    timestamp: latest([
      series?.lastObservedTime,
      text(raw.lastTimestamp) || undefined,
      text(raw.eventTime) || undefined,
      text(raw.deprecatedLastTimestamp) || undefined,
      text(raw.firstTimestamp) || undefined,
      text(raw.deprecatedFirstTimestamp) || undefined,
      event.metadata?.creationTimestamp,
    ]),
    firstTimestamp:
      text(raw.firstTimestamp) || text(raw.deprecatedFirstTimestamp) || text(raw.eventTime) || undefined,
    count: Number.isFinite(count) && count > 0 ? count : 1,
    source: source
      ? { component: text(source.component) || reportingController || undefined, host: text(source.host) || reportingInstance || undefined }
      : reportingController || reportingInstance
        ? { component: reportingController || undefined, host: reportingInstance || undefined }
        : undefined,
    regarding: {
      kind: text(regarding.kind) || undefined,
      name: text(regarding.name) || undefined,
      namespace: text(regarding.namespace) || event.metadata?.namespace || undefined,
      uid: text(regarding.uid) || undefined,
    },
  };
}

/**
 * Field selector for the Events tab. UID is the precise identity: a recreated
 * object with the same name must not inherit the previous life cycle's events.
 */
export function eventFieldSelector(kind: string, name: string, uid?: string): string {
  if (uid) return `involvedObject.uid=${uid}`;
  return `involvedObject.kind=${kind},involvedObject.name=${name}`;
}

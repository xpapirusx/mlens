/**
 * Per-cluster request governor.
 *
 * A desktop UI can fire a surprising number of requests at once: a table, its
 * details drawer, counts, metrics, warnings and several open clusters. The
 * governor keeps a small burst budget and a hard concurrency ceiling per API
 * server, and honours a 429 `Retry-After` by pausing the whole queue for that
 * server instead of hammering it. It is the single-process client equivalent
 * of the server-side application rate limits / Rack::Attack.
 */
export interface RequestGovernorSnapshot {
  server: string;
  inFlight: number;
  queued: number;
  started: number;
  completed: number;
  failed: number;
  throttled: number;
  lastMs: number;
  avgMs: number;
  maxMs: number;
  retryAfterMs: number;
}

const RATE_PER_SECOND = 60;
const BURST = 120;
const MAX_CONCURRENT = 16;

class RequestGovernor {
  private tokens = BURST;
  private lastRefill = Date.now();
  private active = 0;
  private queue: Array<() => void> = [];
  private blockedUntil = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = 0;
  private completed = 0;
  private failed = 0;
  private throttled = 0;
  private lastMs = 0;
  private totalMs = 0;
  private maxMs = 0;

  constructor(readonly server: string) {}

  private refill(): void {
    const now = Date.now();
    this.tokens = Math.min(
      BURST,
      this.tokens + ((now - this.lastRefill) / 1000) * RATE_PER_SECOND,
    );
    this.lastRefill = now;
  }

  private pump(): void {
    if (this.timer) return;
    this.refill();
    const now = Date.now();
    if (this.blockedUntil > now) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.pump();
      }, this.blockedUntil - now);
      return;
    }
    while (this.queue.length > 0 && this.active < MAX_CONCURRENT && this.tokens >= 1) {
      this.tokens -= 1;
      this.active += 1;
      this.queue.shift()?.();
    }
    // Waiters and no token yet: schedule the next refill instead of leaving the
    // queue parked forever.
    if (this.queue.length > 0 && this.active < MAX_CONCURRENT && this.tokens < 1) {
      const wait = Math.max(10, Math.ceil(((1 - this.tokens) / RATE_PER_SECOND) * 1000));
      this.timer = setTimeout(() => {
        this.timer = null;
        this.pump();
      }, wait);
    }
  }

  private acquire(): Promise<void> {
    this.refill();
    if (
      this.queue.length > 0 ||
      this.blockedUntil > Date.now() ||
      this.active >= MAX_CONCURRENT ||
      this.tokens < 1
    ) {
      return new Promise((resolve) => {
        this.queue.push(resolve);
        this.pump();
      });
    }
    this.tokens -= 1;
    this.active += 1;
    return Promise.resolve();
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    this.started += 1;
    const start = Date.now();
    try {
      const result = await task();
      this.completed += 1;
      return result;
    } catch (error) {
      this.failed += 1;
      throw error;
    } finally {
      const duration = Date.now() - start;
      this.lastMs = duration;
      this.totalMs += duration;
      this.maxMs = Math.max(this.maxMs, duration);
      this.active = Math.max(0, this.active - 1);
      this.pump();
    }
  }

  penalize(ms: number): void {
    const delay = Math.max(500, Math.min(300_000, Math.round(ms)));
    this.throttled += 1;
    this.blockedUntil = Math.max(this.blockedUntil, Date.now() + delay);
    this.pump();
  }

  snapshot(): RequestGovernorSnapshot {
    const done = this.completed + this.failed;
    return {
      server: this.server,
      inFlight: this.active,
      queued: this.queue.length,
      started: this.started,
      completed: this.completed,
      failed: this.failed,
      throttled: this.throttled,
      lastMs: this.lastMs,
      avgMs: done > 0 ? Math.round(this.totalMs / done) : 0,
      maxMs: this.maxMs,
      retryAfterMs: Math.max(0, this.blockedUntil - Date.now()),
    };
  }
}

const governors = new Map<string, RequestGovernor>();

export function requestGovernorForServer(server: string): RequestGovernor {
  let governor = governors.get(server);
  if (!governor) {
    governor = new RequestGovernor(server);
    governors.set(server, governor);
  }
  return governor;
}

export function requestGovernorStats(): RequestGovernorSnapshot[] {
  return [...governors.values()].map((governor) => governor.snapshot());
}

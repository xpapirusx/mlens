/**
 * Lightweight renderer performance recorder.
 *
 * Every hot path wraps its work with `startPerf` / `endPerf`; the sample lands
 * both in the Performance timeline (User Timing `measure`) and in a bounded
 * ring buffer that the performance dialog reads. Sampled always but capped, so
 * enabling the panel never changes the workload.
 */
export interface PerfSample {
  name: string;
  ms: number;
  detail?: string;
  at: number;
}

const MAX_SAMPLES = 400;
const samples: PerfSample[] = [];

export function startPerf(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function endPerf(name: string, startedAt: number, detail?: string): number {
  const endedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  const ms = Math.max(0, endedAt - startedAt);
  samples.push({ name, ms: Math.round(ms * 10) / 10, detail, at: Date.now() });
  if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES);
  try {
    performance.measure(name, {
      start: startedAt,
      end: endedAt,
      ...(detail ? { detail: { detail } } : {}),
    });
  } catch {
    // performance.measure options are not available in every test environment.
  }
  return ms;
}

export function perfSamples(): PerfSample[] {
  return [...samples].reverse();
}

export function clearPerfSamples(): void {
  samples.length = 0;
  try {
    performance.clearMeasures();
  } catch {
    // ignore
  }
}

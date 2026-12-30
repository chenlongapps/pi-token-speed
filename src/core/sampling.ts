/**
 * Live throughput estimation.
 *
 * Deltas are cumulative token estimates. A short window reacts quickly to a
 * steady stream, while a long window covers sparse or bursty delivery from
 * slower models. Both require enough samples, enough time and enough output to
 * avoid publishing a rate for a single buffered chunk.
 */

export interface LiveSample {
  at: number;
  tokens: number;
}

export interface Reading {
  tps: number;
  /** True when the reading comes from the sparse/long window. */
  slow: boolean;
}

export const FAST_WINDOW_MS = 2_000;
export const SLOW_WINDOW_MS = 30_000;
/** A gap this long resets the live window: the old rate no longer describes now. */
export const RESET_MS = 6_000;
/** Deltas closer than this are merged, bounding sample count on fast streams. */
export const SAMPLE_BUCKET_MS = 50;
export const EWMA_ALPHA = 0.35;
export const EWMA_SPAN_MS = 500;

const FAST_MIN_SPAN_MS = 500;
const SLOW_MIN_SPAN_MS = 3_000;
const FAST_MIN_TOKENS = 8;
const SLOW_MIN_TOKENS = 3;
const MIN_SAMPLES = 3;
const MAX_BURST_SHARE = 0.75;
const SPARSE_INTERVAL_MS = 500;

export function isPositive(value: number | undefined | null): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Appends a delta, merging bursts that arrive within one sampling bucket. */
export function appendSample(samples: LiveSample[], at: number, tokens: number): void {
  if (!Number.isFinite(at) || !isPositive(tokens)) return;
  const previous = samples[samples.length - 1];
  // Buckets have fixed boundaries. Moving the boundary forward with every
  // delta would keep a continuous sub-50 ms stream inside a single sample and
  // leave the fast window permanently empty.
  if (
    previous !== undefined &&
    at >= previous.at &&
    Math.floor(at / SAMPLE_BUCKET_MS) === Math.floor(previous.at / SAMPLE_BUCKET_MS)
  ) {
    previous.at = at;
    previous.tokens += tokens;
    return;
  }
  samples.push({ at, tokens: (previous?.tokens ?? 0) + tokens });
}

/** Drops samples outside the long window. Cumulative totals stay comparable. */
export function pruneSamples(samples: LiveSample[], now: number): void {
  if (samples.length === 0) return;
  const cutoff = now - SLOW_WINDOW_MS;
  let first = 0;
  while (first < samples.length && samples[first]!.at < cutoff) first++;
  if (first > 0) samples.splice(0, first);
}

export function readingNow(samples: readonly LiveSample[], now: number): Reading | undefined {
  return (
    windowReading(samples, now, FAST_WINDOW_MS, FAST_MIN_SPAN_MS, FAST_MIN_TOKENS, false) ??
    windowReading(samples, now, SLOW_WINDOW_MS, SLOW_MIN_SPAN_MS, SLOW_MIN_TOKENS, true)
  );
}

function windowReading(
  samples: readonly LiveSample[],
  now: number,
  windowMs: number,
  minSpanMs: number,
  minTokens: number,
  slow: boolean,
): Reading | undefined {
  const end = samples.length;
  if (end < MIN_SAMPLES) return undefined;
  let start = end - 1;
  while (start > 0 && samples[start - 1]!.at >= now - windowMs) start--;
  if (end - start < MIN_SAMPLES) return undefined;

  const first = samples[start]!;
  const last = samples[end - 1]!;
  const span = last.at - first.at;
  if (span < minSpanMs) return undefined;

  const tokens = last.tokens - first.tokens;
  if (tokens < minTokens) return undefined;

  // A sparse window only describes slow models; dense streams use the fast one.
  if (slow && medianInterval(samples, start, end) < SPARSE_INTERVAL_MS) return undefined;

  // One large buffered chunk would report a rate the model never sustained.
  const largest = largestIncrement(samples, start, end);
  if (largest / tokens > MAX_BURST_SHARE && span < SLOW_MIN_SPAN_MS) return undefined;

  return { tps: (tokens / span) * 1_000, slow };
}

function medianInterval(samples: readonly LiveSample[], start: number, end: number): number {
  const gaps: number[] = [];
  for (let index = start + 1; index < end; index++) {
    gaps.push(samples[index]!.at - samples[index - 1]!.at);
  }
  gaps.sort((left, right) => left - right);
  return gaps[Math.floor((gaps.length - 1) / 2)] ?? 0;
}

function largestIncrement(samples: readonly LiveSample[], start: number, end: number): number {
  let largest = 0;
  for (let index = start + 1; index < end; index++) {
    const increment = samples[index]!.tokens - samples[index - 1]!.tokens;
    if (increment > largest) largest = increment;
  }
  return largest;
}

/** Time-based EWMA: elapsed time, not delta count, determines the weight. */
export function smooth(previous: number | undefined, raw: number, elapsedMs?: number): number {
  if (!isPositive(previous)) return raw;
  const elapsed = isPositive(elapsedMs) ? elapsedMs : EWMA_SPAN_MS;
  const alpha = 1 - (1 - EWMA_ALPHA) ** (elapsed / EWMA_SPAN_MS);
  return previous + (raw - previous) * alpha;
}

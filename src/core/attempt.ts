import {
  appendSample,
  isPositive,
  pruneSamples,
  readingNow,
  RESET_MS,
  smooth,
  type LiveSample,
  type Reading,
} from "./sampling.ts";

/** Average estimate used only when a provider does not report output tokens. */
export const BYTES_PER_TOKEN = 4;

export type OutputKind = "text" | "thinking" | "tool";

export interface Observation {
  startedAt: number;
  firstTokenAt?: number;
  /** When the current measurement window began (reset by long pauses). */
  measureStartedAt?: number;
  lastDeltaAt?: number;
  reading?: Reading;
}

/**
 * One provider request attempt.
 *
 * Observable bytes are tracked per content block so completion events can fill
 * output that never arrived as a delta without counting anything twice.
 */
export class Attempt {
  readonly startedAt: number;
  firstTokenAt: number | undefined;
  measureStartedAt: number | undefined;
  lastDeltaAt: number | undefined;
  lastOutputAt: number | undefined;
  bytes = 0;
  thinkingBytes = 0;

  private readonly samples: LiveSample[] = [];
  private readonly blockBytes = new Map<number, number>();
  private smoothed: number | undefined;
  private smoothedAt: number | undefined;
  private cached: Reading | undefined;
  private dirty = false;

  constructor(startedAt: number) {
    this.startedAt = startedAt;
  }

  /** Whole-response fallback, rounded once instead of per chunk. */
  get tokenEstimate(): number {
    return Math.ceil(this.bytes / BYTES_PER_TOKEN);
  }

  hasOutput(): boolean {
    return this.firstTokenAt !== undefined;
  }

  /** Text, thinking or tool-argument output that arrived as a delta. */
  delta(now: number, bytes: number, contentIndex: number, kind: OutputKind = "text"): void {
    if (!Number.isFinite(now) || !isPositive(bytes)) return;
    // A long pause breaks the measurement. Start over so the previous rate is
    // not resumed until fresh output proves a new one. Gaps that a slow model
    // produces normally stay inside the window.
    if (this.lastDeltaAt !== undefined && now - this.lastDeltaAt >= RESET_MS) {
      this.samples.length = 0;
      this.smoothed = undefined;
      this.smoothedAt = undefined;
      this.cached = undefined;
      this.measureStartedAt = now;
    }
    this.observe(now, bytes, contentIndex, kind);
    appendSample(this.samples, now, bytes / BYTES_PER_TOKEN);
    this.lastDeltaAt = now;
    this.dirty = true;
  }

  /**
   * Records output that only became visible at block start/end. It still
   * contributes to TTFT and the byte fallback, but never creates a live sample.
   */
  completeBlock(
    now: number,
    contentIndex: number,
    expectedBytes: number,
    kind: OutputKind = "text",
  ): void {
    if (!Number.isFinite(now) || !Number.isFinite(expectedBytes)) return;
    const missing = expectedBytes - (this.blockBytes.get(contentIndex) ?? 0);
    if (!isPositive(missing)) return;
    this.observe(now, missing, contentIndex, kind);
  }

  observation(now: number): Observation {
    const reading = this.read(now);
    return {
      startedAt: this.startedAt,
      ...(this.firstTokenAt === undefined ? {} : { firstTokenAt: this.firstTokenAt }),
      ...(this.measureStartedAt === undefined ? {} : { measureStartedAt: this.measureStartedAt }),
      ...(this.lastDeltaAt === undefined ? {} : { lastDeltaAt: this.lastDeltaAt }),
      ...(reading === undefined ? {} : { reading }),
    };
  }

  private observe(now: number, bytes: number, contentIndex: number, kind: OutputKind): void {
    if (this.firstTokenAt === undefined) {
      this.firstTokenAt = now;
      this.measureStartedAt = now;
    }
    this.bytes += bytes;
    this.lastOutputAt = now;
    this.blockBytes.set(contentIndex, (this.blockBytes.get(contentIndex) ?? 0) + bytes);
    if (kind === "thinking") this.thinkingBytes += bytes;
  }

  private read(now: number): Reading | undefined {
    // Timer ticks without new output must not decay or re-smooth the rate.
    if (!this.dirty) return this.cached;
    this.dirty = false;
    pruneSamples(this.samples, now);
    const raw = readingNow(this.samples, now);
    if (raw === undefined) return this.cached;
    const elapsed = this.smoothedAt === undefined ? undefined : now - this.smoothedAt;
    this.smoothed = smooth(this.smoothed, raw.tps, elapsed);
    this.smoothedAt = now;
    this.cached = { tps: this.smoothed, slow: raw.slow };
    return this.cached;
  }
}

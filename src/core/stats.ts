export type SpanKind = "generation" | "request";

export interface Completion {
  at: number;
  /** Speed over the observable generation phase, or over the request when hidden. */
  tps: number;
  /** Full request throughput, including the wait before the first output. */
  requestTps: number;
  /** True when tokens came from the byte fallback instead of provider usage. */
  estimated: boolean;
  spanKind: SpanKind;
  outputTokens: number;
  /** Full request duration. */
  durationMs: number;
  /** Span used for `tps`. */
  spanMs: number;
  ttftMs?: number;
}

export interface Stats {
  responses: number;
  outputTokens: number;
  requestMs: number;
  generationTokens: number;
  generationMs: number;
  ttftSumMs: number;
  ttftSamples: number;
  estimated: boolean;
}

export interface SessionView {
  responses: number;
  outputTokens: number;
  /** Average over responses whose generation phase was observable. */
  generationTps?: number;
  /** Average over every counted response's full request duration. */
  requestTps: number;
  ttftMs?: number;
  estimated: boolean;
}

export function emptyStats(): Stats {
  return {
    responses: 0,
    outputTokens: 0,
    requestMs: 0,
    generationTokens: 0,
    generationMs: 0,
    ttftSumMs: 0,
    ttftSamples: 0,
    estimated: false,
  };
}

export function recordCompletion(stats: Stats, completion: Completion): void {
  if (completion.tps <= 0 || completion.outputTokens <= 0 || completion.durationMs <= 0) return;
  stats.responses += 1;
  stats.outputTokens += completion.outputTokens;
  stats.requestMs += completion.durationMs;
  if (completion.spanKind === "generation" && completion.spanMs > 0) {
    stats.generationTokens += completion.outputTokens;
    stats.generationMs += completion.spanMs;
  }
  // A request-span speed is a bounded approximation of generation speed, so
  // the session average keeps the marker once one is included.
  stats.estimated ||= completion.estimated || completion.spanKind === "request";
  if (completion.ttftMs !== undefined) {
    stats.ttftSumMs += completion.ttftMs;
    stats.ttftSamples += 1;
  }
}

export function sessionView(stats: Stats): SessionView | undefined {
  if (stats.responses === 0 || stats.requestMs <= 0) return undefined;
  const generationTps =
    stats.generationMs > 0 ? (stats.generationTokens * 1_000) / stats.generationMs : undefined;
  return {
    responses: stats.responses,
    outputTokens: stats.outputTokens,
    ...(generationTps === undefined ? {} : { generationTps }),
    requestTps: (stats.outputTokens * 1_000) / stats.requestMs,
    ...(stats.ttftSamples > 0 ? { ttftMs: stats.ttftSumMs / stats.ttftSamples } : {}),
    estimated: stats.estimated,
  };
}

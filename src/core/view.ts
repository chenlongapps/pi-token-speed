import { sessionView, type Completion, type SessionView, type Stats } from "./stats.ts";

/** No delta for this long while a response is open is shown as idle, not live. */
export const STALL_MS = 1_500;

export interface LiveView {
  startedAt: number;
  firstTokenAt?: number;
  measureStartedAt?: number;
  lastDeltaAt?: number;
  reading?: { tps: number; slow: boolean };
}

export type Phase = "idle" | "waiting" | "measuring" | "streaming" | "stalled" | "done";

export interface Snapshot {
  phase: Phase;
  /** Elapsed wait before the first output, or before a rate is measurable. */
  waitingMs?: number;
  live?: {
    tps: number;
    slow: boolean;
    idleMs: number;
    startedAt: number;
    elapsedMs: number;
  };
  last?: Completion;
  session?: SessionView;
}

export function buildSnapshot(input: {
  now: number;
  live?: LiveView;
  last?: Completion;
  stats: Stats;
}): Snapshot {
  const session = sessionView(input.stats);
  const withSession = session === undefined ? {} : { session };
  const live = input.live;

  if (live === undefined) {
    return input.last === undefined
      ? { phase: "idle", ...withSession }
      : { phase: "done", last: input.last, ...withSession };
  }

  if (live.firstTokenAt === undefined) {
    return {
      phase: "waiting",
      waitingMs: Math.max(input.now - live.startedAt, 0),
      ...withSession,
    };
  }

  if (live.reading === undefined) {
    const since = live.measureStartedAt ?? live.firstTokenAt;
    return {
      phase: "measuring",
      waitingMs: Math.max(input.now - since, 0),
      ...withSession,
    };
  }

  const idleMs = live.lastDeltaAt === undefined ? 0 : Math.max(input.now - live.lastDeltaAt, 0);
  const current = {
    ...live.reading,
    idleMs,
    startedAt: live.startedAt,
    elapsedMs: Math.max(input.now - live.startedAt, 0),
  };
  return {
    phase: idleMs >= STALL_MS ? "stalled" : "streaming",
    live: current,
    ...withSession,
  };
}

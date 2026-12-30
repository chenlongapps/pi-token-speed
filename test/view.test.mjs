import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyStats, recordCompletion } from "../src/core/stats.ts";
import { buildSnapshot } from "../src/core/view.ts";

const completion = (tps, extra = {}) => ({
  at: 10_000,
  tps,
  requestTps: tps / 2,
  estimated: false,
  spanKind: "generation",
  outputTokens: tps * 10,
  durationMs: 10_000,
  spanMs: 5_000,
  ttftMs: 1_000,
  ...extra,
});

test("an untouched session has no snapshot data", () => {
  assert.deepEqual(buildSnapshot({ now: 0, stats: emptyStats() }), { phase: "idle" });
});

test("waiting starts from request start and measuring from first output", () => {
  const live = { startedAt: 1_000 };
  assert.deepEqual(buildSnapshot({ now: 2_500, live, stats: emptyStats() }), {
    phase: "waiting",
    waitingMs: 1_500,
  });
  assert.deepEqual(
    buildSnapshot({ now: 2_500, live: { ...live, firstTokenAt: 2_000 }, stats: emptyStats() }),
    { phase: "measuring", waitingMs: 500 },
  );
});

test("streaming turns into stalled after a long gap without deltas", () => {
  const reading = { tps: 20, slow: false };
  const live = {
    startedAt: 0,
    firstTokenAt: 1_000,
    lastDeltaAt: 3_000,
    reading,
  };
  const streaming = buildSnapshot({ now: 4_000, live, stats: emptyStats() });
  assert.equal(streaming.phase, "streaming");
  assert.deepEqual(streaming.live, { ...reading, idleMs: 1_000, startedAt: 0, elapsedMs: 4_000 });

  assert.equal(buildSnapshot({ now: 5_000, live, stats: emptyStats() }).phase, "stalled");
});

test("completed responses expose generation-phase session averages", () => {
  const stats = emptyStats();
  recordCompletion(stats, completion(10));
  recordCompletion(stats, completion(30));

  assert.deepEqual(buildSnapshot({ now: 20_000, last: completion(30), stats }), {
    phase: "done",
    last: completion(30),
    session: {
      responses: 2,
      outputTokens: 400,
      generationTps: 40,
      requestTps: 20,
      ttftMs: 1_000,
      estimated: false,
    },
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { statusGroups } from "../src/ui/status.ts";

const session = {
  responses: 3,
  outputTokens: 300,
  generationTps: 38.9,
  requestTps: 30.2,
  ttftMs: 1_200,
  estimated: false,
};

const tail = [
  [
    { tone: "dim", text: "AVG" },
    { tone: "muted", text: "38.9 t/s" },
  ],
  [
    { tone: "dim", text: "TTFT" },
    { tone: "muted", text: "1.2s" },
  ],
];

const reading = { tps: 42.8, slow: false, startedAt: 0, elapsedMs: 9_000 };

test("rates use the muted tone without bold; only the glyph is accented", () => {
  const groups = statusGroups({
    phase: "stalled",
    live: { ...reading, idleMs: 2_400 },
    session,
  });
  assert.deepEqual(groups, [
    [
      { tone: "warning", text: "◌" },
      { tone: "muted", text: "~42.8 t/s" },
    ],
    [
      { tone: "muted", text: "2.0s" },
      { tone: "dim", text: "idle" },
    ],
    ...tail,
  ]);
});

test("completed metrics separate dim labels from muted values", () => {
  const groups = statusGroups({
    phase: "done",
    last: {
      at: 1,
      tps: 41.6,
      requestTps: 30.2,
      estimated: false,
      spanKind: "generation",
      outputTokens: 100,
      durationMs: 30_000,
      spanMs: 24_000,
      ttftMs: 820,
    },
    session: { ...session, responses: 1, outputTokens: 100, generationTps: 41.6, ttftMs: 820 },
  });
  assert.deepEqual(groups, [
    [
      { tone: "success", text: "✓" },
      { tone: "muted", text: "41.6 t/s" },
    ],
    [
      { tone: "dim", text: "AVG" },
      { tone: "muted", text: "41.6 t/s" },
    ],
    [
      { tone: "dim", text: "TTFT" },
      { tone: "muted", text: "820ms" },
    ],
  ]);
});

test("waiting and measuring keep the session tail in place", () => {
  assert.deepEqual(statusGroups({ phase: "waiting", waitingMs: 1_200, session }), [
    [
      { tone: "accent", text: "◌" },
      { tone: "dim", text: "waiting" },
      { tone: "muted", text: "1.0s" },
    ],
    ...tail,
  ]);
  assert.deepEqual(statusGroups({ phase: "measuring", waitingMs: 600, session }), [
    [
      { tone: "accent", text: "◌" },
      { tone: "dim", text: "measuring" },
      { tone: "muted", text: "500ms" },
    ],
    ...tail,
  ]);
});

test("phase changes never reshuffle the session tail", () => {
  const phases = ["waiting", "measuring", "streaming", "stalled", "done"];
  const snapshots = {
    waiting: { phase: "waiting", waitingMs: 1_200 },
    measuring: { phase: "measuring", waitingMs: 600 },
    streaming: { phase: "streaming", live: { ...reading, idleMs: 100 } },
    stalled: { phase: "stalled", live: { ...reading, idleMs: 2_400 } },
    done: {
      phase: "done",
      last: {
        at: 1,
        tps: 41.6,
        requestTps: 30.2,
        estimated: false,
        spanKind: "generation",
        outputTokens: 100,
        durationMs: 30_000,
        spanMs: 24_000,
        ttftMs: 1_200,
      },
    },
  };
  for (const phase of phases) {
    const groups = statusGroups({ ...snapshots[phase], session });
    assert.deepEqual(groups.slice(-2), tail, `${phase} must keep the session tail`);
  }
  // The rate keeps the leading slot; only the idle group is appended.
  const streaming = statusGroups({ phase: "streaming", live: { ...reading, idleMs: 100 }, session });
  const stalled = statusGroups({ phase: "stalled", live: { ...reading, idleMs: 2_400 }, session });
  assert.deepEqual(stalled[0].slice(1), streaming[0].slice(1), "the rate must not move");
  assert.equal(stalled.length, streaming.length + 1, "only the idle group is added");
});

test("without session data only the live phase is reported", () => {
  assert.deepEqual(statusGroups({ phase: "streaming", live: { ...reading, idleMs: 100 } }), [
    [
      { tone: "accent", text: "●" },
      { tone: "muted", text: "~42.8 t/s" },
    ],
  ]);
  assert.deepEqual(statusGroups({ phase: "waiting", waitingMs: 1_200 }), [
    [
      { tone: "accent", text: "◌" },
      { tone: "dim", text: "waiting" },
      { tone: "muted", text: "1.0s" },
    ],
  ]);
});

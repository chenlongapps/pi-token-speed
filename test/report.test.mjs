import assert from "node:assert/strict";
import { test } from "node:test";
import { renderReport } from "../src/ui/report.ts";

const theme = { fg: (_color, text) => text };

const done = {
  phase: "done",
  last: {
    at: 30_000,
    tps: 41.6,
    requestTps: 30.2,
    estimated: false,
    spanKind: "generation",
    outputTokens: 1_248,
    durationMs: 30_000,
    spanMs: 24_000,
    ttftMs: 820,
  },
  session: {
    responses: 24,
    outputTokens: 18_426,
    generationTps: 38.9,
    requestTps: 30.2,
    ttftMs: 1_200,
    estimated: false,
  },
};

test("renders every metric inside a fixed-width box", () => {
  const lines = renderReport(done, theme, 60);
  assert.equal(lines.length, 18);
  for (const line of lines) assert.equal(line.length, 56);
  const text = lines.join("\n");
  assert.match(text, /Token Speed/);
  assert.match(text, /Last response/);
  assert.match(text, /Generation speed\s+41\.6 t\/s/);
  assert.match(text, /Request throughput\s+30\.2 t\/s/);
  assert.match(text, /First token\s+820ms/);
  assert.match(text, /Output\s+1,248 tokens/);
  assert.match(text, /Duration\s+30\.0s/);
  assert.match(text, /Avg generation speed\s+38\.9 t\/s/);
  assert.match(text, /Avg request throughput\s+30\.2 t\/s/);
  assert.match(text, /Average TTFT\s+1\.2s/);
  assert.match(text, /Responses\s+24/);
  assert.match(text, /esc close/);
});

test("keeps the box usable in narrow terminals", () => {
  const lines = renderReport(done, theme, 10);
  for (const line of lines) assert.equal(line.length, 28);
});

test("reports missing data without inventing numbers", () => {
  const text = renderReport({ phase: "idle" }, theme, 60).join("\n");
  assert.match(text, /No completed response yet/);
  assert.match(text, /No completed responses yet/);
  assert.doesNotMatch(text, /Current request/);
});

test("shows an in-flight request while waiting for output", () => {
  const text = renderReport({ phase: "waiting", waitingMs: 1_500 }, theme, 60).join("\n");
  assert.match(text, /Current request/);
  assert.match(text, /Waiting for output\s+1\.5s/);
});

test("shows the live rate and idle time for a stalled stream", () => {
  const text = renderReport(
    {
      phase: "stalled",
      live: { tps: 42.8, slow: false, idleMs: 2_400, startedAt: 0, elapsedMs: 9_000 },
    },
    theme,
    60,
  ).join("\n");
  assert.match(text, /Live throughput\s+~42\.8 t\/s/);
  assert.match(text, /Idle\s+2\.4s/);
});

test("marks estimated values with a tilde", () => {
  const estimated = {
    phase: "done",
    last: {
      at: 2_000,
      tps: 2,
      requestTps: 2,
      estimated: true,
      spanKind: "generation",
      outputTokens: 4,
      durationMs: 2_000,
      spanMs: 2_000,
      ttftMs: 0,
    },
    session: {
      responses: 1,
      outputTokens: 4,
      generationTps: 2,
      requestTps: 2,
      ttftMs: 0,
      estimated: true,
    },
  };
  const text = renderReport(estimated, theme, 60).join("\n");
  assert.match(text, /Generation speed\s+~2\.00 t\/s/);
  assert.match(text, /Avg generation speed\s+~2\.00 t\/s/);
});

test("shows request throughput when generation speed was not observable", () => {
  const text = renderReport(
    {
      phase: "done",
      last: {
        at: 12_000,
        tps: 100,
        requestTps: 100,
        estimated: true,
        spanKind: "request",
        outputTokens: 1_200,
        durationMs: 12_000,
        spanMs: 12_000,
        ttftMs: 10_000,
      },
      session: {
        responses: 1,
        outputTokens: 1_200,
        requestTps: 100,
        ttftMs: 10_000,
        estimated: true,
      },
    },
    theme,
    60,
  ).join("\n");
  assert.match(text, /Generation speed\s+-/);
  assert.match(text, /Request throughput\s+~100 t\/s/);
  assert.match(text, /Avg generation speed\s+-/);
  assert.match(text, /Avg request throughput\s+~100 t\/s/);
});

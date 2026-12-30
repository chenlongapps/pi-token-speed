import assert from "node:assert/strict";
import { test } from "node:test";
import { appendSample, pruneSamples, readingNow, smooth } from "../src/core/sampling.ts";

test("deltas inside one sampling bucket are merged", () => {
  const samples = [];
  appendSample(samples, 0, 10);
  appendSample(samples, 10, 10);
  appendSample(samples, 20, 10);
  assert.deepEqual(samples, [{ at: 20, tokens: 30 }]);
  appendSample(samples, 80, 10);
  assert.equal(samples.length, 2);
});

test("continuous sub-bucket deltas still advance the sample window", () => {
  const samples = [];
  for (let at = 0; at <= 200; at += 20) appendSample(samples, at, 1);
  assert.deepEqual(
    samples.map((sample) => sample.at),
    [40, 80, 140, 180, 200],
  );
});

test("a reading needs three samples, enough time and enough output", () => {
  assert.equal(readingNow([], 0), undefined);
  assert.equal(readingNow([{ at: 0, tokens: 10 }], 0), undefined);
  assert.equal(readingNow([{ at: 0, tokens: 10 }, { at: 500, tokens: 30 }], 500), undefined);
  assert.equal(
    readingNow([{ at: 0, tokens: 0 }, { at: 250, tokens: 4 }, { at: 500, tokens: 8 }], 500)?.tps,
    16,
    "short replies can produce a reading once 8 tokens are observed",
  );
  assert.equal(
    readingNow([{ at: 0, tokens: 0 }, { at: 250, tokens: 2 }, { at: 500, tokens: 4 }], 500),
    undefined,
    "less than 8 tokens is too little evidence",
  );
  assert.equal(
    readingNow([{ at: 0, tokens: 0 }, { at: 250, tokens: 20 }, { at: 400, tokens: 40 }], 400),
    undefined,
    "span shorter than 500 ms is too short",
  );
});

test("a dominant buffered chunk is rejected instead of becoming a spike", () => {
  const burst = [
    { at: 0, tokens: 0 },
    { at: 600, tokens: 1 },
    { at: 700, tokens: 1_001 },
  ];
  assert.equal(readingNow(burst, 700), undefined);
});

test("sparse delivery uses the long window", () => {
  const samples = [
    { at: 0, tokens: 0 },
    { at: 1_500, tokens: 10 },
    { at: 3_000, tokens: 20 },
    { at: 4_500, tokens: 30 },
  ];
  assert.deepEqual(readingNow(samples, 4_500), { tps: 20 / 3, slow: true });
});

test("dense streams never fall back to the slow window", () => {
  const samples = [
    { at: 0, tokens: 0 },
    { at: 1_000, tokens: 100 },
    { at: 2_000, tokens: 200 },
    { at: 3_000, tokens: 300 },
  ];
  const reading = readingNow(samples, 3_000);
  assert.ok(reading);
  assert.equal(reading.slow, false);
});

test("old samples are pruned without changing cumulative differences", () => {
  const samples = [
    { at: 0, tokens: 10 },
    { at: 1_000, tokens: 20 },
    { at: 40_000, tokens: 30 },
  ];
  pruneSamples(samples, 40_000);
  assert.deepEqual(samples, [{ at: 40_000, tokens: 30 }]);
});

test("smoothing is time-weighted rather than delta-count weighted", () => {
  assert.equal(smooth(undefined, 20), 20);
  assert.equal(smooth(10, 20, 500), 13.5);
  assert.equal(smooth(10, 20), 13.5);
  assert.equal(smooth(10, 20, 1_000), 10 + 10 * (1 - 0.65 ** 2));
  assert.equal(smooth(10, 20, 0), 13.5);
});

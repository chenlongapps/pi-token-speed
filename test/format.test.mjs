import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCount, formatDuration, formatRate } from "../src/core/format.ts";

test("formats rates with enough precision for slow models", () => {
  assert.equal(formatRate(undefined), "-");
  assert.equal(formatRate(0), "-");
  assert.equal(formatRate(Number.NaN), "-");
  assert.equal(formatRate(0.5), "0.50");
  assert.equal(formatRate(4), "4.00");
  assert.equal(formatRate(9.99), "9.99");
  assert.equal(formatRate(10), "10.0");
  assert.equal(formatRate(99.94), "99.9");
  assert.equal(formatRate(100), "100");
  assert.equal(formatRate(142.6), "143");
});

test("formats durations from milliseconds to minutes", () => {
  assert.equal(formatDuration(undefined), "-");
  assert.equal(formatDuration(0), "0ms");
  assert.equal(formatDuration(999), "999ms");
  assert.equal(formatDuration(1_000), "1.0s");
  assert.equal(formatDuration(1_500), "1.5s");
  assert.equal(formatDuration(59_900), "59.9s");
  assert.equal(formatDuration(60_000), "1m 0s");
  assert.equal(formatDuration(125_400), "2m 5s");
});

test("groups token counts", () => {
  assert.equal(formatCount(undefined), "-");
  assert.equal(formatCount(0), "0");
  assert.equal(formatCount(999), "999");
  assert.equal(formatCount(1_000), "1,000");
  assert.equal(formatCount(1_234_567), "1,234,567");
});

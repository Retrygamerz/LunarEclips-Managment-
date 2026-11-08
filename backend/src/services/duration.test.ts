import assert from "node:assert/strict";
import test from "node:test";
import { parseDuration } from "./duration.js";

test("parses supported duration units and combinations", () => {
  assert.equal(parseDuration("1h"), 3_600);
  assert.equal(parseDuration("1d"), 86_400);
  assert.equal(parseDuration("2w3d"), 1_468_800);
  assert.equal(parseDuration("1h 30m"), 5_400);
  assert.equal(parseDuration(" 30m "), 1_800);
  assert.equal(parseDuration("28d"), 2_419_200);
});

test("rejects empty, malformed, zero, and over-limit durations", () => {
  for (const value of ["", "0s", "29d", "1x", "1h nope", "2"]) {
    assert.throws(() => parseDuration(value), { message: /duration/i });
  }
});

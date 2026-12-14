import assert from "node:assert/strict";
import test from "node:test";
import { parseDateTimeInTimezone, parseScheduledDate } from "./dateTime.js";

test("interprets local campaign times in the configured timezone", () => {
  assert.equal(parseDateTimeInTimezone("2026-12-20 18:30", "Asia/Kolkata").toISOString(), "2026-12-20T13:00:00.000Z");
  assert.equal(parseDateTimeInTimezone("2026-12-20T18:30:45", "UTC").toISOString(), "2026-12-20T18:30:45.000Z");
});

test("rejects malformed or past local campaign times", () => {
  assert.throws(() => parseDateTimeInTimezone("20/12/2026 18:30", "Asia/Kolkata"), /Use local time/);
  assert.throws(() => parseScheduledDate("2025-01-01 10:00", "Asia/Kolkata", Date.parse("2026-01-01T00:00:00Z")), /one minute in the future/);
});

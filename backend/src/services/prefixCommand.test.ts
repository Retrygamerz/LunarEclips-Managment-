import assert from "node:assert/strict";
import test from "node:test";
import { parseMemberId, parsePrefixCommand } from "./prefixCommand.js";

test("parses case-insensitive prefix commands and arguments", () => {
  assert.deepEqual(parsePrefixCommand("!BaN <@12345678901234567> reason"), {
    name: "ban",
    args: ["<@12345678901234567>", "reason"]
  });
  assert.equal(parsePrefixCommand("ban member"), null);
  assert.equal(parsePrefixCommand("!"), null);
});

test("accepts Discord member mentions and raw IDs", () => {
  assert.equal(parseMemberId("<@12345678901234567>"), "12345678901234567");
  assert.equal(parseMemberId("<@!12345678901234567>"), "12345678901234567");
  assert.equal(parseMemberId("12345678901234567"), "12345678901234567");
  assert.equal(parseMemberId("@everyone"), null);
});

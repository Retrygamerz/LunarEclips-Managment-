import assert from "node:assert/strict";
import test from "node:test";
import { interpolateWelcomeText } from "../services/welcomeFormatting.js";

test("replaces all welcome placeholders", () => {
  assert.equal(
    interpolateWelcomeText("{user} joined {server}! Welcome {user}; member #{memberCount}.", "<@123>", "StaleMC", 42),
    "<@123> joined StaleMC! Welcome <@123>; member #42."
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import { PermissionFlagsBits } from "discord.js";

process.env.MONGODB_URI ??= "mongodb://localhost:27017/lunareclips-test";
process.env.SESSION_SECRET ??= "test-session-secret-for-tests";
const { isNewAdministratorGrant } = await import("./security.js");

test("detects newly granted Administrator permission", () => {
  assert.equal(isNewAdministratorGrant(String(PermissionFlagsBits.Administrator), "0"), true);
  assert.equal(isNewAdministratorGrant("8", "8"), false);
  assert.equal(isNewAdministratorGrant("32", "0"), false);
  assert.equal(isNewAdministratorGrant("8", undefined), false);
  assert.equal(isNewAdministratorGrant("invalid", "0"), false);
});

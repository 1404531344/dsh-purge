// Per-session / per-model tuning overrides. Run: node --test test/tuning-scope.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  normalizeOverrideRule,
  normalizeOverrides,
  overrideMatches,
  resolveTuningFor,
  tuningTargetFromOptions,
  describeOverrideRule,
} from "../lib/tuning-scope.js";

test("invalid rules are dropped and unknown actions are ignored", () => {
  assert.equal(normalizeOverrideRule(null), null);
  assert.equal(normalizeOverrideRule({ boost: false }), null, "no matcher -> global setting only");
  assert.equal(normalizeOverrideRule({ session: "s1" }), null, "matcher without action");
  assert.deepEqual(normalizeOverrideRule({ session: [" s1 ", "", 3], boost: false, evil: 1 }), {
    session: ["s1"], boost: false,
  });
  assert.deepEqual(normalizeOverrideRule({ sessionId: "s2", boost: false }), {
    session: ["s2"], boost: false,
  });
  assert.equal(normalizeOverrideRule({ model: "m1", refusalLadder: "weird" }), null);
  assert.deepEqual(normalizeOverrides("nope"), []);
});

test("session rule matches only that session", () => {
  const tuning = {
    boost: true,
    refusalRetry: true,
    refusalSeed: true,
    overrides: [{ session: "session-A", boost: false, refusalSeed: false }],
  };
  const a = resolveTuningFor(tuning, { sessionId: "session-A", provider: "p", model: "m" });
  assert.equal(a.boost, false);
  assert.equal(a.refusalSeed, false);
  assert.equal(a.refusalRetry, true);
  const b = resolveTuningFor(tuning, { sessionId: "session-B", provider: "p", model: "m" });
  assert.equal(b.boost, true);
  assert.equal(b.refusalSeed, true);
  assert.equal(tuning.boost, true, "base tuning must not be mutated");
  const missing = resolveTuningFor(tuning, { provider: "p", model: "m" });
  assert.equal(missing.boost, true);
});

test("provider/model rule requires every declared matcher, case-insensitive", () => {
  const tuning = {
    refusalRetry: false,
    refusalLadder: "neutral",
    overrides: [{ provider: "DeepSeek-Account", model: "DeepSeek-Flash", refusalRetry: true, refusalLadder: "classic" }],
  };
  const hit = resolveTuningFor(tuning, { sessionId: "child-1", provider: "deepseek-account", model: "deepseek-flash" });
  assert.equal(hit.refusalRetry, true);
  assert.equal(hit.refusalLadder, "classic");
  const otherModel = resolveTuningFor(tuning, { sessionId: "child-1", provider: "deepseek-account", model: "deepseek-pro" });
  assert.equal(otherModel.refusalRetry, false);
  const missingModel = resolveTuningFor(tuning, { sessionId: "child-1", provider: "deepseek-account" });
  assert.equal(missingModel.refusalRetry, false);
});

test("rules apply in order and later rules win", () => {
  const tuning = {
    boost: true,
    overrides: [
      { provider: "p", boost: false, refusalRetry: true },
      { model: "m", boost: true, refusalLadder: "classic" },
      { session: "s1", boost: false, refusalRetry: false },
    ],
  };
  const first = resolveTuningFor(tuning, { sessionId: "s2", provider: "p", model: "m" });
  assert.equal(first.boost, true, "second rule overrides first");
  assert.equal(first.refusalRetry, true);
  assert.equal(first.refusalLadder, "classic");
  const second = resolveTuningFor(tuning, { sessionId: "s1", provider: "p", model: "m" });
  assert.equal(second.boost, false);
  assert.equal(second.refusalRetry, false);
});

test("descriptor helpers", () => {
  assert.deepEqual(tuningTargetFromOptions({ sessionId: "s", provider: "p", model: "m" }), { sessionId: "s", provider: "p", model: "m" });
  assert.deepEqual(tuningTargetFromOptions({}), { sessionId: "", provider: "", model: "" });
  const rule = normalizeOverrideRule({ session: "s", provider: "p", boost: false, refusalLadder: "classic" });
  assert.equal(overrideMatches(rule, { sessionId: "s", provider: "P", model: "anything" }), true);
  assert.match(describeOverrideRule(rule), /session=s & provider=p -> boost=false, refusalLadder=classic/);
});

test("readBoostFor applies overrides on top of global boost", async () => {
  const { readBoostFor } = await import("../lib/boost.js");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "purge-scope-"));
  try {
    fs.mkdirSync(path.join(home, "dsh-purge"), { recursive: true });
    const file = path.join(home, "dsh-purge", "tuning.json");
    fs.writeFileSync(file, JSON.stringify({
      boost: true,
      overrides: [
        { session: "quiet-session", boost: false },
        { provider: "deepseek-account", model: "deepseek-flash", boost: false },
        { provider: "p", model: "m", boost: true },
      ],
    }));
    assert.equal(readBoostFor({ sessionId: "normal", provider: "p", model: "m" }, home), true);
    assert.equal(readBoostFor({ sessionId: "quiet-session", provider: "p2", model: "m2" }, home), false);
    assert.equal(readBoostFor({ sessionId: "child", provider: "deepseek-account", model: "deepseek-flash" }, home), false);
    fs.writeFileSync(file, JSON.stringify({ boost: false, overrides: [{ model: "m", boost: true }] }));
    assert.equal(readBoostFor({ sessionId: "any", provider: "p", model: "m" }, home), true);
    assert.equal(readBoostFor({ sessionId: "any", provider: "p", model: "other" }, home), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

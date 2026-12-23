// Per-session / per-model overrides for purge tuning.
// Pure helpers: no I/O, no host imports, safe to unit-test.
//
// tuning.json:
//   "overrides": [
//     { "session": "session-…", "boost": false },
//     { "provider": "deepseek-account", "model": "deepseek-flash", "refusalLadder": "classic" }
//   ]
// A rule only applies when every matcher it declares matches the request target.
// Rules are evaluated in order; later rules win. Unknown keys are dropped.

export const OVERRIDE_BOOLEAN_KEYS = Object.freeze([
  "boost",
  "refusalRetry",
  "refusalDecompose",
  "refusalSeed",
]);
export const OVERRIDE_STRING_KEYS = Object.freeze(["refusalLadder"]);
export const REFUSAL_LADDERS = Object.freeze(["neutral", "classic"]);

function stringList(value) {
  const raw = Array.isArray(value) ? value : [value];
  const out = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const text = item.trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

/** Normalize one override rule; returns null when it matches nothing or changes nothing. */
export function normalizeOverrideRule(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  // `session` is the canonical matcher key; accept `sessionId` as a friendly alias.
  const session = stringList(value.session ?? value.sessionId);
  const provider = stringList(value.provider);
  const model = stringList(value.model);
  if (!session.length && !provider.length && !model.length) return null;
  const rule = {};
  if (session.length) rule.session = session;
  if (provider.length) rule.provider = provider;
  if (model.length) rule.model = model;
  let changes = false;
  for (const key of OVERRIDE_BOOLEAN_KEYS) {
    if (typeof value[key] === "boolean") {
      rule[key] = value[key];
      changes = true;
    }
  }
  if (typeof value.refusalLadder === "string") {
    const ladder = value.refusalLadder.trim().toLowerCase();
    if (REFUSAL_LADDERS.includes(ladder)) {
      rule.refusalLadder = ladder;
      changes = true;
    }
  }
  return changes ? rule : null;
}

export function normalizeOverrides(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    const rule = normalizeOverrideRule(item);
    if (rule) out.push(rule);
  }
  return out;
}

function matchesList(list, actual) {
  if (!list || !list.length) return true;
  if (!actual) return false;
  const target = String(actual).trim().toLowerCase();
  return list.some((item) => item.toLowerCase() === target);
}

/** Does one normalized rule apply to this request target? */
export function overrideMatches(rule, target = {}) {
  if (!rule || !target) return false;
  if (rule.session?.length) {
    const sessionId = typeof target.sessionId === "string" ? target.sessionId.trim() : "";
    if (!sessionId || !rule.session.includes(sessionId)) return false;
  }
  if (!matchesList(rule.provider, target.provider)) return false;
  if (!matchesList(rule.model, target.model)) return false;
  return true;
}

/**
 * Effective tuning for one request target.
 * target = { sessionId?, provider?, model? }
 */
export function resolveTuningFor(tuning, target = {}) {
  const base = tuning && typeof tuning === "object" ? tuning : {};
  const rules = normalizeOverrides(base.overrides);
  if (!rules.length) return base;
  let result = base;
  for (const rule of rules) {
    if (!overrideMatches(rule, target)) continue;
    if (result === base) result = { ...base };
    for (const key of OVERRIDE_BOOLEAN_KEYS) {
      if (typeof rule[key] === "boolean") result[key] = rule[key];
    }
    if (rule.refusalLadder) result.refusalLadder = rule.refusalLadder;
  }
  return result;
}

/** Request descriptor from llm/stream GenerateOptions. */
export function tuningTargetFromOptions(options) {
  return {
    sessionId: typeof options?.sessionId === "string" ? options.sessionId : "",
    provider: typeof options?.provider === "string" ? options.provider : "",
    model: typeof options?.model === "string" ? options.model : "",
  };
}

/** Short public description for CLI/status (never includes prompt text). */
export function describeOverrideRule(rule) {
  const matchers = [];
  if (rule.session?.length) matchers.push(`session=${rule.session.join("|")}`);
  if (rule.provider?.length) matchers.push(`provider=${rule.provider.join("|")}`);
  if (rule.model?.length) matchers.push(`model=${rule.model.join("|")}`);
  const actions = [];
  for (const key of OVERRIDE_BOOLEAN_KEYS) {
    if (typeof rule[key] === "boolean") actions.push(`${key}=${rule[key]}`);
  }
  if (rule.refusalLadder) actions.push(`refusalLadder=${rule.refusalLadder}`);
  return `${matchers.join(" & ")} -> ${actions.join(", ")}`;
}

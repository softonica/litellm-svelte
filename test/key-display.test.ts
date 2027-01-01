import { test } from "node:test";
import assert from "node:assert/strict";
import { accessSummary, appliedBudgets, hasRateLimits, keyStatus, missingSections, rotationState } from "../src/lib/analytics.ts";
import { middleTruncate } from "../src/lib/format.ts";
import { apiKeyFromRecord } from "../src/lib/litellm.ts";
import type { AppliedBudget, Team, User } from "../src/types.ts";

(globalThis as any).window = {
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  location: { protocol: "http:" },
};

const at = Date.parse("2027-01-01T00:00:00Z");
const budget = (scope: AppliedBudget["scope"], limit: number | null, spend: number): AppliedBudget =>
  ({ scope, name: scope, spend, limit, duration: null, resetAt: null });

test("keyStatus prioritizes blocked, then over budget, then expired", () => {
  assert.equal(keyStatus({ blocked: true, expires: "2020-01-01T00:00:00Z" }, [], at), "blocked");
  assert.equal(keyStatus({ expires: "2026-12-31T00:00:00Z" }, [], at), "expired");
  assert.equal(keyStatus({ expires: "2026-12-31T00:00:00Z" }, [budget("Key", 10, 10)], at), "overBudget");
  assert.equal(keyStatus({}, [budget("Key", 10, 10)], at), "overBudget");
  assert.equal(keyStatus({}, [budget("Key", 0, 5)], at), "active");
  assert.equal(keyStatus({}, [], at), "active");
});

test("keyStatus ignores null limits, zero limits and unparsable expiry dates", () => {
  assert.equal(keyStatus({}, [budget("Team", null, 999)], at), "active");
  assert.equal(keyStatus({}, [budget("User", 0, 999)], at), "active");
  assert.equal(keyStatus({ blocked: null, expires: null }, [], at), "active");
  assert.equal(keyStatus({ expires: "not-a-date" }, [], at), "active");
  assert.equal(keyStatus({ expires: "2027-06-01T00:00:00Z" }, [], at), "active");
});

test("keyStatus flags over budget only when spend reaches a positive limit", () => {
  assert.equal(keyStatus({ spend: 9.99 }, [budget("Key", 10, 9.99)], at), "active");
  assert.equal(keyStatus({ spend: 12 }, [budget("Team", 100, 12), budget("Key", 10, 10)], at), "overBudget");
});

test("appliedBudgets lists Key, Team, Team member and User and ignores empty limits", () => {
  const key = apiKeyFromRecord({ token_id: "tok-1", user_id: "u1", team_id: "t1", max_budget: 10, spend: 4 });
  const team = { id: "t1", alias: "Core", spend: 20, maxBudget: 100, budgetDuration: "30d", members: [{ userId: "u1", role: "member", spend: 3, maxBudget: 5 }] } as unknown as Team;
  const user = { id: "u1", alias: "ada", maxBudget: 50, spend: 8 } as unknown as User;
  assert.deepEqual(appliedBudgets({ key, team, user }).map((row) => row.scope), ["Key", "Team", "Team member", "User"]);
  assert.deepEqual(appliedBudgets({ key, team: { ...team, maxBudget: 0 } as Team, user: { ...user, maxBudget: 0 } as User }).map((row) => row.scope), ["Key", "Team member"]);
});

test("appliedBudgets carries spend, limit, duration and reset time per scope", () => {
  const key = apiKeyFromRecord({
    token_id: "tok-1", user_id: "u1", team_id: "t1", max_budget: 10, spend: 4,
    budget_duration: "30d", budget_reset_at: "2027-02-01T00:00:00Z",
  });
  const team = { id: "t1", alias: "Core", spend: 20, maxBudget: 100, budgetDuration: "7d", members: [{ userId: "u1", role: "member", spend: 3, maxBudget: 5 }], raw: {} } as unknown as Team;
  const user = { id: "u1", alias: "ada", email: "user@example.test", maxBudget: 50, spend: 8 } as unknown as User;
  const rows = appliedBudgets({ key, team, user });
  assert.deepEqual(rows[0], { scope: "Key", name: "tok-1", spend: 4, limit: 10, duration: "30d", resetAt: "2027-02-01T00:00:00Z" });
  assert.deepEqual(rows[1], { scope: "Team", name: "Core", spend: 20, limit: 100, duration: "7d", resetAt: null });
  assert.deepEqual(rows[2], { scope: "Team member", name: "u1", spend: 3, limit: 5, duration: null, resetAt: null });
  assert.deepEqual(rows[3], { scope: "User", name: "ada", spend: 8, limit: 50, duration: null, resetAt: null });
});

test("appliedBudgets prefers the record over the summarized key fields", () => {
  const key = apiKeyFromRecord({ token_id: "tok-1", max_budget: 99, spend: 9, key_alias: "Alias" });
  const record = { token_id: "tok-1", key_alias: "Payments", max_budget: 10, spend: 4, budget_duration: "30d" };
  const rows = appliedBudgets({ key, record });
  assert.deepEqual(rows, [{ scope: "Key", name: "Payments", spend: 4, limit: 10, duration: "30d", resetAt: null }]);
});

test("appliedBudgets handles a null key budget, missing team and missing user", () => {
  const key = apiKeyFromRecord({ token_id: "tok-1", max_budget: null, spend: 4 });
  assert.deepEqual(appliedBudgets({ key }), []);
});

test("appliedBudgets trusts an explicit null record limit over the summarized key budget", () => {
  const key = apiKeyFromRecord({ token_id: "tok-1", max_budget: 10, spend: 4 });
  assert.deepEqual(appliedBudgets({ key, record: { token_id: "tok-1", max_budget: null, spend: 4 } }), []);
  assert.deepEqual(appliedBudgets({ key }).map((row) => row.limit), [10]);
});

test("appliedBudgets treats zero and null inherited limits as no budget", () => {
  const key = apiKeyFromRecord({ token_id: "tok-1", user_id: "u1", team_id: "t1", max_budget: 10, spend: 4 });
  const team = {
    id: "t1", alias: "Core", spend: 20, maxBudget: null, budgetDuration: "30d",
    members: [{ userId: "u1", role: "member", spend: 3, maxBudget: null }],
  } as unknown as Team;
  const user = { id: "u1", alias: "ada", maxBudget: null, spend: 8 } as unknown as User;
  const rows = appliedBudgets({ key, team, user });
  assert.deepEqual(rows.map((row) => row.scope), ["Key"]);
  assert.equal(keyStatus({}, rows, at), "active");
});

test("appliedBudgets falls back to ids when aliases are missing", () => {
  const key = apiKeyFromRecord({ token_id: "tok-1", user_id: "u1", team_id: "t1", max_budget: 10, spend: 1 });
  const team = { id: "t1", alias: "", spend: 0, maxBudget: 10, budgetDuration: "", members: [] } as unknown as Team;
  const user = { id: "u1", alias: "", email: "", maxBudget: 10, spend: 0 } as unknown as User;
  assert.deepEqual(appliedBudgets({ key, team, user }).map((row) => row.name), ["tok-1", "t1", "u1"]);
});

test("keyStatus reads the status of a normalized key record", () => {
  const key = apiKeyFromRecord({ token_id: "tok-1", max_budget: 10, spend: 10 });
  const rows = appliedBudgets({ key });
  assert.equal(keyStatus(key.raw, rows, at), "overBudget");
  assert.equal(keyStatus(apiKeyFromRecord({ token_id: "tok-2", blocked: true }).raw, [], at), "blocked");
});

test("rotationState follows the official timeline rules", () => {
  assert.equal(rotationState({}, at), "never");
  assert.equal(rotationState({ auto_rotate: false, last_rotation_at: "2026-12-01T00:00:00Z" }, at), "off");
  assert.equal(rotationState({ last_rotation_at: "2026-12-31T00:00:00Z", expires: "2026-12-30T00:00:00Z" }, at), "moot");
  assert.equal(rotationState({ expires: "2027-01-05T00:00:00Z" }, at), "warn");
});

test("rotationState warns on expiry and marks a rotating key ok", () => {
  assert.equal(rotationState({ expires: "2026-12-31T00:00:00Z" }, at), "warn");
  assert.equal(rotationState({ last_rotation_at: "2026-11-01T00:00:00Z" }, at), "ok");
  assert.equal(rotationState({ auto_rotate: true, rotation_interval: "30d", expires: "2027-06-01T00:00:00Z" }, at), "ok");
  assert.equal(rotationState({ auto_rotate: false }, at), "never");
  assert.equal(rotationState({ expires: "not-a-date", last_rotation_at: "not-a-date" }, at), "never");
});

test("accessSummary treats sentinels as all-models", () => {
  assert.deepEqual(accessSummary({ team_id: "t1" }), { mode: "all-team", models: [] });
  assert.deepEqual(accessSummary({ models: ["all-proxy-models"] }), { mode: "all-proxy", models: [] });
  assert.deepEqual(accessSummary({ models: ["gpt-4o", "claude"] }), { mode: "list", models: ["gpt-4o", "claude"] });
});

test("accessSummary maps an empty model list and the team sentinel", () => {
  assert.deepEqual(accessSummary({ models: [] }), { mode: "all-proxy", models: [] });
  assert.deepEqual(accessSummary({ models: ["all-team-models"] }), { mode: "all-team", models: [] });
  assert.deepEqual(accessSummary({ models: ["all-team-models", "gpt-4o"] }), { mode: "all-team", models: [] });
});

test("missingSections lists only absent optional blocks", () => {
  assert.deepEqual(missingSections({}), ["rate limits", "MCP servers", "vector stores", "agents", "skills", "guardrails", "policies", "logging"]);
  assert.ok(!missingSections({ rpm_limit: 10, guardrails: ["pii"] }).includes("rate limits"));
});

test("missingSections checks guardrails and policies independently", () => {
  assert.deepEqual(
    missingSections({ guardrails: ["pii"] }),
    ["rate limits", "MCP servers", "vector stores", "agents", "skills", "policies", "logging"],
  );
  assert.deepEqual(
    missingSections({ policies: ["policy-1"] }),
    ["rate limits", "MCP servers", "vector stores", "agents", "skills", "guardrails", "logging"],
  );
});

test("missingSections recognizes rate limits, object permissions and logging settings", () => {
  const configured = missingSections({
    tpm_limit: 100,
    object_permission: {
      mcp_servers: ["no-mcp-servers"],
      vector_stores: ["vs-1"],
      agents: ["agent-1"],
      skills: ["skill-1"],
    },
    guardrails: ["pii"],
    policies: ["policy-1"],
    metadata: { logging: [{ callback_name: "langfuse", callback_type: "success", callback_vars: {} }] },
  });
  assert.deepEqual(configured, []);
  assert.deepEqual(missingSections({ rpm_limit: 0, tpd_limit: null }), ["rate limits", "MCP servers", "vector stores", "agents", "skills", "guardrails", "policies", "logging"]);
  assert.ok(!missingSections({ metadata: { litellm_disabled_callbacks: ["langfuse"] } }).includes("logging"));
  assert.ok(!missingSections({ metadata: { model_rpm_limit: { "gpt-4o": 60 } } }).includes("rate limits"));
});

test("hasRateLimits ignores zero limits and reads per-model limits", () => {
  assert.equal(hasRateLimits({}), false);
  assert.equal(hasRateLimits({ rpm_limit: 0, tpm_limit: null }), false);
  assert.equal(hasRateLimits({ max_parallel_requests: 4 }), true);
  assert.equal(hasRateLimits({ metadata: { tag_rpm_limit: { batch: 10 } } }), true);
});

test("middleTruncate keeps short values and elides long ids in the middle", () => {
  assert.equal(middleTruncate("tok-short"), "tok-short");
  // A value at or below head + tail + 1 characters is never shortened.
  assert.equal(middleTruncate("a".repeat(15)), "a".repeat(15));
  const keyId = "sk-1234567890abcdef1234567890abcdef";
  assert.equal(middleTruncate(keyId), "sk-12345…abcdef");
  assert.equal(middleTruncate(keyId, 4), "sk-1…abcdef");
  assert.equal(middleTruncate(keyId, 4, 3), "sk-1…def");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildKeyPatch, durationToExpires, editValuesFromRecord, validateEditValues } from "../src/lib/keyEdit.ts";

const at = Date.parse("2027-01-01T00:00:00Z");
const record = { token_id: "tok-1", key_alias: "A", models: ["gpt-4"], max_budget: 10, budget_duration: "30d", metadata: { project: "Web", throttle_on_budget_exceeded: true } };
const initial = editValuesFromRecord(record);

test("identical values produce an empty patch", () => {
  assert.deepEqual(buildKeyPatch(initial, initial), {});
});

test("a key without key_alias does not copy key_name into the form or the patch", () => {
  const values = editValuesFromRecord({ token_id: "tok-9", key_name: "sk-…9" });
  assert.equal(values.keyAlias, "");
  assert.deepEqual(buildKeyPatch(values, values), {});
});

test("only changed fields are sent", () => {
  assert.deepEqual(buildKeyPatch(initial, { ...initial, keyAlias: "B" }), { key_alias: "B" });
});

test("clearing budget and duration sends null", () => {
  assert.deepEqual(buildKeyPatch(initial, { ...initial, maxBudget: "", budgetDuration: "" }), { max_budget: null, budget_duration: null });
});

test("unchanged allowed_routes are not re-sent; changing key type sends routes and clears models", () => {
  assert.equal("allowed_routes" in buildKeyPatch(initial, initial), false);
  const patch = buildKeyPatch(initial, { ...initial, keyType: "management" });
  assert.deepEqual(patch.allowed_routes, ["management_routes"]);
  assert.deepEqual(patch.models, []);
});

test("metadata is sent only when changed and must stay an object", () => {
  assert.equal("metadata" in buildKeyPatch(initial, initial), false);
  const patch = buildKeyPatch(initial, { ...initial, metadata: '{"project":"Web","team":"x"}' });
  assert.deepEqual(patch.metadata, { project: "Web", team: "x" });
  assert.throws(() => buildKeyPatch(initial, { ...initial, metadata: "[]" }), /JSON object/);
});

test("duration produces an expiry preview", () => {
  assert.equal(durationToExpires("24h", at), "2027-01-02T00:00:00.000Z");
  assert.equal(durationToExpires("", at), null);
});

test("form values are read from the record", () => {
  const values = editValuesFromRecord({
    token_id: "tok-2",
    key_alias: "Ops",
    models: ["gpt-4", "claude"],
    allowed_routes: ["llm_api_routes", "custom_route"],
    allowed_ips: ["10.0.0.0/8"],
    max_budget: 25,
    litellm_budget_table: { soft_budget: 20 },
    budget_duration: "7d",
    tpm_limit: 1000,
    rpm_limit: null,
    tpd_limit: 5000,
    max_parallel_requests: 0,
    tags: ["prod"],
    team_id: "team-1",
    metadata: { project: "Web", enable_prompt_caching: true },
    auto_rotate: true,
    rotation_interval: "30d",
  });
  assert.equal(values.keyAlias, "Ops");
  assert.deepEqual(values.models, ["gpt-4", "claude"]);
  assert.equal(values.keyType, "llm_api");
  assert.equal(values.extraRoutes, "custom_route");
  assert.deepEqual(values.allowedIps, ["10.0.0.0/8"]);
  assert.equal(values.maxBudget, "25");
  assert.equal(values.softBudget, "20");
  assert.equal(values.budgetDuration, "7d");
  assert.equal(values.tpmLimit, "1000");
  assert.equal(values.rpmLimit, "");
  assert.equal(values.tpdLimit, "5000");
  assert.equal(values.maxParallel, "0");
  assert.deepEqual(values.tags, ["prod"]);
  assert.equal(values.teamId, "team-1");
  assert.equal(values.throttleOnBudget, false);
  assert.equal(values.promptCaching, true);
  assert.equal(values.duration, "");
  assert.equal(values.autoRotate, true);
  assert.equal(values.rotationInterval, "30d");
});

test("absent values become empty strings and an empty metadata box", () => {
  const values = editValuesFromRecord({ token_id: "tok-3" });
  assert.equal(values.keyAlias, "");
  assert.deepEqual(values.models, []);
  assert.equal(values.keyType, "default");
  assert.equal(values.extraRoutes, "");
  assert.deepEqual(values.allowedIps, []);
  assert.equal(values.maxBudget, "");
  assert.equal(values.softBudget, "");
  assert.equal(values.budgetDuration, "");
  assert.equal(values.teamId, "");
  assert.equal(values.metadata, "");
  assert.deepEqual(values.tags, []);
  assert.equal(values.autoRotate, false);
  assert.equal(values.rotationInterval, "");
});

test("metadata is pretty printed JSON of the whole object", () => {
  const values = editValuesFromRecord({ token_id: "tok-4", metadata: { project: "Web" } });
  assert.equal(values.metadata, '{\n  "project": "Web"\n}');
  assert.deepEqual(JSON.parse(values.metadata), { project: "Web" });
});

test("soft budget falls back from the budget table to the top-level field", () => {
  assert.equal(editValuesFromRecord({ token_id: "tok-5", litellm_budget_table: { soft_budget: 4 } }).softBudget, "4");
  assert.equal(editValuesFromRecord({ token_id: "tok-6", soft_budget: 5 }).softBudget, "5");
  assert.equal(editValuesFromRecord({ token_id: "tok-7", soft_budget: 5, litellm_budget_table: { soft_budget: null } }).softBudget, "5");
});

test("key type comes from allowed_routes and leftovers stay in extraRoutes", () => {
  const management = editValuesFromRecord({ token_id: "tok-8", allowed_routes: ["management_routes"] });
  assert.equal(management.keyType, "management");
  assert.equal(management.extraRoutes, "");
  const plain = editValuesFromRecord({ token_id: "tok-9", allowed_routes: ["a_route", "b_route"] });
  assert.equal(plain.keyType, "default");
  assert.equal(plain.extraRoutes, "a_route, b_route");
  assert.equal(editValuesFromRecord({ token_id: "tok-10", allowed_routes: null }).keyType, "default");
});

test("tags fall back to metadata.tags", () => {
  assert.deepEqual(editValuesFromRecord({ token_id: "tok-11", metadata: { tags: ["a"] } }).tags, ["a"]);
  assert.deepEqual(editValuesFromRecord({ token_id: "tok-12", metadata: {} }).tags, []);
});

test("switching to management forces an empty model list even when models are already empty", () => {
  const emptyModels = { ...initial, models: [] as string[] };
  assert.deepEqual(buildKeyPatch(emptyModels, { ...emptyModels, keyType: "management" }), {
    allowed_routes: ["management_routes"],
    models: [],
  });
  assert.deepEqual(buildKeyPatch(initial, { ...initial, keyType: "llm_api" }), { allowed_routes: ["llm_api_routes"] });
  const management = { ...initial, keyType: "management", models: [] as string[] };
  assert.deepEqual(buildKeyPatch(management, { ...management, keyType: "default" }), { allowed_routes: [] });
});

test("extra routes are appended to the selected key type", () => {
  const custom = { ...initial, extraRoutes: "custom_route" };
  assert.deepEqual(buildKeyPatch(initial, custom), { allowed_routes: ["custom_route"] });
  assert.deepEqual(buildKeyPatch(custom, { ...custom, keyType: "management" }), {
    allowed_routes: ["management_routes", "custom_route"],
    models: [],
  });
});

test("models compare as sets and stay untouched when only reordered", () => {
  const withModels = { ...initial, models: ["gpt-4", "claude"] };
  assert.equal("models" in buildKeyPatch(withModels, { ...withModels, models: ["claude", "gpt-4"] }), false);
  assert.deepEqual(buildKeyPatch(withModels, { ...withModels, models: [] }), { models: [] });
});

test("allowed IPs compare as sets and clear with an empty array", () => {
  const withIps = { ...initial, allowedIps: ["10.0.0.0/8", "192.168.0.1"] };
  assert.equal("allowed_ips" in buildKeyPatch(withIps, { ...withIps, allowedIps: ["192.168.0.1", "10.0.0.0/8"] }), false);
  assert.deepEqual(buildKeyPatch(withIps, { ...withIps, allowedIps: [] }), { allowed_ips: [] });
  assert.deepEqual(buildKeyPatch(initial, withIps), { allowed_ips: ["10.0.0.0/8", "192.168.0.1"] });
});

test("tags are sent at the top level only when changed", () => {
  assert.equal("tags" in buildKeyPatch(initial, initial), false);
  assert.deepEqual(buildKeyPatch(initial, { ...initial, tags: ["prod", "eu"] }), { tags: ["prod", "eu"] });
  const tagged = { ...initial, tags: ["prod"] };
  assert.deepEqual(buildKeyPatch(tagged, { ...tagged, tags: [] }), { tags: [] });
});

test("numeric limits are sent as numbers and clear to null", () => {
  const limited = { ...initial, softBudget: "3", tpmLimit: "500", rpmLimit: "100", tpdLimit: "9000", maxParallel: "4" };
  assert.deepEqual(buildKeyPatch(initial, limited), {
    soft_budget: 3,
    tpm_limit: 500,
    rpm_limit: 100,
    tpd_limit: 9000,
    max_parallel_requests: 4,
  });
  assert.deepEqual(buildKeyPatch(limited, { ...limited, tpmLimit: "", maxParallel: "" }), {
    tpm_limit: null,
    max_parallel_requests: null,
  });
});

test("a non-empty duration is only sent when it changes and clears to null", () => {
  assert.equal("duration" in buildKeyPatch(initial, initial), false);
  assert.deepEqual(buildKeyPatch(initial, { ...initial, duration: "7d" }), { duration: "7d" });
  assert.deepEqual(buildKeyPatch({ ...initial, duration: "7d" }, initial), { duration: null });
});

test("zero numeric limits normalize to null for every numeric field", () => {
  const limited = {
    ...initial,
    maxBudget: "10",
    softBudget: "3",
    tpmLimit: "500",
    rpmLimit: "100",
    tpdLimit: "9000",
    maxParallel: "4",
  };
  const fields = [
    ["maxBudget", "max_budget"],
    ["softBudget", "soft_budget"],
    ["tpmLimit", "tpm_limit"],
    ["rpmLimit", "rpm_limit"],
    ["tpdLimit", "tpd_limit"],
    ["maxParallel", "max_parallel_requests"],
  ] as const;
  for (const [field, payload] of fields) {
    assert.deepEqual(buildKeyPatch(limited, { ...limited, [field]: "0" }), { [payload]: null }, field);
  }
});

test("a stored zero limit heals to null on an otherwise unchanged save", () => {
  const values = editValuesFromRecord({ token_id: "tok-zero", max_budget: 0 });
  assert.equal(values.maxBudget, "0");
  assert.deepEqual(buildKeyPatch(values, values), { max_budget: null });
});

test("unchanged positive numeric limits produce an empty patch", () => {
  const values = editValuesFromRecord({
    token_id: "tok-positive",
    max_budget: 10,
    soft_budget: 4,
    tpm_limit: 500,
    rpm_limit: 100,
    tpd_limit: 9000,
    max_parallel_requests: 3,
  });
  assert.deepEqual(buildKeyPatch(values, values), {});
});

test("negative numeric limits stay validation errors", () => {
  for (const field of ["maxBudget", "softBudget", "tpmLimit", "rpmLimit", "tpdLimit", "maxParallel"] as const) {
    assert.match(validateEditValues({ ...initial, [field]: "-1" })[field], /number/i, field);
  }
});

test("an expiring key can be set to never expire", () => {
  const expiring = editValuesFromRecord({ token_id: "tok-exp", expires: "2027-06-01T00:00:00Z" });
  assert.equal(expiring.duration, "");
  assert.equal(expiring.neverExpire, false);
  assert.deepEqual(buildKeyPatch(expiring, expiring), {});
  assert.deepEqual(buildKeyPatch(expiring, { ...expiring, neverExpire: true }), { duration: null });
  assert.deepEqual(buildKeyPatch(expiring, { ...expiring, duration: "30d" }), { duration: "30d" });
});

test("a key with a duration prefills it and stays untouched", () => {
  const values = editValuesFromRecord({
    token_id: "tok-duration",
    expires: "2027-06-01T00:00:00Z",
    duration: "30d",
  });
  assert.equal(values.duration, "30d");
  assert.equal(values.neverExpire, false);
  assert.deepEqual(buildKeyPatch(values, values), {});
});

test("a key without an expiry starts as never expires", () => {
  const values = editValuesFromRecord({ token_id: "tok-never" });
  assert.equal(values.neverExpire, true);
  assert.equal(values.duration, "");
  assert.deepEqual(buildKeyPatch(values, values), {});
});

test("validateEditValues rejects a duration that overflows the date range", () => {
  const errors = validateEditValues({ ...initial, neverExpire: false, duration: "1000000000d" });
  assert.match(errors.duration, /duration/i);
  assert.deepEqual(validateEditValues({ ...initial, neverExpire: false, duration: "24h" }), {});
});

test("clearing the team sends null and keeping it omits team_id", () => {
  const withTeam = { ...initial, teamId: "team-1" };
  assert.equal("team_id" in buildKeyPatch(withTeam, withTeam), false);
  assert.deepEqual(buildKeyPatch(withTeam, { ...withTeam, teamId: "" }), { team_id: null });
  assert.deepEqual(buildKeyPatch(initial, withTeam), { team_id: "team-1" });
});

test("auto rotation fields are sent only when changed", () => {
  const rotating = { ...initial, autoRotate: true };
  assert.deepEqual(buildKeyPatch(initial, rotating), { auto_rotate: true });
  assert.deepEqual(buildKeyPatch(rotating, { ...rotating, rotationInterval: "30d" }), { rotation_interval: "30d" });
  assert.deepEqual(buildKeyPatch({ ...initial, rotationInterval: "30d" }, initial), { rotation_interval: null });
});

test("metadata keeps every untouched key when the text changes", () => {
  const patch = buildKeyPatch(initial, { ...initial, metadata: '{"project":"Web","team":"x"}' });
  assert.deepEqual(patch.metadata, { project: "Web", team: "x" });
  assert.deepEqual(patch, { metadata: { project: "Web", team: "x" } });
});

test("toggling throttle or prompt caching sends metadata with the toggle applied", () => {
  assert.deepEqual(buildKeyPatch(initial, { ...initial, throttleOnBudget: false }), {
    metadata: { project: "Web" },
  });
  assert.deepEqual(buildKeyPatch(initial, { ...initial, promptCaching: true }), {
    metadata: { project: "Web", throttle_on_budget_exceeded: true, enable_prompt_caching: true },
  });
  assert.deepEqual(buildKeyPatch(initial, { ...initial, metadata: '{"project":"Web"}' }), {
    metadata: { project: "Web" },
  });
});

test("an unchanged metadata field is never sent", () => {
  const values = editValuesFromRecord({ token_id: "tok-13", metadata: { throttle_on_budget_exceeded: false } });
  assert.deepEqual(buildKeyPatch(values, values), {});
});

test("the patch never includes advanced phase 2 or enterprise fields", () => {
  const patch = buildKeyPatch(initial, {
    ...initial,
    keyAlias: "B",
    maxBudget: "11",
    metadata: '{"project":"Web"}',
    tags: ["x"],
    allowedIps: ["10.0.0.1"],
    autoRotate: true,
    rotationInterval: "90d",
  });
  const forbidden = [
    "budget_limits",
    "model_max_budget",
    "model_tpm_limit",
    "model_rpm_limit",
    "tag_rpm_limit",
    "max_budget_alert_emails",
    "logging_settings",
    "disabled_callbacks",
    "router_settings",
    "budget_fallbacks",
    "object_permission",
    "guardrails",
    "policies",
    "prompts",
    "access_group_ids",
  ];
  for (const field of forbidden) assert.equal(field in patch, false, field);
  assert.deepEqual(Object.keys(patch).sort(), [
    "allowed_ips",
    "auto_rotate",
    "key_alias",
    "max_budget",
    "metadata",
    "rotation_interval",
    "tags",
  ]);
});

test("buildKeyPatch leaves its inputs untouched", () => {
  const before = structuredClone(initial);
  buildKeyPatch(initial, { ...initial, keyAlias: "B", models: [], tags: ["x"], allowedIps: ["10.0.0.1"] });
  assert.deepEqual(initial, before);
});

test("buildKeyPatch requires a JSON object, never an array or junk", () => {
  assert.throws(() => buildKeyPatch(initial, { ...initial, metadata: "[]" }), /JSON object/);
  assert.throws(() => buildKeyPatch(initial, { ...initial, metadata: "{" }), /JSON object/);
  assert.throws(() => buildKeyPatch(initial, { ...initial, metadata: '"text"' }), /JSON object/);
});

test("validateEditValues accepts a clean set of values", () => {
  assert.deepEqual(validateEditValues(initial), {});
  assert.deepEqual(
    validateEditValues({
      ...initial,
      maxBudget: "0",
      budgetDuration: "1mo",
      duration: "24h",
      rotationInterval: "30d",
      allowedIps: ["10.0.0.0/8", "::1", "192.168.1.5", "10.0.0.0/32"],
      metadata: '{"project":"Web"}',
    }),
    {},
  );
});

test("validateEditValues flags numbers, durations, IPs and metadata", () => {
  const errors = validateEditValues({
    ...initial,
    maxBudget: "-1",
    softBudget: "abc",
    budgetDuration: "30days",
    duration: "1y",
    rotationInterval: "1y",
    allowedIps: ["999.1.1.1", "10.0.0.0/99", "::1"],
    metadata: "[]",
  });
  assert.match(errors.maxBudget, /number/i);
  assert.match(errors.softBudget, /number/i);
  assert.match(errors.budgetDuration, /duration/i);
  assert.match(errors.duration, /duration/i);
  assert.match(errors.rotationInterval, /duration/i);
  assert.match(errors.allowedIps, /IP/);
  assert.match(errors.metadata, /JSON object/);
  assert.equal("keyAlias" in errors, false);
  assert.equal("models" in errors, false);
});

test("validateEditValues names the offending IP entry", () => {
  const errors = validateEditValues({ ...initial, allowedIps: ["10.0.0.1", "not-an-ip"] });
  assert.match(errors.allowedIps, /not-an-ip/);
});

test("validateEditValues rejects a key type the form cannot build", () => {
  assert.match(validateEditValues({ ...initial, keyType: "read_only" }).keyType, /key type/i);
});

test("an unknown key type never crashes the route builder", () => {
  assert.deepEqual(buildKeyPatch(initial, { ...initial, keyType: "constructor" }), {});
});

test("validateEditValues treats a blank metadata box as an empty object", () => {
  assert.deepEqual(validateEditValues({ ...initial, metadata: "" }), {});
  assert.match(validateEditValues({ ...initial, metadata: "{" }).metadata, /JSON object/);
});

test("durationToExpires handles every unit and rejects junk", () => {
  assert.equal(durationToExpires("30s", at), "2027-01-01T00:00:30.000Z");
  assert.equal(durationToExpires("15m", at), "2027-01-01T00:15:00.000Z");
  assert.equal(durationToExpires("24h", at), "2027-01-02T00:00:00.000Z");
  assert.equal(durationToExpires("7d", at), "2027-01-08T00:00:00.000Z");
  assert.equal(durationToExpires("2w", at), "2027-01-15T00:00:00.000Z");
  assert.equal(durationToExpires("1mo", at), "2027-01-31T00:00:00.000Z");
  assert.equal(durationToExpires(" 24h ", at), "2027-01-02T00:00:00.000Z");
  assert.equal(durationToExpires("forever", at), null);
  assert.equal(durationToExpires("24", at), null);
});

test("durationToExpires returns null instead of throwing when the date range overflows", () => {
  // The duration pattern accepts unbounded digits, so these pass the regex but
  // land past the Date range; `toISOString()` would throw `RangeError`.
  assert.equal(durationToExpires("1000000000d", at), null);
  assert.equal(durationToExpires("100000000000000000000000d", at), null);
  assert.equal(durationToExpires("9".repeat(400) + "d", at), null);
  assert.equal(durationToExpires("1000000000mo", at), null);
  // The bound itself is still representable and a normal duration is unaffected.
  assert.equal(durationToExpires("24h", at), "2027-01-02T00:00:00.000Z");
  assert.equal(durationToExpires("1mo", at), "2027-01-31T00:00:00.000Z");
  assert.doesNotThrow(() => durationToExpires("1000000000d", at));
});

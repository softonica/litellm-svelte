import { test } from "node:test";
import assert from "node:assert/strict";
import {
  apiKeyFromRecord,
  fetchKeyActivity,
  fetchKeyInfo,
  fetchUserInfo,
  LiteLLMError,
  regenerateKey,
  regenerateKeyBody,
  updateKeyFields,
  withKeyIdentifier,
} from "../src/lib/litellm.ts";

(globalThis as any).window = {
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  location: { protocol: "http:" },
};

const config = { baseUrl: "http://proxy.test", apiKey: "test-key", rememberKey: false };

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

test("apiKeyFromRecord keeps raw fields and key_name", () => {
  const record = { token_id: "tok-1", key_name: "sk-…abcd", key_alias: "Payments", metadata: { project: "Web" }, spend: 2 };
  const key = apiKeyFromRecord(record);
  assert.equal(key.id, "tok-1");
  assert.equal(key.alias, "Payments");
  assert.equal(key.keyName, "sk-…abcd");
  assert.equal(key.project, "Web");
  assert.equal(key.raw, record);
});

test("apiKeyFromRecord falls back to key_name when alias is missing", () => {
  const key = apiKeyFromRecord({ token_id: "tok-2", key_name: "sk-…efgh" });
  assert.equal(key.alias, "sk-…efgh");
  assert.equal(key.id, "tok-2");
});

test("apiKeyFromRecord keeps a token_id-only key addressable without alias or key_name", () => {
  const key = apiKeyFromRecord({ token_id: "tok-3" });
  assert.equal(key.id, "tok-3");
  assert.equal(key.keyName, "");
  assert.equal(key.raw.token_id, "tok-3");
});

test("apiKeyFromRecord fills defaults for an empty record", () => {
  const key = apiKeyFromRecord({});
  assert.equal(key.id, "key-0");
  assert.equal(key.alias, "key-1");
  assert.equal(key.models.length, 0);
  assert.equal(key.spend, 0);
});

test("withKeyIdentifier adds the URL token when /key/info has no token or token_id", () => {
  const info = { key_id: "kid-1", key_name: "sk-…abcd", key_alias: "Payments" };
  const record = withKeyIdentifier(info, "tok-live");
  assert.equal(record.token, "tok-live");
  assert.equal(record.key_alias, "Payments");
  assert.equal(apiKeyFromRecord(record).id, "tok-live");
});

test("withKeyIdentifier keeps an existing token from the response", () => {
  const record = withKeyIdentifier({ token: "tok-row", key_alias: "Payments" }, "tok-url");
  assert.equal(record.token, "tok-row");
});

test("withKeyIdentifier keeps an existing token_id from the response", () => {
  const record = withKeyIdentifier({ token_id: "tok-id", key_alias: "Payments" }, "tok-url");
  assert.equal(record.token, "tok-id");
  assert.equal(apiKeyFromRecord(record).id, "tok-id");
});

test("withKeyIdentifier does not mutate the record it is given", () => {
  const info = { key_id: "kid-1", key_name: "sk-…abcd" };
  const record = withKeyIdentifier(info, "tok-live");
  assert.notEqual(record, info);
  assert.deepEqual(info, { key_id: "kid-1", key_name: "sk-…abcd" });
  assert.equal(Object.hasOwn(info, "token"), false);
});

test("fetchKeyInfo requests /key/info and returns info", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return json({ key: "sk-masked", info: { token_id: "tok-1", key_alias: "A" } });
  };
  const result = await fetchKeyInfo(config, "tok-1");
  assert.match(urls[0], /\/key\/info\?key=tok-1$/);
  assert.equal(result.info.token_id, "tok-1");
  assert.equal(result.key, "sk-masked");
});

test("fetchKeyInfo throws 404 for an empty info record", async () => {
  globalThis.fetch = async () => json({ key: "x", info: {} });
  await assert.rejects(
    () => fetchKeyInfo(config, "tok-x"),
    (error: LiteLLMError) => error instanceof LiteLLMError && error.status === 404,
  );
});

test("fetchKeyInfo throws 404 when the response has no info field", async () => {
  globalThis.fetch = async () => json({});
  await assert.rejects(
    () => fetchKeyInfo(config, "tok-y"),
    (error: LiteLLMError) => error instanceof LiteLLMError && error.status === 404,
  );
});

test("updateKeyFields sends key plus only the patch fields", async () => {
  let body: unknown = null;
  globalThis.fetch = async (_input, init) => {
    body = JSON.parse(String((init as RequestInit).body));
    return json({ key_alias: "New" });
  };
  const result = await updateKeyFields(config, "tok-1", { key_alias: "New", max_budget: null });
  assert.deepEqual(body, { key_alias: "New", max_budget: null, key: "tok-1" });
  assert.equal(result.key_alias, "New");
});

test("updateKeyFields posts to /key/update and the identifier wins over the patch", async () => {
  const urls: string[] = [];
  let body: unknown = null;
  globalThis.fetch = async (input, init) => {
    urls.push(String(input));
    body = JSON.parse(String((init as RequestInit).body));
    return json({ token_id: "tok-1" });
  };
  await updateKeyFields(config, "tok-1", { key: "stale-token", key_alias: "A" });
  assert.match(urls[0], /\/key\/update$/);
  assert.deepEqual(body, { key: "tok-1", key_alias: "A" });
});

test("fetchKeyActivity filters by api_key and date window", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return json({ results: [], metadata: { total_spend: 3, total_api_requests: 4 } });
  };
  const activity = await fetchKeyActivity(config, "sk-test", { startDate: "2026-12-25", endDate: "2027-01-01", page: 2 });
  assert.match(urls[0], /\/user\/daily\/activity\/aggregated\?/);
  assert.match(urls[0], /api_key=sk-test/);
  assert.match(urls[0], /start_date=2026-12-25/);
  assert.match(urls[0], /end_date=2027-01-01/);
  assert.match(urls[0], /page=2/);
  assert.match(urls[0], /timezone=-?\d+/);
  assert.equal(activity.totals.spend, 3);
  assert.equal(activity.totals.requests, 4);
  assert.deepEqual(activity.daily, []);
});

test("fetchKeyActivity defaults the page and sends user_id only when provided", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return json({ results: [] });
  };
  await fetchKeyActivity(config, "sk-test", { startDate: "2027-01-01", endDate: "2027-01-01" });
  assert.match(urls[0], /page=1/);
  assert.equal(/user_id=/.test(urls[0]), false);

  await fetchKeyActivity(config, "sk-test", { startDate: "2027-01-01", endDate: "2027-01-01", userId: "u1" });
  assert.match(urls[1], /user_id=u1/);
});

test("fetchKeyActivity returns daily and per-model rows", async () => {
  globalThis.fetch = async () => json({
    results: [{
      date: "2026-12-31",
      metrics: { spend: 1.5, api_requests: 2, total_tokens: 10 },
      breakdown: {
        model_groups: { "gpt-x": { metrics: { spend: 1.5, api_requests: 2, total_tokens: 10 } } },
        models: {}, providers: {}, api_keys: {},
      },
    }],
    metadata: { total_spend: 1.5, total_api_requests: 2, total_tokens: 10 },
  });
  const activity = await fetchKeyActivity(config, "sk-test", { startDate: "2026-12-31", endDate: "2026-12-31" });
  assert.deepEqual(activity.daily.map((day) => day.date), ["2026-12-31"]);
  assert.equal(activity.totals.spend, 1.5);
  assert.equal(activity.dailyByModel["gpt-x"][0].metrics.requests, 2);
});

test("fetchUserInfo requests /v2/user/info and maps budget fields", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return json({
      user_id: "u1",
      user_email: "user@example.test",
      user_alias: "ada",
      max_budget: 50,
      spend: 8,
      budget_duration: "30d",
    });
  };
  const user = await fetchUserInfo(config, "u1");
  assert.match(urls[0], /\/v2\/user\/info\?user_id=u1$/);
  assert.deepEqual(user, {
    userId: "u1",
    email: "user@example.test",
    alias: "ada",
    maxBudget: 50,
    spend: 8,
    budgetDuration: "30d",
  });
});

test("fetchUserInfo defaults missing values", async () => {
  globalThis.fetch = async () => json({});
  const user = await fetchUserInfo(config, "u9");
  assert.equal(user.userId, "u9");
  assert.equal(user.maxBudget, 0);
  assert.equal(user.spend, 0);
  assert.equal(user.budgetDuration, "");
});

test("regenerateKey returns the new secret and token id", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return json({ key: "sk-new", token_id: "tok-2" });
  };
  const result = await regenerateKey(config, "tok-1");
  assert.match(urls[0], /\/key\/tok-1\/regenerate$/);
  assert.equal(result.secret, "sk-new");
  assert.equal(result.tokenId, "tok-2");
  assert.deepEqual(result.raw, { key: "sk-new", token_id: "tok-2" });
});

test("regenerateKey returns nulls for an empty body", async () => {
  globalThis.fetch = async () => json({});
  const result = await regenerateKey(config, "tok-1");
  assert.equal(result.secret, null);
  assert.equal(result.tokenId, null);
  assert.deepEqual(result.raw, {});
});

test("regenerateKey sends the optional key_alias and duration as JSON", async () => {
  let body: unknown;
  const urls: string[] = [];
  globalThis.fetch = async (input, init) => {
    urls.push(String(input));
    body = JSON.parse(String((init as RequestInit).body));
    return json({ key: "sk-new", token_id: "tok-2" });
  };
  const result = await regenerateKey(config, "tok-1", { key_alias: "Payments", duration: "30d" });
  assert.match(urls[0], /\/key\/tok-1\/regenerate$/);
  assert.deepEqual(body, { key_alias: "Payments", duration: "30d" });
  assert.equal(result.secret, "sk-new");
});

test("regenerateKeyBody omits empty fields and trims the rest", () => {
  assert.deepEqual(regenerateKeyBody({ keyAlias: "", duration: "" }), {});
  assert.deepEqual(regenerateKeyBody({ keyAlias: "   ", duration: "  " }), {});
  assert.deepEqual(regenerateKeyBody({ keyAlias: "  Payments ", duration: " 30d " }), {
    key_alias: "Payments",
    duration: "30d",
  });
  assert.deepEqual(regenerateKeyBody({ keyAlias: "Payments" }), { key_alias: "Payments" });
  assert.deepEqual(regenerateKeyBody({ duration: "24h" }), { duration: "24h" });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchLogs, fetchRecentLogs, loadCoreData } from "../src/lib/litellm.ts";

(globalThis as any).window = {
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  location: { protocol: "http:" },
};

const config = { baseUrl: "http://proxy.test", apiKey: "test-key", rememberKey: false };

const row = (id: string) => ({
  request_id: id,
  startTime: "2026-12-31T10:00:00Z",
  endTime: "2026-12-31T10:00:01Z",
  model_group: "m",
  custom_llm_provider: "openai",
  status: "success",
  status_code: 200,
  prompt_tokens: 2,
  completion_tokens: 3,
  total_tokens: 5,
  spend: 0.001,
  cache_hit: "True",
  metadata: { provider: "OpenAI", key_alias: "k" },
});

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

test("loadCoreData never fetches spend logs", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("/health/readiness")) return json({ status: "healthy", db: "ok" });
    if (url.includes("/user/daily/activity")) return json({ results: [] });
    if (url.includes("/v2/model/info")) return json({ data: [] });
    if (url.includes("/v1/models")) return json({ data: [] });
    if (url.includes("/key/list")) return json({ keys: [] });
    if (url.includes("/team/list")) return json({ teams: [] });
    if (url.includes("/user/list")) return json({ users: [] });
    if (url.includes("/budget/list")) return json({ budgets: [] });
    if (url.includes("/credentials")) return json({ credentials: [] });
    if (url.includes("/public/providers/fields")) return json({ providers: [] });
    if (url.includes("/config/pass_through_endpoint")) return json({ endpoints: [] });
    if (url.includes("/health/latest")) return json({ latest_health_checks: {} });
    if (url.includes("/health/deployment_warnings")) return json({ warnings: [] });
    if (url.includes("/router/settings")) return json({ fields: [] });
    if (url.includes("/model/deprecations")) return json({});
    return json({});
  };
  const core = await loadCoreData(config);
  assert.equal(core.logs.length, 0);
  assert.equal(urls[0].includes("/health/readiness"), true);
  assert.equal(urls.some((url) => url.includes("/spend/logs/v2")), false);
});

test("fetchLogs 12h queries 24h window and all pages", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("page=1")) return json({ total: 2, total_pages: 2, data: [row("a")] });
    return json({ total: 2, total_pages: 2, data: [row("b")] });
  };
  const now = Date.UTC(2026, 11, 31, 12, 0, 0);
  const result = await fetchLogs(config, "12h", { now });
  assert.equal(result.logs.length, 2);
  assert.equal(result.total, 2);
  assert.equal(result.pagesFetched, 2);
  assert.equal(result.truncated, false);
  assert.equal(result.logs[0].cached, true);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /start_date=2026-12-30%2012%3A00%3A00/);
  assert.match(urls[0], /end_date=2026-12-31%2012%3A00%3A00/);
});

test("fetchLogs caps pages and reports truncation", async () => {
  globalThis.fetch = async (input) => {
    const url = String(input);
    return json({ total: 12000, total_pages: 12, data: [row(url.includes("page=1") ? "a" : "b")] });
  };
  const result = await fetchLogs(config, "30d", { maxPages: 10 });
  assert.equal(result.pagesFetched, 10);
  assert.equal(result.truncated, true);
  assert.equal(result.logs.length, 10);
});

test("fetchLogs rejects on HTTP error", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "boom" }), {
    status: 502,
    statusText: "Bad Gateway",
    headers: { "content-type": "application/json" },
  });
  await assert.rejects(() => fetchLogs(config, "24h"), /boom/);
});

test("fetchRecentLogs requests one 200-row page", async () => {
  let called = "";
  globalThis.fetch = async (input) => {
    called = String(input);
    return json({ data: [row("r")] });
  };
  const logs = await fetchRecentLogs(config);
  assert.equal(logs.length, 1);
  assert.match(called, /page=1/);
  assert.match(called, /page_size=200/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchLogsPage, fetchRecentLogs, loadCoreData } from "../src/lib/litellm.ts";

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

test("fetchLogsPage loads one page with server-side filters and sorting", async () => {
  let called = "";
  globalThis.fetch = async (input) => {
    called = String(input);
    return json({
      data: [row("paged")],
      total: 123,
      page: 2,
      page_size: 25,
      total_pages: 5,
      total_is_capped: true,
    });
  };
  const result = await fetchLogsPage(config, "24h", {
    page: 2,
    pageSize: 25,
    status: "error",
    model: "m",
    cache: "hit",
    search: "abc",
    sortBy: "spend",
    sortOrder: "asc",
  });
  assert.equal(result.total, 123);
  assert.equal(result.page, 2);
  assert.equal(result.pageSize, 25);
  assert.equal(result.totalPages, 5);
  assert.equal(result.capped, true);
  assert.equal(result.logs.length, 1);
  assert.equal(result.logs[0].cached, true);
  assert.match(called, /page=2/);
  assert.match(called, /page_size=25/);
  assert.match(called, /status_filter=failure/);
  assert.match(called, /model_group=m/);
  assert.match(called, /cache_hit_filter=hit/);
  assert.match(called, /search=abc/);
  assert.match(called, /sort_by=spend/);
  assert.match(called, /sort_order=asc/);
});

test("fetchRecentLogs requests one 50-row page", async () => {
  let called = "";
  globalThis.fetch = async (input) => {
    called = String(input);
    return json({ data: [row("r")] });
  };
  const logs = await fetchRecentLogs(config);
  assert.equal(logs.length, 1);
  assert.match(called, /page=1/);
  assert.match(called, /page_size=50/);
});

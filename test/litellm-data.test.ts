import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchLogsPage, fetchRecentLogs, fetchUsageBuckets, LiteLLMError, loadCoreData, normalizeDailyActivity } from "../src/lib/litellm.ts";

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

test("fetchUsageBuckets sends bucket query and normalizes response", async () => {
  let called = "";
  globalThis.fetch = async (input) => {
    called = String(input);
    return json({
      start: "2026-12-31T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 60,
      buckets: [{ start: "2026-12-31T00:00:00Z", requests: 2, successful: 1, failed: 1, spend: 0.5, tokens: 10, promptTokens: 6, completionTokens: 4, cacheReadTokens: 0 }],
      totals: { requests: 2, successful: 1, failed: 1, spend: 0.5, tokens: 10 },
      complete: true, pagesFetched: 1, truncated: false,
    });
  };
  const result = await fetchUsageBuckets(config, { start: "2026-12-31T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 60, model: "m", refresh: true });
  assert.match(called, /\/spend\/buckets\?/);
  assert.match(called, /bucket=60/);
  assert.match(called, /model=m/);
  assert.match(called, /refresh=1/);
  assert.equal(result.buckets.length, 1);
  assert.equal(result.totals.requests, 2);
});

test("fetchUsageBuckets defaults missing response fields", async () => {
  globalThis.fetch = async () => json({});
  const result = await fetchUsageBuckets(config, {
    start: "2026-12-24T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 360,
  });
  assert.equal(result.start, "2026-12-24T00:00:00Z");
  assert.equal(result.end, "2026-12-31T23:59:59Z");
  assert.equal(result.bucketMinutes, 360);
  assert.deepEqual(result.buckets, []);
  assert.equal(result.totals.requests, 0);
  assert.equal(result.totals.spend, 0);
  assert.equal(result.complete, true);
  assert.equal(result.pagesFetched, 0);
  assert.equal(result.truncated, false);
});

test("fetchUsageBuckets uses a 90s timeout aligned under nginx", async () => {
  const original = (globalThis as any).window.setTimeout;
  let captured = 0;
  (globalThis as any).window.setTimeout = (fn: () => void, ms: number) => {
    captured = ms;
    return original(fn, ms);
  };
  try {
    globalThis.fetch = async () => json({ buckets: [], totals: {} });
    await fetchUsageBuckets(config, { start: "2026-12-31T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 60 });
  } finally {
    (globalThis as any).window.setTimeout = original;
  }
  assert.equal(captured, 90000);
});

test("fetchUsageBuckets throws LiteLLMError with status on HTTP error", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "bad bucket" }), {
    status: 400, headers: { "content-type": "application/json" },
  });
  await assert.rejects(
    () => fetchUsageBuckets(config, { start: "2026-12-31T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 60 }),
    (error: unknown) => error instanceof LiteLLMError && error.status === 400 && error.message === "bad bucket",
  );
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

test("normalizeDailyActivity keeps only returned dates and parses totals and breakdown", () => {
  const payload = {
    results: [
      {
        date: "2026-12-31",
        metrics: {
          spend: 2, api_requests: 4, successful_requests: 3, failed_requests: 1,
          total_tokens: 100, prompt_tokens: 70, completion_tokens: 30,
          cache_read_input_tokens: 20, cache_creation_input_tokens: 5,
          total_response_time_ms: 400, timed_requests: 3,
        },
        breakdown: {
          model_groups: {
            "gpt-x": { metrics: { spend: 2, api_requests: 4, successful_requests: 3, failed_requests: 1, total_tokens: 100, total_response_time_ms: 400, timed_requests: 3 } },
          },
          models: {},
          providers: {
            openai: { metrics: { spend: 2, api_requests: 4, successful_requests: 3, failed_requests: 1, total_tokens: 100 } },
          },
          api_keys: {
            "hash-123456789": { metrics: { spend: 2, api_requests: 4, total_tokens: 100 }, metadata: { key_alias: "team-key", key_exists: true } },
          },
        },
      },
      {
        date: "2026-12-29",
        metrics: { spend: 1, api_requests: 2, successful_requests: 2, failed_requests: 0, total_tokens: 50 },
        breakdown: {
          model_groups: { "gpt-x": { metrics: { spend: 1, api_requests: 2, successful_requests: 2, failed_requests: 0, total_tokens: 50 } } },
          models: {}, providers: {}, api_keys: {},
        },
      },
    ],
    metadata: {
      total_spend: 3, total_api_requests: 6, total_successful_requests: 5, total_failed_requests: 1,
      total_tokens: 150, total_prompt_tokens: 70, total_completion_tokens: 30,
      total_cache_read_input_tokens: 20, total_cache_creation_input_tokens: 5,
      total_response_time_ms: 400, total_timed_requests: 3,
    },
  };
  const result = normalizeDailyActivity(payload);
  assert.deepEqual(result.daily.map((d) => d.date), ["2026-12-29", "2026-12-31"]);
  assert.equal(result.totals.spend, 3);
  assert.equal(result.totals.requests, 6);
  assert.equal(result.totals.failed, 1);
  assert.equal(result.daily[1].breakdown.providers.openai.metrics.requests, 4);
  assert.equal(result.daily[1].breakdown.apiKeys["hash-123456789"].keyAlias, "team-key");
  assert.deepEqual(result.dailyByModel["gpt-x"].map((d) => d.date), ["2026-12-29", "2026-12-31"]);
  assert.equal(result.dailyByModel["gpt-x"][1].metrics.spend, 2);
});

test("normalizeDailyActivity returns empty structures for empty results", () => {
  const result = normalizeDailyActivity({ results: [] });
  assert.deepEqual(result.daily, []);
  assert.equal(Object.getPrototypeOf(result.dailyByModel), null);
  assert.deepEqual(Object.keys(result.dailyByModel), []);
  assert.equal(result.totals.requests, 0);
  assert.equal(result.totals.spend, 0);
});

test("normalizeDailyActivity stores prototype-like model names as own entries", () => {
  const result = normalizeDailyActivity({
    results: [{
      date: "2026-12-31",
      metrics: { spend: 1, api_requests: 1, total_tokens: 2 },
      breakdown: {
        model_groups: { constructor: { metrics: { spend: 1, api_requests: 1, total_tokens: 2 } } },
      },
    }],
  });
  assert.equal(Object.prototype.hasOwnProperty.call(result.dailyByModel, "constructor"), true);
  assert.equal(result.dailyByModel["constructor"][0].metrics.requests, 1);
});

test("loadCoreData returns only returned daily dates and their breakdown", async () => {
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/health/readiness")) return json({ status: "healthy" });
    if (url.includes("/user/daily/activity")) {
      return json({
        results: [{
          date: "2026-12-31",
          metrics: { spend: 1.25, api_requests: 2, successful_requests: 2, failed_requests: 0, total_tokens: 10 },
          breakdown: {
            model_groups: { m: { metrics: { spend: 1.25, api_requests: 2, successful_requests: 2, failed_requests: 0, total_tokens: 10 } } },
            models: {}, providers: { openai: { metrics: { spend: 1.25, api_requests: 2, successful_requests: 2, failed_requests: 0, total_tokens: 10 } } }, api_keys: {},
          },
        }],
        metadata: { total_spend: 1.25, total_api_requests: 2, total_successful_requests: 2, total_failed_requests: 0, total_tokens: 10 },
      });
    }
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
  assert.deepEqual(core.daily?.map((d) => d.date), ["2026-12-31"]);
  assert.equal(core.dailyTotals?.spend, 1.25);
  assert.equal(core.dailyByModel?.m?.[0].metrics.requests, 2);
  assert.equal(core.daily?.[0].breakdown.providers.openai.metrics.requests, 2);
});

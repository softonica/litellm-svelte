import { test } from "node:test";
import assert from "node:assert/strict";
import type { DailyAggregate, DailyMetrics } from "../src/types.ts";
import { bucketQueryKey, bucketSpecForRange, bucketStateFromResponse, bucketsToDailyPoints, chartDateKind, chartTickIndexes, hasLogsFilters, logsPanelState, logsQueryKey, maskKeyId, overviewUsageState, resolveLogsPage, resolveOverviewSeries, selectBucketState, sortTopModelRows, toDailyPoints, topModelsByRequests } from "../src/lib/overview.ts";

test("maskKeyId keeps short ids and masks long hashes", () => {
  assert.equal(maskKeyId("short-key"), "short-key");
  assert.equal(maskKeyId("84f85d84e300acc0883add3a0b1368dc"), "84f85d84…");
});

test("toDailyPoints maps aggregate metrics to chart points without padding", () => {
  const points = toDailyPoints([
    {
      date: "2026-12-31",
      metrics: {
        spend: 1.5, requests: 3, successful: 2, failed: 1, tokens: 120,
        promptTokens: 80, completionTokens: 40, cacheReadTokens: 30,
        cacheCreationTokens: 5, responseTimeMs: 600, timedRequests: 2,
      },
    },
  ]);
  assert.equal(points.length, 1);
  assert.deepEqual(points[0], {
    date: "2026-12-31", requests: 3, successful: 2, failed: 1, cached: 0,
    spend: 1.5, promptTokens: 80, completionTokens: 40, totalTokens: 120,
    p50: 0, p99: 0,
  });
});

test("overviewUsageState distinguishes loading, error, empty, and ready", () => {
  assert.equal(overviewUsageState({ loading: true, dailyFailed: false, dayCount: 0 }), "loading");
  assert.equal(overviewUsageState({ loading: false, dailyFailed: true, dayCount: 0 }), "error");
  assert.equal(overviewUsageState({ loading: false, dailyFailed: false, dayCount: 0 }), "empty");
  assert.equal(overviewUsageState({ loading: false, dailyFailed: false, dayCount: 3 }), "ready");
  assert.equal(overviewUsageState({ loading: true, dailyFailed: false, dayCount: 3 }), "ready");
});

test("logsPanelState hides unfiltered-empty logs and keeps filtered-empty recoverable", () => {
  assert.equal(logsPanelState({ loading: true, error: false, rowCount: 0, hasFilters: false }), "loading");
  assert.equal(logsPanelState({ loading: false, error: true, rowCount: 0, hasFilters: false }), "error");
  assert.equal(logsPanelState({ loading: false, error: false, rowCount: 0, hasFilters: false }), "hidden");
  assert.equal(logsPanelState({ loading: false, error: false, rowCount: 0, hasFilters: true }), "empty-filtered");
  assert.equal(logsPanelState({ loading: false, error: false, rowCount: 3, hasFilters: false }), "table");
});

test("logsQueryKey changes when the logs range or query changes", () => {
  const base = {
    range: "24h",
    page: 1,
    pageSize: 25,
    status: "all",
    model: "all",
    cache: "all",
    search: "",
    sortBy: "startTime",
    sortOrder: "desc",
  };
  assert.notEqual(logsQueryKey({ ...base, range: "7d" }), logsQueryKey(base));
  assert.notEqual(logsQueryKey({ ...base, page: 2 }), logsQueryKey(base));
  assert.notEqual(logsQueryKey({ ...base, search: "error" }), logsQueryKey(base));
  assert.equal(logsQueryKey({ ...base }), logsQueryKey({ ...base }));
});

test("hasLogsFilters treats non-default range and trimmed search as active filters", () => {
  const base = { search: "", status: "all", model: "all", cache: "all", range: "24h" };
  assert.equal(hasLogsFilters(base), false);
  assert.equal(hasLogsFilters({ ...base, search: "   " }), false);
  assert.equal(hasLogsFilters({ ...base, search: " abc " }), true);
  assert.equal(hasLogsFilters({ ...base, range: "12h" }), true);
  assert.equal(hasLogsFilters({ ...base, range: "7d" }), true);
  assert.equal(hasLogsFilters({ ...base, range: "30d" }), true);
  assert.equal(hasLogsFilters({ ...base, status: "error" }), true);
  assert.equal(hasLogsFilters({ ...base, model: "gpt-x" }), true);
  assert.equal(hasLogsFilters({ ...base, cache: "hit" }), true);
});

const metrics = (requests: number, successful: number, failed: number): DailyMetrics => ({
  spend: 0,
  requests,
  successful,
  failed,
  tokens: requests * 10,
  promptTokens: requests * 6,
  completionTokens: requests * 4,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  responseTimeMs: 0,
  timedRequests: 0,
});

const aggregate = (date: string, groups: Record<string, [number, number, number]>): DailyAggregate => {
  const totals = Object.values(groups).reduce(
    (sum, [requests, successful, failed]) => [sum[0] + requests, sum[1] + successful, sum[2] + failed],
    [0, 0, 0],
  );
  return {
    date,
    metrics: metrics(totals[0], totals[1], totals[2]),
    breakdown: {
      models: {},
      providers: {},
      apiKeys: {},
      modelGroups: Object.fromEntries(
        Object.entries(groups).map(([name, [requests, successful, failed]]) => [name, { metrics: metrics(requests, successful, failed) }]),
      ),
    },
  };
};

test("bucketSpecForRange uses UTC day and 8-day 7d window", () => {
  const now = Date.parse("2026-12-31T15:30:00Z");
  assert.deepEqual(bucketSpecForRange("24h", now), {
    start: "2026-12-31T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 60,
  });
  assert.deepEqual(bucketSpecForRange("7d", now), {
    start: "2026-12-24T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 360,
  });
  assert.equal(bucketSpecForRange("30d", now), null);
  assert.equal(bucketSpecForRange("12h", now), null);
});

test("bucketsToDailyPoints maps bucket metrics to chart points", () => {
  const points = bucketsToDailyPoints([{
    start: "2026-12-31T06:00:00Z", requests: 2, successful: 1, failed: 1, spend: 0.5,
    tokens: 10, promptTokens: 6, completionTokens: 4, cacheReadTokens: 2,
  }]);
  assert.deepEqual(points, [{
    date: "2026-12-31T06:00:00Z", requests: 2, successful: 1, failed: 1, cached: 0,
    spend: 0.5, promptTokens: 6, completionTokens: 4, totalTokens: 10, p50: 0, p99: 0,
  }]);
});

test("resolveOverviewSeries falls back to daily unless buckets are complete and non-empty", () => {
  const daily = [{ date: "2026-12-31", requests: 1, successful: 1, failed: 0, cached: 0, spend: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, p50: 0, p99: 0 }];
  const buckets = [{ start: "2026-12-31T00:00:00Z", requests: 2, successful: 2, failed: 0, spend: 1, tokens: 5, promptTokens: 3, completionTokens: 2, cacheReadTokens: 0 }];
  assert.equal(resolveOverviewSeries({ daily, buckets, bucketComplete: true })[0].requests, 2);
  assert.equal(resolveOverviewSeries({ daily, buckets: null }).length, 1);
  assert.equal(resolveOverviewSeries({ daily, buckets: [], bucketComplete: true }), daily);
  assert.equal(resolveOverviewSeries({ daily, buckets, bucketComplete: false }), daily);
  assert.equal(resolveOverviewSeries({ daily, buckets: [{ ...buckets[0], requests: 0, successful: 0 }], bucketComplete: true }), daily);
});

test("bucketQueryKey and selectBucketState drop points from a previous query", () => {
  const spec = bucketSpecForRange("24h", Date.parse("2026-12-31T15:00:00Z"))!;
  const key = bucketQueryKey({ ...spec, model: "m1" });
  assert.notEqual(key, bucketQueryKey({ ...spec, model: "m2" }));
  assert.notEqual(key, bucketQueryKey({ ...spec, model: undefined }));
  const buckets = [{
    start: "2026-12-31T00:00:00Z", requests: 1, successful: 1, failed: 0, spend: 0,
    tokens: 1, promptTokens: 1, completionTokens: 0, cacheReadTokens: 0,
  }];
  const state = { key, points: buckets, complete: true };
  assert.equal(selectBucketState(state, key).points.length, 1);
  assert.deepEqual(selectBucketState(state, key + "|changed").points, []);
  assert.equal(selectBucketState(state, key + "|changed").complete, true);
  assert.deepEqual(selectBucketState(null, key).points, []);
});

test("bucketStateFromResponse disables truncated or incomplete bucket series", () => {
  const daily = [{ date: "2026-12-31", requests: 1, successful: 1, failed: 0, cached: 0, spend: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, p50: 0, p99: 0 }];
  const buckets = [{
    start: "2026-12-31T00:00:00Z", requests: 2, successful: 2, failed: 0, spend: 0,
    tokens: 2, promptTokens: 2, completionTokens: 0, cacheReadTokens: 0,
  }];
  const base = {
    start: "2026-12-31T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 60,
    buckets, totals: { requests: 2, successful: 2, failed: 0, spend: 0, tokens: 2 },
    complete: true, pagesFetched: 1, truncated: false,
  };
  assert.equal(bucketStateFromResponse("k", base).complete, true);
  assert.equal(bucketStateFromResponse("k", { ...base, complete: false }).complete, false);
  const truncated = bucketStateFromResponse("k", { ...base, truncated: true });
  assert.equal(truncated.complete, false);
  assert.equal(resolveOverviewSeries({ daily, buckets: truncated.points, bucketComplete: truncated.complete }), daily);
});

test("chartDateKind distinguishes daily, same-day hourly, and multi-day points", () => {
  assert.equal(chartDateKind(["2026-12-30", "2026-12-31"]), "daily");
  assert.equal(chartDateKind(["2026-12-31T00:00:00Z", "2026-12-31T06:00:00Z"]), "hourly");
  assert.equal(chartDateKind(["2026-12-24T00:00:00Z", "2026-12-25T00:00:00Z"]), "multi-day");
  assert.equal(chartDateKind([]), "daily");
});

test("chartTickIndexes spreads ticks across long series", () => {
  assert.deepEqual(chartTickIndexes(32), [0, 8, 16, 23, 31]);
  assert.deepEqual(chartTickIndexes(24), [0, 6, 12, 17, 23]);
  assert.deepEqual(chartTickIndexes(32, 3), [0, 16, 31]);
  assert.deepEqual(chartTickIndexes(3), [0, 1, 2]);
  assert.deepEqual(chartTickIndexes(2), [0, 1]);
  assert.deepEqual(chartTickIndexes(1), [0]);
});

test("topModelsByRequests takes top 6 and folds the rest into Other", () => {
  const daily = [aggregate("2026-12-31", {
    m1: [10, 9, 1], m2: [8, 8, 0], m3: [7, 7, 0], m4: [6, 6, 0],
    m5: [5, 5, 0], m6: [4, 4, 0], m7: [3, 3, 0], m8: [2, 2, 0],
  })];
  const rows = topModelsByRequests({ daily, model: "all", totals: metrics(45, 44, 1) });
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.map((row) => row.name), ["m1", "m2", "m3", "m4", "m5", "m6", "Other"]);
  assert.equal(rows[0].share, (10 / 45) * 100);
  assert.equal(rows[6].requests, 5);
  assert.equal(rows[6].successful, 5);
  assert.equal(rows[6].failed, 0);
  assert.equal(rows[6].isOther, true);
  assert.equal(rows[6].share, (5 / 45) * 100);
});

test("topModelsByRequests sorts ties by name and omits Other when within limit", () => {
  const daily = [aggregate("2026-12-31", { beta: [5, 5, 0], alpha: [5, 5, 0], gamma: [1, 1, 0] })];
  const rows = topModelsByRequests({ daily, model: "all", totals: metrics(11, 11, 0), limit: 2 });
  assert.deepEqual(rows.map((row) => row.name), ["alpha", "beta", "Other"]);
  assert.equal(rows[2].requests, 1);
  const all = topModelsByRequests({ daily, model: "all", totals: metrics(11, 11, 0) });
  assert.deepEqual(all.map((row) => row.name), ["alpha", "beta", "gamma"]);
  assert.equal(all.some((row) => row.isOther), false);
});

test("sortTopModelRows keeps Other last while sorting models by requests", () => {
  const rows = [
    { name: "m6", requests: 4, successful: 4, failed: 0, share: 8.9, isOther: false },
    { name: "Other", requests: 5, successful: 5, failed: 0, share: 11.1, isOther: true },
    { name: "m2", requests: 8, successful: 8, failed: 0, share: 17.8, isOther: false },
  ];
  assert.deepEqual(sortTopModelRows(rows).map((row) => row.name), ["m2", "m6", "Other"]);
});

test("topModelsByRequests returns single filtered row or empty result", () => {
  const daily = [aggregate("2026-12-31", { m1: [10, 9, 1] })];
  assert.deepEqual(topModelsByRequests({ daily, model: "m1", totals: metrics(10, 9, 1) }), [{
    name: "m1", requests: 10, successful: 9, failed: 1, share: 100, isOther: false,
  }]);
  assert.deepEqual(topModelsByRequests({ daily, model: "m1", totals: metrics(0, 0, 0) }), []);
  assert.deepEqual(topModelsByRequests({ daily: [aggregate("2026-12-31", {})], model: "all", totals: metrics(0, 0, 0) }), []);
});

test("resolveLogsPage clamps an empty out-of-range page back to a valid page", () => {
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 3, rowCount: 0, total: 40, totalPages: 2, pageSize: 25 }), 2);
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 3, rowCount: 0, total: 40, totalPages: 1, pageSize: 25 }), 1);
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 3, rowCount: 0, total: 100, totalPages: 3, pageSize: 25 }), 1);
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 3, rowCount: 0, total: 0, totalPages: 1, pageSize: 25 }), 3);
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 2, rowCount: 5, total: 40, totalPages: 2, pageSize: 25 }), 2);
  assert.equal(resolveLogsPage({ requestedPage: 2, resultPage: 2, rowCount: 25, total: 40, totalPages: 2, pageSize: 25 }), 2);
});

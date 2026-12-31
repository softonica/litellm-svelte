import { test } from "node:test";
import assert from "node:assert/strict";
import { hasLogsFilters, logsPanelState, logsQueryKey, maskKeyId, overviewUsageState, resolveLogsPage, toDailyPoints } from "../src/lib/overview.ts";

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

test("resolveLogsPage clamps an empty out-of-range page back to a valid page", () => {
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 3, rowCount: 0, total: 40, totalPages: 2, pageSize: 25 }), 2);
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 3, rowCount: 0, total: 40, totalPages: 1, pageSize: 25 }), 1);
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 3, rowCount: 0, total: 100, totalPages: 3, pageSize: 25 }), 1);
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 3, rowCount: 0, total: 0, totalPages: 1, pageSize: 25 }), 3);
  assert.equal(resolveLogsPage({ requestedPage: 3, resultPage: 2, rowCount: 5, total: 40, totalPages: 2, pageSize: 25 }), 2);
  assert.equal(resolveLogsPage({ requestedPage: 2, resultPage: 2, rowCount: 25, total: 40, totalPages: 2, pageSize: 25 }), 2);
});

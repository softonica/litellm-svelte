import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dailyFromLogs,
  filterByPeriod,
  filterDailyRange,
  filterPreviousDailyRange,
  metricValue,
  rangeHours,
  rangeWindowMs,
  rollupBreakdown,
  summarize,
  summarizeDailyMetrics,
} from "../src/lib/analytics.ts";
import type { DailyAggregate, DailyMetrics, RequestLog } from "../src/types.ts";

const now = Date.UTC(2026, 11, 31, 12, 0, 0);

const logAt = (id: string, ms: number, cached = false): RequestLog => ({
  id,
  requestId: id,
  timestamp: new Date(ms).toISOString(),
  model: "m",
  provider: "p",
  project: "proj",
  team: "t",
  keyAlias: "k",
  keyId: "k",
  environment: "Production",
  status: "success",
  httpStatus: 200,
  promptTokens: 1,
  completionTokens: 1,
  totalTokens: 2,
  cost: 0,
  latencyMs: 10,
  ttftMs: 1,
  cached,
  endUser: "u",
  callType: "acompletion",
  sessionId: "s",
  metadata: {},
});

test("range helpers", () => {
  assert.equal(rangeHours("12h"), 12);
  assert.equal(rangeHours("24h"), 24);
  assert.equal(rangeHours("30d"), 720);
  assert.equal(rangeWindowMs("12h"), 12 * 3600000);
});

test("filterByPeriod 12h current and previous windows", () => {
  const base = Date.now();
  const logs = [
    logAt("cur", base - 3600000),
    logAt("prev", base - 13 * 3600000),
    logAt("old", base - 25 * 3600000),
  ];
  assert.deepEqual(filterByPeriod(logs, "12h", false).map((log) => log.id), ["cur"]);
  assert.deepEqual(filterByPeriod(logs, "12h", true).map((log) => log.id), ["prev"]);
});

test("dailyFromLogs buckets logs by UTC day", () => {
  const logs = [logAt("a", now - 3600000, true), logAt("b", now - 3600000)];
  const points = dailyFromLogs(logs, 2, now);
  assert.equal(points.length, 2);
  assert.equal(points[1].requests, 2);
  assert.equal(points[1].cached, 1);
  assert.equal(points[0].requests, 0);
});

test("summarize computes request totals and error rate", () => {
  const logs = [
    { ...logAt("a", now - 3600000, true), status: "error" as const, cost: 0.5 },
    logAt("b", now - 3600000),
  ];
  const stats = summarize(logs);
  assert.equal(stats.requests, 2);
  assert.equal(stats.failed, 1);
  assert.equal(stats.cached, 1);
  assert.equal(stats.errorRate, 50);
  assert.equal(stats.spend, 0.5);
});

const m = (overrides: Partial<DailyMetrics> = {}): DailyMetrics => ({
  spend: 0, requests: 0, successful: 0, failed: 0, tokens: 0, promptTokens: 0, completionTokens: 0,
  cacheReadTokens: 0, cacheCreationTokens: 0, responseTimeMs: 0, timedRequests: 0, ...overrides,
});
const day = (
  date: string,
  metrics: DailyMetrics,
  providers: DailyAggregate["breakdown"]["providers"] = {},
  modelGroups: DailyAggregate["breakdown"]["modelGroups"] = {},
): DailyAggregate => ({
  date, metrics,
  breakdown: { models: {}, modelGroups, providers, apiKeys: {} },
});

test("filterDailyRange keeps only dates in the selected window without padding", () => {
  const now = Date.UTC(2026, 11, 31, 12, 0, 0);
  const daily = [
    day("2026-12-31", m({ requests: 1 })),
    day("2026-12-30", m({ requests: 1 })),
    day("2026-12-01", m({ requests: 1 })),
    day("2026-11-20", m({ requests: 1 })),
  ];
  assert.deepEqual(filterDailyRange(daily, "24h", now).map((d) => d.date), ["2026-12-31"]);
  assert.deepEqual(filterDailyRange(daily, "12h", now).map((d) => d.date), ["2026-12-31"]);
  assert.deepEqual(filterDailyRange(daily, "7d", now).map((d) => d.date), ["2026-12-30", "2026-12-31"]);
  assert.deepEqual(filterDailyRange(daily, "30d", now).map((d) => d.date), ["2026-12-01", "2026-12-30", "2026-12-31"]);
});

test("filterPreviousDailyRange returns the prior window without padding", () => {
  const now = Date.UTC(2026, 11, 31, 12, 0, 0);
  const daily = [
    day("2026-12-31", m({ requests: 1 })),
    day("2026-12-24", m({ requests: 1 })),
    day("2026-12-23", m({ requests: 1 })),
    day("2026-12-16", m({ requests: 1 })),
    day("2026-12-15", m({ requests: 1 })),
    day("2026-12-30", m({ requests: 1 })),
  ];
  assert.deepEqual(filterPreviousDailyRange(daily, "24h", now).map((d) => d.date), ["2026-12-30"]);
  assert.deepEqual(filterPreviousDailyRange(daily, "7d", now).map((d) => d.date), ["2026-12-16", "2026-12-23"]);
});

test("summarizeDailyMetrics sums all metric fields", () => {
  const total = summarizeDailyMetrics([
    { metrics: m({ spend: 1.5, requests: 3, successful: 2, failed: 1, tokens: 100, promptTokens: 70, completionTokens: 30, cacheReadTokens: 20, cacheCreationTokens: 5, responseTimeMs: 400, timedRequests: 2 }) },
    { metrics: m({ spend: 0.5, requests: 1, successful: 1, tokens: 50 }) },
  ]);
  assert.equal(total.spend, 2);
  assert.equal(total.requests, 4);
  assert.equal(total.failed, 1);
  assert.equal(total.tokens, 150);
  assert.equal(total.cacheReadTokens, 20);
  assert.equal(total.responseTimeMs, 400);
  assert.equal(total.timedRequests, 2);
});

test("rollupBreakdown aggregates across days and preserves key metadata", () => {
  const daily = [
    day("2026-12-30", m(), { openai: { metrics: m({ spend: 1, requests: 2 }) } }),
    day("2026-12-31", m(), { openai: { metrics: m({ spend: 2, requests: 3 }) } }),
  ];
  daily[0].breakdown.apiKeys = { "hash-123456789": { metrics: m({ spend: 1, requests: 2 }), keyAlias: "team-key", keyExists: true } };
  daily[1].breakdown.apiKeys = { "hash-123456789": { metrics: m({ spend: 2, requests: 3 }) } };
  const providers = rollupBreakdown(daily, "providers");
  assert.equal(providers[0].name, "openai");
  assert.equal(providers[0].metrics.spend, 3);
  assert.equal(providers[0].metrics.requests, 5);
  const keys = rollupBreakdown(daily, "apiKeys");
  assert.equal(keys[0].keyAlias, "team-key");
  assert.equal(keys[0].metrics.requests, 5);
  assert.equal(metricValue(m({ spend: 4, tokens: 9, requests: 2 }), "spend"), 4);
  assert.equal(metricValue(m({ spend: 4, tokens: 9, requests: 2 }), "tokens"), 9);
  assert.equal(metricValue(m({ spend: 4, tokens: 9, requests: 2 }), "requests"), 2);
});

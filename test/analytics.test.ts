import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dailyFromLogs,
  filterByPeriod,
  rangeHours,
  rangeWindowMs,
  summarize,
} from "../src/lib/analytics.ts";
import type { RequestLog } from "../src/types.ts";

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
  const logs = [
    logAt("cur", now - 3600000),
    logAt("prev", now - 13 * 3600000),
    logAt("old", now - 25 * 3600000),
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

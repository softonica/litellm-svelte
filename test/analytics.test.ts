import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filterByPeriod,
  hourlyFromLogs,
  logsQueryWindow,
  needsRangeLogs,
  rangeHours,
  rangeWindowMs,
  resolveInitialRange,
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
  assert.equal(rangeHours("30d"), 720);
  assert.equal(rangeWindowMs("12h"), 12 * 3600000);
  assert.deepEqual(logsQueryWindow("12h", now), {
    start: "2026-12-30 12:00:00",
    end: "2026-12-31 12:00:00",
  });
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

test("hourlyFromLogs 12 buckets sums requests and cache hits", () => {
  const logs = [logAt("a", now - 3600000, true), logAt("b", now - 7200000)];
  const points = hourlyFromLogs(logs, now, 12);
  assert.equal(points.length, 12);
  assert.equal(points.reduce((sum, point) => sum + point.requests, 0), 2);
  assert.equal(points.reduce((sum, point) => sum + point.cached, 0), 1);
});

test("hourlyFromLogs returns zeroed buckets for empty logs", () => {
  const points = hourlyFromLogs([], now, 12);
  assert.equal(points.length, 12);
  assert.equal(points.every((point) => point.requests === 0 && point.failed === 0 && point.cached === 0), true);
});

test("resolveInitialRange migration", () => {
  assert.equal(resolveInitialRange("30d", false), "12h");
  assert.equal(resolveInitialRange("30d", true), "30d");
  assert.equal(resolveInitialRange("24h", true), "24h");
  assert.equal(resolveInitialRange("bogus", true), "12h");
  assert.equal(resolveInitialRange(null, true), "12h");
});

test("needsRangeLogs routing rule", () => {
  assert.equal(needsRangeLogs("overview", "12h", "all"), true);
  assert.equal(needsRangeLogs("overview", "24h", "all"), true);
  assert.equal(needsRangeLogs("overview", "7d", "all"), false);
  assert.equal(needsRangeLogs("overview", "30d", "proj"), true);
  assert.equal(needsRangeLogs("logs", "7d", "all"), true);
  assert.equal(needsRangeLogs("keys", "30d", "all"), true);
});

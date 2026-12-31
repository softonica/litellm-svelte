import { test } from "node:test";
import assert from "node:assert/strict";
import { logsPanelState, maskKeyId, overviewUsageState } from "../src/lib/overview.ts";

test("maskKeyId keeps short ids and masks long hashes", () => {
  assert.equal(maskKeyId("short-key"), "short-key");
  assert.equal(maskKeyId("84f85d84e300acc0883add3a0b1368dc"), "84f85d84…");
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

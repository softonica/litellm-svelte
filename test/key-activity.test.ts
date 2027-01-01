import { test } from "node:test";
import assert from "node:assert/strict";
import { activityErrorKind, activityWindow } from "../src/lib/keyActivity.ts";

const at = Date.parse("2027-01-01T12:00:00Z");

test("activityWindow maps ranges to inclusive UTC dates", () => {
  assert.deepEqual(activityWindow("24h", at), { startDate: "2027-01-01", endDate: "2027-01-01" });
  assert.deepEqual(activityWindow("7d", at), { startDate: "2026-12-26", endDate: "2027-01-01" });
  assert.deepEqual(activityWindow("30d", at), { startDate: "2026-12-03", endDate: "2027-01-01" });
});

test("activityWindow treats 12h as today only", () => {
  assert.deepEqual(activityWindow("12h", at), { startDate: "2027-01-01", endDate: "2027-01-01" });
});

test("activityWindow subtracts whole UTC days across a month boundary", () => {
  assert.deepEqual(activityWindow("7d", Date.parse("2027-03-01T00:00:00Z")), { startDate: "2027-02-23", endDate: "2027-03-01" });
  assert.deepEqual(activityWindow("30d", Date.parse("2027-03-01T00:00:00Z")), { startDate: "2027-01-31", endDate: "2027-03-01" });
});

test("activityErrorKind classifies 403 and 404", () => {
  assert.equal(activityErrorKind(403), "forbidden");
  assert.equal(activityErrorKind(404), "not-found");
  assert.equal(activityErrorKind(500), "other");
});

test("activityErrorKind maps a missing or unrelated status to other", () => {
  assert.equal(activityErrorKind(undefined), "other");
  assert.equal(activityErrorKind(401), "other");
  assert.equal(activityErrorKind(0), "other");
});

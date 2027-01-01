import { test } from "node:test";
import assert from "node:assert/strict";
import { keysPath, readKeysQuery } from "../src/lib/keyUrl.ts";

test("readKeysQuery parses key, tab and filters with defaults", () => {
  assert.deepEqual(readKeysQuery(new URLSearchParams("")), { key: null, tab: "overview", q: "", status: "all", env: "all" });
  assert.deepEqual(readKeysQuery(new URLSearchParams("key=tok-1&tab=activity&q=pay&status=blocked&env=Staging")), { key: "tok-1", tab: "activity", q: "pay", status: "blocked", env: "Staging" });
  assert.equal(readKeysQuery(new URLSearchParams("tab=bogus")).tab, "overview");
});

test("keysPath omits defaults and preserves filters", () => {
  assert.equal(keysPath({}), "/keys");
  assert.equal(keysPath({ key: "tok-1", tab: "overview" }), "/keys?key=tok-1");
  assert.equal(keysPath({ key: "tok-1", tab: "settings" }), "/keys?key=tok-1&tab=settings");
  assert.equal(keysPath({ q: "a b", status: "active" }), "/keys?q=a+b&status=active");
  assert.equal(keysPath({ status: "all", env: "all", q: "" }), "/keys");
});

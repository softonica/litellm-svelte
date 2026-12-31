# Connection & Logs Performance Optimization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the dashboard connect immediately with core data, add a default 12h range, load logs lazily per range, and cut `/spend/logs/v2` payload by ~90% with a local metadata-trim sidecar.

**Architecture:** Split `loadLiveData` into `loadCoreData` + `fetchLogs`/`fetchRecentLogs`; store tracks core, recent logs, and range logs separately; Overview uses daily aggregates for 7d/30d and range logs for 12h/24h; a localhost Python sidecar trims non-primitive `metadata` from spend-log list responses behind an nginx location snippet.

**Tech Stack:** SvelteKit + Svelte 5 runes, TypeScript, Tailwind 4, Node 26 built-in test runner + esbuild bundling, Python 3 stdlib, nginx/systemd ops files.

**Spec:** `docs/superpowers/specs/2026-12-31-connection-performance-optimization-design.md`

## Addendum: revised direction (default UI parity)

The owner changed direction mid-implementation to **follow the default LiteLLM UI log logic to stay light**. The final implementation supersedes the lazy full-range log-loading parts of Tasks 1–4 and 6:

- **Task 1:** Range helpers remain; obsolete lazy-log helpers/tests (`needsRangeLogs`, `logsQueryWindow`, `hourlyFromLogs`, `mergeDailyFromLogs`, `resolveInitialRange`) were removed.
- **Task 2:** `fetchLogs` / `loadLiveData` / `LogFetchResult` were replaced by server-side `fetchLogsPage` (page_size 25 default, server filters/sort/search, capped flag). `fetchRecentLogs` defaults to 50 rows; `loadCoreData` still never fetches spend logs.
- **Task 3:** The store no longer has `ensureRangeLogs`, `logsLoading`, `logsError`, `logsRange`, `logsTruncated`, or `logTotal` usage. It holds `recentLogs` + `ensureRecentLogs` only; `range` defaults to `7d`, `logsRange` to `24h`, with no 12h migration.
- **Task 4:** Overview charts/KPIs use daily aggregates, Request volume uses `TrafficChart mode="status"` (success/failed), and the Latency card was removed. Logs page uses server-side pagination with retry/page controls and no bulk loading. Layout has no log-loading banners; Header/CommandPalette/Keys/Layout derive log-derived data from recent logs.
- **Task 5:** The metadata trim sidecar and ops files remain unchanged.
- **Task 6:** Verified in the worktree: `npm test` (7 passing), `npm run check` (0 errors/0 warnings), `npm run build` (success), plus a bounded Playwright smoke test (fresh connect shell <1s, one recent-logs request `page_size=50`, Logs page `page_size=25` with server-side filter/sort/pagination params, no console errors). Services were stopped after the smoke test.

## Global Constraints

- Work only in the isolated worktree; do not modify `/opt/litellm/frontend-svelte` main checkout, host nginx, or systemd units, and do not deploy live during this branch.
- Ops deliverables live in `ops/` in the repo; host activation (`/opt/litellm/log-trim-proxy.py`, systemd, nginx) is documented and deferred until merge/deploy.
- Svelte 5 runes, Tailwind 4, existing tokens/classes; no page redesign beyond loading/error states and the 12h option.
- No new npm dependencies or test framework: use Node `node --test` + existing transitive `esbuild` bundling script, and Python `unittest`.
- `npm run check` must stay 0 errors / 0 warnings; `npm run build` must pass.
- Never print/log API keys, Authorization headers, request/response bodies, or PII. Sidecar logs only method/path/status.
- Streaming endpoints (`/v1/chat/completions`) must stay untouched; sidecar only handles `/spend/logs/` list endpoints.

## Review Focus

1. Existing browser storage has `litellm-range` = `30d` or `24h` → one-time migration must land on `12h`; an explicit selection after migration must persist across reloads.
2. Range switch while an older log request is in flight → stale response must not overwrite the newer range; concurrent `ensureRangeLogs` calls must deduplicate.
3. `/spend/logs/v2` returns empty data, `total_pages: 0`, non-JSON, HTTP error, or sidecar is down → core shell must stay usable with error + retry; trim proxy must pass errors through.
4. Zero-request buckets / truncated 10,000-row logs → charts must not produce NaN or divide by zero; UI must show the truncation note.
5. Metadata trimming must preserve primitive metadata used by UI (`status`, `status_code`, `key_alias`, `provider`, `project`, `project_id`, `user_api_key_project`, `team_alias`, `environment`, `time_to_first_token`, `error`, `exception`, `trace_id`) and leave detail/other endpoints untouched.

---

### Task 1: Test runner + 12h range model & pure helpers

**Files:**
- Create: `scripts/run-tests.mjs`
- Create: `test/analytics.test.ts`
- Modify: `package.json` (add `"test": "node scripts/run-tests.mjs"`)
- Modify: `src/types.ts`
- Modify: `src/lib/analytics.ts`

**Interfaces:**
- Consumes: `RangeKey`, `PageKey`, `RequestLog`, `DailyPoint` from `src/types.ts`.
- Produces:
  - `rangeHours(range: RangeKey): number` — 12h→12, 24h→24, 7d→168, 30d→720.
  - `rangeWindowMs(range: RangeKey): number` — `rangeHours(range) * 3600000`.
  - `logsQueryWindow(range: RangeKey, now?: number): { start: string; end: string }` — UTC `YYYY-MM-DD HH:MM:SS`; start = now − 2×rangeWindowMs, end = now.
  - `resolveInitialRange(saved: unknown, migrated: boolean): RangeKey` — `!migrated` → `'12h'`; else valid saved → saved; else `'12h'`.
  - `needsRangeLogs(page: PageKey, range: RangeKey, project: string): boolean` — `page !== 'overview' || range === '12h' || range === '24h' || project !== 'all'`.
  - `filterByPeriod(logs, range, previous?)` handles 12h (current `[now−12h, now)`, previous `[now−24h, now−12h)`).
  - `hourlyFromLogs(logs, endTime = Date.now(), hours = 24): DailyPoint[]` — builds `hours` buckets; 12h passes `12`.

- [ ] **Step 1: Add test runner script and failing tests**

`scripts/run-tests.mjs` discovers `test/*.test.ts`, bundles each with `esbuild.build({ bundle: true, format: 'esm', platform: 'node', outfile })` into a temp directory, runs `node --test` on the bundled files, removes the temp directory, and exits with the child status. Add `"test": "node scripts/run-tests.mjs"` to `package.json`.

`test/analytics.test.ts` asserts:
```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filterByPeriod, hourlyFromLogs, logsQueryWindow, needsRangeLogs,
  rangeHours, rangeWindowMs, resolveInitialRange,
} from "../src/lib/analytics.ts";
import type { RequestLog, RangeKey } from "../src/types.ts";

const now = Date.UTC(2026, 11, 31, 12, 0, 0);
const logAt = (id: string, ms: number, cached = false): RequestLog => ({
  id, requestId: id, timestamp: new Date(ms).toISOString(), model: "m", provider: "p",
  project: "proj", team: "t", keyAlias: "k", keyId: "k", environment: "Production",
  status: "success", httpStatus: 200, promptTokens: 1, completionTokens: 1,
  totalTokens: 2, cost: 0, latencyMs: 10, ttftMs: 1, cached, endUser: "u",
  callType: "acompletion", sessionId: "s", metadata: {},
});

test("range helpers", () => {
  assert.equal(rangeHours("12h"), 12);
  assert.equal(rangeHours("30d"), 720);
  assert.equal(rangeWindowMs("12h"), 12 * 3600000);
  assert.deepEqual(logsQueryWindow("12h", now), {
    start: "2026-12-30 12:00:00", end: "2026-12-31 12:00:00",
  });
});

test("filterByPeriod 12h current and previous windows", () => {
  const logs = [
    logAt("cur", now - 3600000), logAt("prev", now - 13 * 3600000),
    logAt("old", now - 25 * 3600000),
  ];
  assert.deepEqual(filterByPeriod(logs, "12h", false).map((l) => l.id), ["cur"]);
  assert.deepEqual(filterByPeriod(logs, "12h", true).map((l) => l.id), ["prev"]);
});

test("hourlyFromLogs 12 buckets sums requests and cache hits", () => {
  const logs = [logAt("a", now - 3600000, true), logAt("b", now - 7200000)];
  const points = hourlyFromLogs(logs, now, 12);
  assert.equal(points.length, 12);
  assert.equal(points.reduce((s, p) => s + p.requests, 0), 2);
  assert.equal(points.reduce((s, p) => s + p.cached, 0), 1);
});

test("hourlyFromLogs returns zeroed buckets for empty logs", () => {
  const points = hourlyFromLogs([], now, 12);
  assert.equal(points.length, 12);
  assert.equal(points.every((p) => p.requests === 0 && p.failed === 0 && p.cached === 0), true);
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test` — Expected: FAIL (missing exports / `rangeHours` not defined or type strip error).

- [ ] **Step 3: Implement range helpers**

In `src/types.ts`: `export type RangeKey = '12h' | '24h' | '7d' | '30d';`.

In `src/lib/analytics.ts`:
- Add `rangeHours`, `rangeWindowMs`, `logsQueryWindow`, `resolveInitialRange`, `needsRangeLogs`.
- `rangeDays` returns 1 for `12h`/`24h`, 7/30 otherwise.
- `rangeStart` uses `rangeWindowMs(range)`.
- `filterByPeriod`: handle `12h`/`24h` by rolling window (current/previous); keep existing UTC day-aligned logic for `7d`/`30d`.
- `hourlyFromLogs(logs, endTime = Date.now(), hours = 24)`: loop `hours - 1 .. 0`; keep existing fields + `cached: stats.cached`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test` — Expected: PASS (all tests, 0 failures).

- [ ] **Step 5: Commit**

```bash
git add package.json scripts/run-tests.mjs test/analytics.test.ts src/types.ts src/lib/analytics.ts
git commit -m "feat: add 12h range helpers and test runner"
```

---

### Task 2: Split core data and log fetching in `litellm.ts`

**Files:**
- Create: `test/litellm-data.test.ts`
- Modify: `src/lib/litellm.ts`
- Modify: `src/types.ts` (add `LogFetchResult`)

**Interfaces:**
- Consumes: `rangeWindowMs`, `logsQueryWindow` (or format helper) from `src/lib/analytics.ts`; `RangeKey` from `src/types.ts`.
- Produces:
  - `loadCoreData(config: ConnectionConfig): Promise<DashboardData>` — readiness first, then 14 non-log endpoints in parallel; never calls `/spend/logs/v2`; returns `logs: []`.
  - `fetchLogs(config: ConnectionConfig, range: RangeKey, options?: { now?: number; maxPages?: number; pageSize?: number }): Promise<LogFetchResult>` where `LogFetchResult = { logs: RequestLog[]; total: number; pagesFetched: number; truncated: boolean }`.
  - `fetchRecentLogs(config: ConnectionConfig, limit = 200, now = Date.now()): Promise<RequestLog[]>` — page 1, page_size=limit, 60-day window.
  - `loadLiveData(config)` kept temporarily as wrapper `loadCoreData` + `fetchLogs(config, '30d').logs` for app compatibility until Task 3.

- [ ] **Step 1: Write failing tests**

`test/litellm-data.test.ts`:
```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchLogs, fetchRecentLogs, loadCoreData } from "../src/lib/litellm.ts";

(globalThis as any).window = {
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  location: { protocol: "http:" },
};
const config = { baseUrl: "http://proxy.test", apiKey: "test-key", rememberKey: false };
const row = (id: string) => ({
  request_id: id, startTime: "2026-12-31T10:00:00Z", endTime: "2026-12-31T10:00:01Z",
  model_group: "m", custom_llm_provider: "openai", status: "success", status_code: 200,
  prompt_tokens: 2, completion_tokens: 3, total_tokens: 5, spend: 0.001,
  cache_hit: "True", metadata: { provider: "OpenAI", key_alias: "k" },
});
const json = (body: unknown) => new Response(JSON.stringify(body), {
  status: 200, headers: { "content-type": "application/json" },
});

test("loadCoreData never fetches spend logs", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input); urls.push(url);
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
  assert.equal(urls.some((u) => u.includes("/spend/logs/v2")), false);
});

test("fetchLogs 12h queries 24h window and all pages", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input); urls.push(url);
    if (url.includes("page=1")) return json({ total: 2, total_pages: 2, data: [row("a")] });
    return json({ total: 2, total_pages: 2, data: [row("b")] });
  };
  const now = Date.UTC(2026, 11, 31, 12, 0, 0);
  const result = await fetchLogs(config, "12h", { now });
  assert.equal(result.logs.length, 2);
  assert.equal(result.total, 2);
  assert.equal(result.pagesFetched, 2);
  assert.equal(result.truncated, false);
  assert.equal(result.logs[0].cached, true);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /start_date=2026-12-30%2012%3A00%3A00/);
  assert.match(urls[0], /end_date=2026-12-31%2012%3A00%3A00/);
});

test("fetchLogs caps pages and reports truncation", async () => {
  globalThis.fetch = async (input) => {
    const url = String(input);
    return json({ total: 12000, total_pages: 12, data: [row(url.includes("page=1") ? "a" : "b")] });
  };
  const result = await fetchLogs(config, "30d", { maxPages: 10 });
  assert.equal(result.pagesFetched, 10);
  assert.equal(result.truncated, true);
  assert.equal(result.logs.length, 10);
});

test("fetchRecentLogs requests one 200-row page", async () => {
  let called = "";
  globalThis.fetch = async (input) => { called = String(input); return json({ data: [row("r")] }); };
  const logs = await fetchRecentLogs(config);
  assert.equal(logs.length, 1);
  assert.match(called, /page=1/);
  assert.match(called, /page_size=200/);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test` — Expected: FAIL (missing exports `loadCoreData`/`fetchLogs`/`fetchRecentLogs`).

- [ ] **Step 3: Implement split data layer**

In `src/types.ts` add:
```ts
export interface LogFetchResult {
  logs: RequestLog[];
  total: number;
  pagesFetched: number;
  truncated: boolean;
}
```

In `src/lib/litellm.ts`:
- Add `toSqlUtc(date: Date)` → `date.toISOString().slice(0, 19).replace('T', ' ')`.
- `fetchLogs`: compute `logsQueryWindow(range, now)`; encode dates; page 1 with `page_size` (default 1000), then pages `2..min(total_pages, maxPages)` parallel via `Promise.allSettled`; normalize rows with existing `normalizeLog`; sort by `timestamp` descending; return `{ logs, total, pagesFetched, truncated: totalPages > maxPages }`.
- `fetchRecentLogs`: 60-day window (`startDate = isoDate(now - 59d) 00:00:00`, `endDate = isoDate(now) 23:59:59`), `page=1&page_size=${limit}`, normalize and sort descending.
- `loadCoreData`: move current `loadLiveData` body minus logs request/log normalization; call `/health/readiness` first sequentially, then the 14 non-log requests; return `logs: []`, omit/replace `logTotal` from logs (leave `undefined`).
- Keep `loadLiveData` wrapper using `loadCoreData` + `fetchLogs(config, '30d')` until Task 3 switches app.
- Do not change existing endpoint paths, query params, normalization, or `partialErrors` semantics.

- [ ] **Step 4: Run tests and check**

Run: `npm test && npm run check` — Expected: PASS; check 0 errors/0 warnings.

- [ ] **Step 5: Commit**

```bash
git add test/litellm-data.test.ts src/lib/litellm.ts src/types.ts
git commit -m "feat: split core data and range-scoped log fetching"
```

---

### Task 3: Progressive connect, lazy log store, 12h default migration

**Files:**
- Modify: `src/lib/app.svelte.ts`

**Interfaces:**
- Consumes: `loadCoreData`, `fetchLogs`, `fetchRecentLogs`, `LogFetchResult` from Tasks 1–2; `resolveInitialRange`, `needsRangeLogs` from `src/lib/analytics.ts`.
- Produces:
  - Store fields: `recentLogs: RequestLog[]`, `logsLoading: boolean`, `logsError: string`, `logsRange: RangeKey | null`, `logsTruncated: boolean`, `recentLogsLoading: boolean`.
  - `ensureRangeLogs(range: RangeKey, force = false): Promise<void>` — dedupes in-flight, ignores stale responses, sets `app.data.logs`, `app.logsRange`, `app.data.logTotal`, `app.logsTruncated`.
  - `ensureRecentLogs(force = false): Promise<void>` — loads latest 200 once, dedupes/stale-guards.
  - `connect(config)` resolves after core; starts recent + range logs (12h/24h) in background.
  - `refreshLive(announce)` refreshes core and recent logs; refreshes loaded range logs too without blocking shell on logs.

- [ ] **Step 1: Implement store changes**

In `src/lib/app.svelte.ts`:
- `initialRange()`:
```ts
function initialRange(): RangeKey {
  const migrated = readStorage<boolean>("litellm-range-default-12h", false);
  const saved = readStorage<unknown>("litellm-range", null);
  const range = resolveInitialRange(saved, migrated);
  if (!migrated) writeStorage("litellm-range-default-12h", true);
  return range;
}
```
- Add state fields above to `AppStore` + initializer defaults (`recentLogs: []`, `logsLoading: false`, `logsError: ""`, `logsRange: null`, `logsTruncated: false`, `recentLogsLoading: false`).
- Add sequence/dedupe variables: `let logsSeq = 0; let recentSeq = 0; let logsInFlight: { range: RangeKey; promise: Promise<void> } | null = null; let recentInFlight: Promise<void> | null = null;`.
- `ensureRangeLogs(range, force = false)`:
  - Return if `!app.connected`; if `!force && app.logsRange === range` return; if `logsInFlight?.range === range` return that promise.
  - `const seq = ++logsSeq; app.logsLoading = true; app.logsError = "";`
  - `const promise = fetchLogs(app.connectionConfig, range).then(result => { if (seq !== logsSeq) return; app.data = { ...app.data, logs: result.logs, logTotal: result.total }; app.logsRange = range; app.logsTruncated = result.truncated; }).catch(error => { if (seq === logsSeq) app.logsError = error instanceof Error ? error.message : "Unable to load request logs"; }).finally(() => { if (seq === logsSeq) app.logsLoading = false; if (logsInFlight?.promise === promise) logsInFlight = null; });`
  - store `logsInFlight = { range, promise }`; return promise.
- `ensureRecentLogs(force = false)`: similar dedupe/seq; set `recentLogs`, `recentLogsLoading`.
- `connect(config)`:
  - Normalize; `app.loading = true`; `const core = await loadCoreData(normalized)`.
  - Set `app.data = core`, `app.connected = true`, `app.connectionConfig = normalized`, save storage, notify `${core.models.length} models · loading logs` (no key values).
  - In `finally` set `app.loading = false`.
  - After success (outside `await`): `void ensureRecentLogs(true); if (app.range === "12h" || app.range === "24h") void ensureRangeLogs(app.range, true);`
- `refreshLive(announce = true)`:
  - `app.loading = true`; `const core = await loadCoreData(app.connectionConfig)`; preserve currently loaded logs if `app.logsRange === app.range`: `app.data = { ...core, logs: app.data.logs, logTotal: app.data.logTotal }`; `app.connected = true`; notify as before (use logs count if loaded); `finally app.loading = false`.
  - After core, `void ensureRecentLogs(true); if (app.logsRange) void ensureRangeLogs(app.logsRange, true);` (do not await logs).
- `disconnect()` resets new fields (`recentLogs: []`, `logsLoading: false`, `logsError: ""`, `logsRange: null`, `logsTruncated: false`, `recentLogsLoading: false`), increments seqs.
- `resetWorkspace()` sets `app.range = "12h"` instead of `"30d"`.
- Update imports (`loadCoreData`, `fetchLogs`, `fetchRecentLogs`, `resolveInitialRange`); remove `loadLiveData` import.

- [ ] **Step 2: Type-check and verify**

Run: `npm run check` — Expected: 0 errors, 0 warnings. (App still renders existing pages; layout/routes wiring in Task 4.)

- [ ] **Step 3: Commit**

```bash
git add src/lib/app.svelte.ts
git commit -m "feat: progressive connect and lazy log loading store"
```

---

### Task 4: UI wiring — 12h selector, Overview/Logs loading, layout triggers

**Files:**
- Modify: `src/components/RangeSelect.svelte`
- Modify: `src/components/Overview.svelte`
- Modify: `src/components/Logs.svelte`
- Modify: `src/routes/+layout.svelte`
- Modify: `src/routes/+page.svelte`
- Modify: `src/routes/logs/+page.svelte`
- Modify: `src/routes/keys/+page.svelte`
- Modify: `src/routes/models/+page.svelte`

**Interfaces:**
- Consumes: store fields/functions from Task 3; `needsRangeLogs`, `hourlyFromLogs`, `rangeDays`, `filterByPeriod` from analytics.
- Produces: `Overview` props add `recentLogs: RequestLog[]`, `logsLoading: boolean`, `recentLogsLoading: boolean`, `logsError: string`, `logsTruncated: boolean`, `onRetryLogs: () => void`; `Logs` props add `logsLoading: boolean`, `logsError: string`, `logsTruncated: boolean`, `onRetryLogs: () => void`.

- [ ] **Step 1: RangeSelect**

Add first option: `["12h", "Last 12 hours"]` before `24h` in `options`.

- [ ] **Step 2: Layout triggers and indicators (`src/routes/+layout.svelte`)**

- Imports: `Loader2` from `@lucide/svelte`; `ensureRangeLogs`, `ensureRecentLogs` from app store; `needsRangeLogs` from analytics.
- `const projects = $derived(projectStatistics(filterByPeriod(app.logsRange === app.range ? app.data.logs : app.recentLogs, app.range)));`
- Add effect:
```ts
$effect(() => {
  if (!app.connected) return;
  const range = app.range;
  if (needsRangeLogs(pageKey, range, app.project)) ensureRangeLogs(range).catch(() => undefined);
  else if (!app.recentLogs.length && !app.recentLogsLoading) ensureRecentLogs().catch(() => undefined);
});
```
- Top progress bar condition: `{#if app.loading || app.logsLoading}`.
- Add log loading banner below header:
```svelte
{#if app.logsLoading}
  <div class="flex items-center gap-2 border-b divider bg-elevated px-4 py-1.5 text-px9 text-zinc-500">
    <Loader2 size={11} class="animate-spin" />Loading request logs for {app.range}…
  </div>
{/if}
{#if app.logsError && !app.logsLoading}
  <div class="flex items-center gap-2 border-b border-amber-400/10 bg-amber-400/[.035] px-4 py-1.5 text-px9 text-amber-200/80">
    <AlertTriangle size={11} />Request logs: {app.logsError}
    <button class="ml-auto underline" onclick={() => ensureRangeLogs(app.range, true)}>Retry</button>
  </div>
{/if}
```
- Deep-link effect searches `app.logsRange === app.range ? app.data.logs : app.recentLogs` (so it reruns when range logs arrive).
- Sidebar `logCount` and footer count use `app.data.logs.length || app.recentLogs.length`.

- [ ] **Step 3: Overview (`src/components/Overview.svelte` + `src/routes/+page.svelte`)**

In `src/routes/+page.svelte`:
```ts
const logsReady = $derived(app.logsRange === app.range);
const periodLogs = $derived(logsReady ? filterByPeriod(app.data.logs, app.range) : []);
const previousPeriodLogs = $derived(logsReady ? filterByPeriod(app.data.logs, app.range, true) : []);
const overviewLogs = $derived(periodLogs.filter(...same model/project filter...));
const previousOverviewLogs = $derived(previousPeriodLogs.filter(...));
const overviewRecentLogs = $derived(app.recentLogs.filter(...same model/project filter...));
```
Pass new props to `Overview`: `recentLogs={overviewRecentLogs}`, `logsLoading={app.logsLoading || !logsReady}`, `recentLogsLoading={app.recentLogsLoading}`, `logsError={app.logsError}`, `logsTruncated={app.logsTruncated}`, `onRetryLogs={() => ensureRangeLogs(app.range, true)}`.

In `Overview.svelte`:
- Add props and derive:
```ts
const rangeLogsRequired = $derived(range === "12h" || range === "24h" || project !== "all" || (model !== "all" && !modelDaily));
const tableLogs = $derived(rangeLogsRequired ? logs : recentLogs);
const tableLoading = $derived(rangeLogsRequired ? logsLoading : recentLogsLoading);
const tableError = $derived(rangeLogsRequired ? logsError : "");
const chartLoading = $derived(logsLoading && rangeLogsRequired);
```
- `series`: add `if (range === "12h") return hourlyFromLogs(logs, Date.now(), 12);` before `24h`.
- `previousSeries`: add `if (range === "12h") return hourlyFromLogs(previousLogs, Date.now() - 12 * 3600000, 12);`.
- Replace log-derived sources (`projects`, `previousProjects`, `models`, `errors`, `expensive`, `providerCosts`, `logStats`) to use `tableLogs` (and `previousProjects = projectStatistics(rangeLogsRequired ? previousLogs : [])`).
- Chart cards: when `chartLoading`, render centered spinner placeholder height `h-[232px]` instead of chart; when `tableError` in required range, show error text + Retry button.
- Table section: if `tableLoading` render placeholder `h-40` with spinner "Loading request logs…"; else if `tableError` render error + Retry; else existing tabs content. Footer left text: if `logsTruncated` show `latest 10,000 requests loaded` else existing.

- [ ] **Step 4: Logs page (`src/components/Logs.svelte` + `src/routes/logs/+page.svelte`)**

Route: derive guarded logs:
```ts
const logsReady = $derived(app.logsRange === app.range);
const periodLogs = $derived(logsReady ? filterByPeriod(app.data.logs, app.range) : []);
```
Pass `logsLoading={app.logsLoading || !logsReady}`, `logsError={app.logsError}`, `logsTruncated={app.logsTruncated}`, `onRetryLogs={() => ensureRangeLogs(app.range, true)}`.

`Logs.svelte`: add props; after FilterPanel, if `logsLoading` show `h-48` spinner "Loading request logs…"; else if `logsError` show error + Retry button; else existing table/EmptyState. Keep range selector active during loading. Add truncation note in footer line when `logsTruncated`.

- [ ] **Step 5: Keys/Models guarded logs**

In `routes/keys/+page.svelte` and `routes/models/+page.svelte`:
```ts
const logsReady = $derived(app.logsRange === app.range);
const budgetLogs = $derived(logsReady ? filterByPeriod(app.data.logs, app.range) : []);
// models: const periodLogs = ...
```
(Global layout banner shows loading.)

- [ ] **Step 6: Type-check**

Run: `npm run check` — Expected: 0 errors, 0 warnings.

- [ ] **Step 7: Commit**

```bash
git add src/components/RangeSelect.svelte src/components/Overview.svelte src/components/Logs.svelte src/routes/+layout.svelte src/routes/+page.svelte src/routes/logs/+page.svelte src/routes/keys/+page.svelte src/routes/models/+page.svelte
git commit -m "feat: add 12h default range and progressive log UI states"
```

---

### Task 5: Metadata trim sidecar + ops files

**Files:**
- Create: `ops/log-trim-proxy.py`
- Create: `ops/test_log_trim_proxy.py`
- Create: `ops/litellm-log-trim.service`
- Create: `ops/nginx-lane-spend-logs.conf`
- Create: `ops/README.md`

**Interfaces:**
- Consumes: nothing from frontend.
- Produces: `trim_metadata(row: dict) -> dict`, `trim_payload(payload) -> payload`, `should_trim_path(path: str) -> bool`, HTTP server `--host 127.0.0.1 --port 4001 --upstream http://127.0.0.1:4000`.

- [ ] **Step 1: Write failing Python tests**

`ops/test_log_trim_proxy.py` uses `unittest` and imports `log_trim_proxy` from same directory (add `sys.path.insert(0, os.path.dirname(__file__))`):
- `trim_metadata` keeps strings/numbers/bools/null, drops dict/list values, preserves other row keys, removes empty `metadata`.
- `should_trim_path` true for `/spend/logs/v2`, `/spend/logs/v2?page=1`, `/spend/logs/ui`; false for `/spend/logs/ui/req-1`, `/health/readiness`, `/v1/chat/completions`.
- Integration test: start stub upstream HTTPServer on `127.0.0.1:0` returning JSON `{data:[{request_id:"r", metadata:{status:"success", key_alias:"k", model_map_information:{big:"x"}, usage_object:{...}}}], total:1, total_pages:1}`; start trim proxy handler on another ephemeral port pointing to stub; GET `/spend/logs/v2` through proxy → status 200, `metadata` has only `status`/`key_alias`, no `model_map_information`/`usage_object`; GET `/health/readiness` through proxy → body unchanged; upstream 500 JSON passes through status/body unchanged.

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest ops/test_log_trim_proxy.py -v` — Expected: FAIL/ERROR (`ModuleNotFoundError: log_trim_proxy`).

- [ ] **Step 3: Implement sidecar**

`ops/log-trim-proxy.py`:
- `trim_metadata(row)` and `trim_payload(payload)` as tested (mutate/copy rows; only when payload is dict with list `data`).
- `should_trim_path(path)`: strip query via `urllib.parse.urlsplit(path).path`; return `path in {"/spend/logs/v2", "/spend/logs/ui"}`.
- `Handler(BaseHTTPRequestHandler)`: `protocol_version = "HTTP/1.1"`; `do_GET` (and pass-through methods `do_POST` etc. if needed) forward to `upstream + self.path` with `Authorization` from incoming header (never log it), `Accept: application/json`, `Accept-Encoding: identity`; timeout 30s. Use `urllib.request`; catch `HTTPError` to forward status/body; `URLError` → 502 `{"error":"upstream unavailable"}`. If 2xx, `should_trim_path`, content-type JSON → parse/trim/reserialize compact; otherwise pass body. Copy safe response headers (`Content-Type`, CORS headers like `Access-Control-Allow-*`), always set `Content-Length`; never log headers/body; log only `METHOD path_without_query status`.
- CLI argparse: `--host 127.0.0.1`, `--port 4001`, `--upstream http://127.0.0.1:4000`; `ThreadingHTTPServer`.
- `ops/litellm-log-trim.service`: systemd unit `ExecStart=/usr/bin/python3 /opt/litellm/log-trim-proxy.py --host 127.0.0.1 --port 4001 --upstream http://127.0.0.1:4000`, `Restart=always`, `NoNewPrivileges=true`, `ProtectSystem=full`.
- `ops/nginx-lane-spend-logs.conf`: `location ^~ /spend/logs/ { proxy_pass http://127.0.0.1:4001; ... }` snippet with headers/timeouts and note to insert before `location /`.
- `ops/README.md`: activation steps (backup nginx config, install script/unit, `nginx -t`, reload) and rollback; explicitly note host activation deferred during worktree branch.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python3 -m unittest ops/test_log_trim_proxy.py -v` — Expected: PASS (all tests).

- [ ] **Step 5: Commit**

```bash
git add ops/
git commit -m "feat: add spend-log metadata trim sidecar"
```

---

### Task 6: Verification & smoke tests

**Files:** none (verification only; fix findings if any).

- [ ] **Step 1: Run automated checks**

Run: `npm test && npm run check && npm run build` — Expected: tests pass, 0 errors/0 warnings, build succeeds.

- [ ] **Step 2: Verify sidecar payload reduction against live backend**

Start from worktree: `python3 ops/log-trim-proxy.py --port 4001 --upstream http://127.0.0.1:4000` in background. Using master key from `/opt/litellm/.env` (never print key), curl page 1 through `http://127.0.0.1:4001/spend/logs/v2?...&page=1&page_size=1000`; verify status 200, response < 2 MB (baseline 13.07 MB), JSON `data[0].metadata` has no `model_map_information`/nested objects, and primitive keys still present. Stop sidecar.

- [ ] **Step 3: Browser smoke test (isolated, no host changes)**

Start preview from worktree on `127.0.0.1:7073` (`npm run preview -- --port 7073 --host 127.0.0.1`) and a temporary forward proxy in `/tmp/opencode` on `127.0.0.1:4099` (reads master key from `/opt/litellm/.env`, routes `/spend/logs/` to sidecar 4001 and other paths to 4000, adds CORS, never prints key). Use Playwright MCP:
- Fresh storage + connect via 4099 → default range is `Last 12 hours`; shell renders before logs finish; 12 buckets appear; loading indicator clears; no app console errors.
- Old storage `litellm-range` = `30d` without migration flag → one-time migration to `12h`; explicit 24h/7d/30d selection persists after reload.
- 7d/30d Overview charts render from daily aggregates; tables use recent logs; Logs page triggers range logs lazily; hover tooltips work; no stale data after range switch.
- Simulate logs error (stop sidecar/forward proxy or mock 500 for `/spend/logs/v2`) → core shell stays, error banner with Retry appears; restore and retry loads logs.
- Verify log row normalized fields from trimmed response (status, key alias, provider, project, cached) still display.

Stop preview, forward proxy, and sidecar; remove temp files; ensure no host nginx/systemd/live deploy changes were made.

- [ ] **Step 4: Final review & ledger**

Run fresh review of branch diff against spec/plan; fix Critical/Important findings with tests; record ledger lines; commit final fixes if any. Do not merge or deploy; leave branch `feat/connection-performance-optimization` ready for owner review.

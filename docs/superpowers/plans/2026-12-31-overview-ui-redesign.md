# Overview UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Overview page around default LiteLLM `/ui/usage` and `/ui/logs/` logic so it never renders UI without data, and replace the old Overview log tables with a server-side Request logs panel.

**Architecture:** Parse `/user/daily/activity` results, totals, and breakdown maps into a new `DailyAggregate` shape without synthetic zero-filled days. `Overview.svelte` renders only data-backed sections (stat strip, stacked usage chart + top models, Spend by Provider, Top Virtual Keys) and embeds a compact server-side `OverviewLogs.svelte` panel using the existing `fetchLogsPage` API. Dead project filter UI is removed.

**Tech Stack:** SvelteKit + Svelte 5 runes, Tailwind CSS 4, TypeScript, existing Node test runner (`npm test` via esbuild), existing `fetchLogsPage`/`LogDrawer` components.

**Spec:** `docs/superpowers/specs/2026-12-31-overview-ui-redesign-design.md`

## Global Constraints

- UI/frontend only: no backend, LiteLLM proxy, nginx, sidecar, database, or log-retention changes.
- Use existing endpoints only: `/user/daily/activity` (already loaded in `loadCoreData`) and `/spend/logs/v2` via `fetchLogsPage`. No new endpoints.
- No full-range/bulk log fetch. The Overview logs panel loads one page per request with default `pageSize=25` and default range `24h`.
- Never synthesize dates with no data (`dailyFromLogs`/`emptyPoint` gap filling is forbidden for Overview aggregate series).
- KPI totals are computed from the filtered daily results for the selected range (not the 60-day metadata totals).
- Never render raw API key hashes/tokens; show key alias when present, else masked id (`first 8 chars…`).
- Keep the existing dark design tokens/components; no new dependencies.
- Overview range selector options are Today (`24h`), `7d`, `30d`; saved `12h` falls back to Today on Overview only. Other pages keep all four options.
- When a model filter is active, only stat strip, usage chart, and top models render; provider and top-key panels are hidden.
- Remove the project filter/Projects UI from Overview, Sidebar, and CommandPalette; keep log-level `project` display fields.
- Follow `/opt/litellm/AGENTS.md`: never print secrets/PII; mask credentials.
- Each task must leave `npm test`, `npm run check` (0 errors, 0 warnings), and `npm run build` passing.

## Review Focus

- API returns only a subset of days in the 60-day window (e.g., 3 days): no zero-filled missing dates; Today/7d/30d totals reflect only dates inside that window.
- Daily activity fails (`partialErrors` contains `Daily activity:`) or returns `{ results: [] }` while other core endpoints succeed: Overview shows error/empty state, never zero KPIs or empty charts.
- Logs query returns zero rows (unfiltered vs filtered), is loading, errors, or resolves out of order: hidden when unfiltered-empty, filtered-empty keeps panel + Reset, error shows Retry, stale responses are ignored.
- Model filter selects a model with no usage in range: empty state, provider/top-key panels hidden, no crash.
- Provider/api-key breakdown has unknown provider, zero-spend rows, or missing `key_alias`: filtered/masked correctly; panels hidden when no rows; raw key hash never printed.

---

### Task 1: Daily aggregate types, normalization, and analytics helpers

**Files:**
- Modify: `src/types.ts`
- Modify: `src/lib/analytics.ts`
- Modify: `src/lib/litellm.ts`
- Test: `test/analytics.test.ts`
- Test: `test/litellm-data.test.ts`

**Interfaces:**
- Consumes: existing `asRecord`, `asNumber`, `asString` helpers in `src/lib/litellm.ts`.
- Produces (in `src/types.ts`):
  ```ts
  export interface DailyMetrics {
    spend: number; requests: number; successful: number; failed: number;
    tokens: number; promptTokens: number; completionTokens: number;
    cacheReadTokens: number; cacheCreationTokens: number;
    responseTimeMs: number; timedRequests: number;
  }
  export interface DailyBreakdownEntry {
    metrics: DailyMetrics;
    keyAlias?: string;
    keyExists?: boolean;
  }
  export interface DailyBreakdown {
    models: Record<string, DailyBreakdownEntry>;
    modelGroups: Record<string, DailyBreakdownEntry>;
    providers: Record<string, DailyBreakdownEntry>;
    apiKeys: Record<string, DailyBreakdownEntry>;
  }
  export interface DailyAggregate {
    date: string;
    metrics: DailyMetrics;
    breakdown: DailyBreakdown;
  }
  export interface DailySeriesPoint { date: string; metrics: DailyMetrics; }
  export type DailyTotals = DailyMetrics;
  ```
- Produces (in `src/lib/analytics.ts`):
  ```ts
  export function emptyDailyTotals(): DailyTotals
  export function addDailyMetrics(a: DailyMetrics, b: DailyMetrics): DailyMetrics
  export function summarizeDailyMetrics(points: readonly { metrics: DailyMetrics }[]): DailyTotals
  export function filterDailyRange<T extends { date: string }>(points: readonly T[], range: RangeKey, now?: number): T[]
  export interface BreakdownRow { name: string; metrics: DailyMetrics; keyAlias?: string; keyExists?: boolean; }
  export function rollupBreakdown(daily: readonly DailyAggregate[], dimension: keyof DailyBreakdown): BreakdownRow[]
  export type UsageMetric = 'spend' | 'tokens' | 'requests'
  export function metricValue(metrics: DailyMetrics, metric: UsageMetric): number
  ```
  - `filterDailyRange`: `12h`/`24h` keep today's UTC date only; `7d` keeps today and the previous 7 UTC dates; `30d` keeps today and the previous 30 UTC dates (matching the default UI relative presets). Filter `point.date >= startKey && point.date <= endKey`, sort ascending by `date`, never pad.
  - `rollupBreakdown`: sum `metrics` per key across days, preserve `keyAlias`/`keyExists` from entries.
- Produces (in `src/lib/litellm.ts`):
  ```ts
  export function normalizeDailyActivity(payload: unknown): {
    daily: DailyAggregate[];
    totals: DailyTotals;
    dailyByModel: Record<string, DailySeriesPoint[]>;
  }
  ```
  - Accept payload `{ results, metadata }` or bare array. Map `api_requests → requests`, `total_tokens → tokens`, `cache_read_input_tokens → cacheReadTokens`, `cache_creation_input_tokens → cacheCreationTokens`, `total_response_time_ms → responseTimeMs`, `timed_requests → timedRequests`; fallback `successful = max(0, requests - failed)` when `successful_requests` is undefined.
  - Parse breakdown maps `models`, `model_groups → modelGroups`, `providers`, `api_keys → apiKeys`; each entry's metadata yields `keyAlias = asString(metadata.key_alias) || undefined` and `keyExists` when boolean.
  - Sort daily ascending by `date`, deduplicate by date; `dailyByModel[model]` contains one `{ date, metrics }` per day where `model_groups[model]` exists.
  - Totals come from `metadata.total_*` fields, defaulting to zeros when missing.

- [ ] **Step 1: Write failing analytics tests**

Append to `test/analytics.test.ts`:

```ts
import {
  filterDailyRange, metricValue, rollupBreakdown, summarizeDailyMetrics,
} from "../src/lib/analytics.ts";
import type { DailyAggregate, DailyMetrics } from "../src/types.ts";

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
```

- [ ] **Step 2: Write failing normalization tests**

Append to `test/litellm-data.test.ts`:

```ts
import { normalizeDailyActivity } from "../src/lib/litellm.ts";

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
  assert.deepEqual(result.dailyByModel, {});
  assert.equal(result.totals.requests, 0);
  assert.equal(result.totals.spend, 0);
});
```

- [ ] **Step 3: Run tests and verify they fail**

Run: `npm test`
Expected: FAIL because `filterDailyRange`, `summarizeDailyMetrics`, `rollupBreakdown`, `metricValue`, and `normalizeDailyActivity` are not exported yet.

- [ ] **Step 4: Implement types and helpers**

Add the new types to `src/types.ts`. Add helpers to `src/lib/analytics.ts` using `isoDate` already imported from `./format`. Add `normalizeDailyActivity` to `src/lib/litellm.ts` importing `emptyDailyTotals` from `./analytics`; do **not** change `loadCoreData` or existing `normalizeDaily` yet.

- [ ] **Step 5: Run tests and verify they pass**

Run: `npm test && npm run check`
Expected: all tests pass; svelte-check reports 0 errors / 0 warnings (new exports are unused by components yet).

- [ ] **Step 6: Commit**

```bash
git add src/types.ts src/lib/analytics.ts src/lib/litellm.ts test/analytics.test.ts test/litellm-data.test.ts
git commit -m "feat: add daily activity aggregate normalization and helpers"
```

---

### Task 2: Wire new daily data and rebuild Overview usage sections

**Files:**
- Modify: `src/lib/litellm.ts`
- Modify: `src/lib/app.svelte.ts`
- Modify: `src/lib/analytics.ts` (remove nothing required; keep legacy helpers)
- Create: `src/lib/overview.ts`
- Modify: `src/components/RangeSelect.svelte`
- Create: `src/components/UsageBreakdownChart.svelte`
- Modify: `src/components/Overview.svelte`
- Modify: `src/routes/+page.svelte`
- Test: `test/litellm-data.test.ts`
- Test: `test/overview.test.ts`

**Interfaces:**
- Consumes: Task 1 types and helpers.
- Produces (in `src/types.ts`): update `DashboardData` fields:
  ```ts
  daily?: DailyAggregate[];
  dailyTotals?: DailyTotals;
  dailyByModel?: Record<string, DailySeriesPoint[]>;
  ```
  Keep `DailyPoint` type (legacy charts/tests) and keep `dailyFromLogs` in `analytics.ts`.
- Produces (in `src/lib/overview.ts`):
  ```ts
  export function maskKeyId(id: string): string
  export type UsageViewState = "loading" | "error" | "empty" | "ready";
  export function overviewUsageState(input: {
    loading: boolean;
    dailyFailed: boolean;
    dayCount: number;
  }): UsageViewState
  ```
  `maskKeyId` returns `id` unchanged when length ≤ 12, otherwise `${id.slice(0, 8)}…`. `overviewUsageState` returns `"loading"` when `loading && dayCount === 0 && !dailyFailed`; `"error"` when `dailyFailed && dayCount === 0`; `"empty"` when `dayCount === 0`; otherwise `"ready"`.
- Produces (in `src/components/RangeSelect.svelte`):
  ```ts
  options?: RangeKey[]
  labels?: Partial<Record<RangeKey, string>>
  ```
  Defaults remain `["12h", "24h", "7d", "30d"]` with existing labels.
- Produces (in `src/components/UsageBreakdownChart.svelte`):
  ```ts
  let { data }: { data: DailyAggregate[] } = $props();
  ```
- Produces (in `src/components/Overview.svelte`):
  ```ts
  let {
    data, loading = false, range, onRangeChange, model, onModelChange, onRetry,
  }: {
    data: DashboardData;
    loading?: boolean;
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    model: string;
    onModelChange: (model: string) => void;
    onRetry: () => void;
  } = $props();
  ```
- Produces (in `src/routes/+page.svelte`): passes `data`, `loading={app.loading}`, `range`, `onRangeChange`, `model`, `onModelChange`, `onRetry={() => { refresh().catch(() => undefined); }}` (import `refresh` from `$lib/app.svelte.ts`).

**Required Overview behavior:**
- `activeRange = range === "12h" ? "24h" : range`.
- `allDaily = data.daily ?? []`; `daily = model === "all" ? filterDailyRange(allDaily, activeRange) : filterDailyRange(data.dailyByModel?.[model] ?? [], activeRange)`.
- `totals = summarizeDailyMetrics(daily)`; `dailyFailed = data.partialErrors.some((item) => item.startsWith("Daily activity:"))`.
- States via `usageState = overviewUsageState({ loading, dailyFailed, dayCount: daily.length })`:
  - `"loading"` → skeleton stat/chart placeholders (no zeros).
  - `"error"` → panel error message "Could not load usage data" + Retry button calling `onRetry`.
  - `"empty"` → one `EmptyState` with title "No usage in this range" and description mentioning active model/range; no stat strip/chart/provider/key panels.
  - `"ready"` → render stat strip, usage chart, provider panel (only if `model === "all"` and provider rows exist), top keys panel (only if `model === "all"` and key rows exist).
- Header: model select (`All models` + `data.models`), `RangeSelect` with `options={["24h", "7d", "30d"]}`, `labels={{ "24h": "Today" }}`, and `range={activeRange}`. Remove incident banner, project badge, export button, and old table tabs.
- Stat strip (4 cells, existing panel styling, no delta arrows):
  1. Spend: `money(totals.spend)`; `Sparkline` of `daily.map(d => d.metrics.spend)` only when `daily.length > 1`.
  2. Total requests: `compactNumber(totals.requests)`; subline `${compactNumber(totals.successful)} ok · ${compactNumber(totals.failed)} failed`; sparkline requests only when `daily.length > 1`.
  3. Total tokens: `compactNumber(totals.tokens)`; subline `${compactNumber(totals.cacheReadTokens)} cache read`; sparkline tokens only when `daily.length > 1`.
  4. Avg cost / request: `money(totals.spend / Math.max(totals.requests, 1), true)`; Avg latency: `duration(totals.timedRequests > 0 ? totals.responseTimeMs / totals.timedRequests : 0)`; hint `success rate ${(totals.successful / Math.max(totals.successful + totals.failed, 1) * 100).toFixed(2)}%` when `successful + failed > 0`.
- Provider panel: `allProviders = rollupBreakdown(daily, "providers")`; render panel only when `model === "all" && allProviders.length > 0`. Local state `showUnknown = $state(false)`, `showZeroSpend = $state(false)`; visible rows filter `row.name.toLowerCase() !== "unknown"` unless `showUnknown`, and `row.metrics.spend > 0` unless `showZeroSpend`; sort by spend desc. Columns Provider / Spend / Requests / Successful / Failed / Tokens. Include a share bar only when visible spend total > 0. If toggles leave no rows, show text "No provider usage data".
- Top keys panel: `allKeys = rollupBreakdown(daily, "apiKeys")`; rows = `allKeys.filter(r => r.metrics.requests > 0).sort(spend desc).slice(0, 5)`; render only when `model === "all" && rows.length > 0`. Label = `row.keyAlias || maskKeyId(row.name)`; columns Key / Spend / Requests / Successful / Failed. Never render full key hash.
- `UsageBreakdownChart.svelte`:
  - Local `metric = $state<UsageMetric>("spend")`; metric toggle buttons `Spend`, `Tokens`, `Requests`.
  - Days sorted ascending from `data`. Roll up `modelGroups` via `rollupBreakdown(data, "modelGroups")`; top 8 by `metricValue` desc; remaining value per day folded into `Other` only when > 1e-6.
  - Render stacked vertical bars for each returned date only (no synthetic dates), with grid/axis labels and hover tooltip showing date, each series value, and day total. Use existing chart CSS variables where possible and a small local palette for model series.
  - Below chart, top-models leaderboard: top 10 rows by selected metric with value > 0; show model name, share % of total metric, and formatted value (`money` for spend, `compactNumber` for tokens/requests). Hide chart panel when `data.length === 0` (parent also hides it).
- Remove old Overview imports/usage: `TrafficChart`, `SuccessRateChart`, `MiniBars`, `LogStatusBadge`, `ProviderMark` (unless used), `dailyFromLogs`, `pointsForRange`, `projectStatistics`, `modelStatistics`, `summarize`, `summarizePoints`, `percentChange`, `relativeTime`, `timeLabel`, `downloadFile`, `onNavigate`, `onSelectLog`, `logs`, `previousLogs`, `project`, `onProjectChange`.

- [ ] **Step 1: Write failing helper and loadCoreData tests**

Create `test/overview.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { maskKeyId, overviewUsageState } from "../src/lib/overview.ts";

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
```

Append to `test/litellm-data.test.ts`:

```ts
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
```

- [ ] **Step 2: Run tests and verify they fail**

Run: `npm test`
Expected: FAIL because `src/lib/overview.ts` does not exist and `loadCoreData` still returns legacy `DailyPoint[]`.

- [ ] **Step 3: Wire data layer and helpers**

- In `src/lib/litellm.ts`: replace `normalizeDaily` usage in `loadCoreData` with `normalizeDailyActivity(dailyPayload)` (fallback `{ daily: [], totals: emptyDailyTotals(), dailyByModel: {} }` when `dailyPayload` is null); return `daily`, `dailyTotals: dailyNormalized.totals`, `dailyByModel`. Remove the old `normalizeDaily`, `pointFromMetrics`, `emptyPoint`, and unused `dailyFromLogs` import.
- In `src/types.ts`: update `DashboardData` fields as specified.
- In `src/lib/app.svelte.ts`: update `emptyData()` to include `daily: [], dailyTotals: undefined, dailyByModel: {}` (or `dailyTotals` zeroed literal).
- Create `src/lib/overview.ts` with `maskKeyId` and `overviewUsageState`.

- [ ] **Step 4: Update RangeSelect**

Add optional `options` and `labels` props, keeping existing defaults and markup. Verify other callers compile unchanged.

- [ ] **Step 5: Create UsageBreakdownChart and rewrite Overview**

Implement `src/components/UsageBreakdownChart.svelte` and `src/components/Overview.svelte` per the required behavior above; update `src/routes/+page.svelte` props (remove `logs`, `previousLogs`, `project`, `onProjectChange`, `onSelectLog`, `onNavigate`; add `loading` and `onRetry`).

- [ ] **Step 6: Run verification**

Run: `npm test && npm run check && npm run build`
Expected: all tests pass; svelte-check 0 errors / 0 warnings; build success.

- [ ] **Step 7: Commit**

```bash
git add src/types.ts src/lib/litellm.ts src/lib/app.svelte.ts src/lib/overview.ts src/components/RangeSelect.svelte src/components/UsageBreakdownChart.svelte src/components/Overview.svelte src/routes/+page.svelte test/overview.test.ts test/litellm-data.test.ts
git commit -m "feat: rebuild overview usage sections from daily activity"
```

---

### Task 3: Add default-logs-style Request logs panel to Overview

**Files:**
- Modify: `src/lib/overview.ts`
- Create: `src/components/OverviewLogs.svelte`
- Modify: `src/components/Overview.svelte`
- Modify: `src/routes/+page.svelte`
- Test: `test/overview.test.ts`

**Interfaces:**
- Consumes: `fetchLogsPage` (`src/lib/litellm.ts`), `LogStatusBadge`, `ProviderMark`, `SearchField`, `FilterPanel`, `RangeSelect`, `EmptyState`, `LogDrawer` (drawer already wired globally via `app.selectedLog`).
- Produces (in `src/lib/overview.ts`):
  ```ts
  export type LogsPanelState = "loading" | "error" | "empty-filtered" | "hidden" | "table";
  export function logsPanelState(input: {
    loading: boolean;
    error: boolean;
    rowCount: number;
    hasFilters: boolean;
  }): LogsPanelState
  ```
  Order: `loading` → `"loading"`; `error` → `"error"`; `rowCount === 0` → `hasFilters ? "empty-filtered" : "hidden"`; otherwise `"table"`.
- Produces (in `src/components/OverviewLogs.svelte`):
  ```ts
  let {
    data, config, range, onRangeChange, onSelectLog, onViewAll,
  }: {
    data: DashboardData;
    config: ConnectionConfig;
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    onSelectLog: (log: RequestLog) => void;
    onViewAll: () => void;
  } = $props();
  ```
- Produces (in `src/components/Overview.svelte`): add props `config: ConnectionConfig`, `logsRange: RangeKey`, `onLogsRangeChange: (range: RangeKey) => void`, `onSelectLog: (log: RequestLog) => void`, `onNavigate: (page: PageKey) => void`; render `<OverviewLogs data={data} config={config} range={logsRange} onRangeChange={onLogsRangeChange} onSelectLog={onSelectLog} onViewAll={() => onNavigate("logs")} />` below the usage area.
- Produces (in `src/routes/+page.svelte`): pass `config={app.connectionConfig}`, `logsRange={app.logsRange}`, `onLogsRangeChange={(next) => (app.logsRange = next)}`, `onSelectLog={(log) => (app.selectedLog = log)}`, `onNavigate={(next) => navigateTo(next)}`.

**Required OverviewLogs behavior:**
- Copy the server-side state/query pattern from `src/components/Logs.svelte`: `fetchLogsPage(config, range, query)` with default `pageSize=25`, page sizes 25/50/100, debounced search (300ms), status/model/cache filters, server-side sort (timestamp/cost/latency/tokens; default timestamp desc), page reset on filter change, `requestSeq` stale-response guard, `retryToken` for Retry.
- Start with `loading = $state(true)` so initial render shows the panel skeleton, then hides if the unfiltered query returns zero rows.
- Use `logsPanelState({ loading, error: Boolean(error), rowCount: rows.length, hasFilters })` to switch:
  - `hidden`: render nothing (no table/footer/pagination chrome).
  - `loading`: skeleton/loading rows with text "Loading request logs…".
  - `error`: inline error message + Retry button (`retryToken += 1`).
  - `empty-filtered`: `EmptyState` with title "No logs match these filters" + "Clear filters" button resetting search/status/model/cache.
  - `table`: render table.
- Panel header/toolbar: title "Request logs", `RangeSelect` with `range`/`onRangeChange` (all four options, default `24h`), Refresh button (`retryToken += 1` or force reload), "Export page" button disabled when `rows.length === 0`, "View all" button calling `onViewAll`. Toolbar includes `SearchField` and `FilterPanel` with Status/Model/Cache selects matching `Logs.svelte` labels; show active filter count and reset.
- Table columns: Time, Status (`LogStatusBadge`), Model (`ProviderMark` + model name), Request ID (monospace, truncated), Tokens (`compactNumber(log.totalTokens, 1)`), Latency (`duration(log.latencyMs)`), Spend (`money(log.cost, true)`), Key alias (`log.keyAlias`). Row click calls `onSelectLog(log)`.
- Footer (only in `table` state): rows per page 25/50/100, `x–y of total`, Prev/Next page buttons, `Page n / m`; show capped note when `capped`.
- CSV export uses current page rows with the same escaping as `Logs.svelte`; filename `litellm-overview-logs-${range}-${YYYY-MM-DD}.csv`.
- No live-tail polling; no full-range fetch.

- [ ] **Step 1: Write failing logs panel state test**

Append to `test/overview.test.ts`:

```ts
import { logsPanelState } from "../src/lib/overview.ts";

test("logsPanelState hides unfiltered-empty logs and keeps filtered-empty recoverable", () => {
  assert.equal(logsPanelState({ loading: true, error: false, rowCount: 0, hasFilters: false }), "loading");
  assert.equal(logsPanelState({ loading: false, error: true, rowCount: 0, hasFilters: false }), "error");
  assert.equal(logsPanelState({ loading: false, error: false, rowCount: 0, hasFilters: false }), "hidden");
  assert.equal(logsPanelState({ loading: false, error: false, rowCount: 0, hasFilters: true }), "empty-filtered");
  assert.equal(logsPanelState({ loading: false, error: false, rowCount: 3, hasFilters: false }), "table");
});
```

- [ ] **Step 2: Run tests and verify they fail**

Run: `npm test`
Expected: FAIL because `logsPanelState` is not exported from `src/lib/overview.ts`.

- [ ] **Step 3: Implement helper and component**

Implement `logsPanelState` in `src/lib/overview.ts`, create `src/components/OverviewLogs.svelte`, integrate it into `Overview.svelte`, and update `src/routes/+page.svelte` props.

- [ ] **Step 4: Run verification**

Run: `npm test && npm run check && npm run build`
Expected: all tests pass; svelte-check 0 errors / 0 warnings; build success.

- [ ] **Step 5: Commit**

```bash
git add src/lib/overview.ts src/components/OverviewLogs.svelte src/components/Overview.svelte src/routes/+page.svelte test/overview.test.ts
git commit -m "feat: add server-side request logs panel to overview"
```

---

### Task 4: Remove dead project filter UI

**Files:**
- Modify: `src/routes/+layout.svelte`
- Modify: `src/components/Sidebar.svelte`
- Modify: `src/components/CommandPalette.svelte`
- Modify: `src/lib/app.svelte.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: no `app.project`, `onProject`, or `projects` sidebar/command-palette props; log-level `log.project` display fields remain untouched.

**Required changes:**
- `src/routes/+layout.svelte`: remove `filterByPeriod`/`projectStatistics` imports, `projects` derived, `openProject`, Sidebar `projects`/`onProject` props, CommandPalette `onProject` prop, and `app.project = "all"` in `onModel`.
- `src/components/Sidebar.svelte`: remove `projects`/`onProject` props, `projectsOpen`, `projectIcons`, `projectColors`, Projects section markup, and unused imports (`Boxes`, `ChevronDown` only if still used, `FileText`, `Globe2`, `Mail`, `PenLine`, `Search`, `BarChart3` only if unused elsewhere — keep icons used by nav/settings).
- `src/components/CommandPalette.svelte`: remove `onProject` prop, `projects`/`matchingProjects` derived, Projects section markup, and placeholder word "project" (use "Type a page, model or request ID…"); keep request row subtitle `log.project` and other usages of `Boxes` only if still used.
- `src/lib/app.svelte.ts`: remove `project` from `AppStore` interface, initial `app` state, and `resetWorkspace()`.

- [ ] **Step 1: Confirm current references**

Run:
```bash
grep -rn "app\.project\|onProject\|projectStatistics\|projects" src/routes/+layout.svelte src/components/Sidebar.svelte src/components/CommandPalette.svelte src/lib/app.svelte.ts
```
Expected: only the dead project filter/sidebar/command-palette references listed above (log display `log.project` elsewhere is out of scope).

- [ ] **Step 2: Remove dead project UI**

Edit the four files as specified.

- [ ] **Step 3: Verify no dead references remain**

Run:
```bash
grep -rn "app\.project\|onProject\|projectsOpen\|matchingProjects" src --include="*.svelte" --include="*.ts"
```
Expected: no matches.

- [ ] **Step 4: Run verification**

Run: `npm test && npm run check && npm run build`
Expected: all tests pass; svelte-check 0 errors / 0 warnings; build success.

- [ ] **Step 5: Commit**

```bash
git add src/routes/+layout.svelte src/components/Sidebar.svelte src/components/CommandPalette.svelte src/lib/app.svelte.ts
git commit -m "refactor: remove dead project filter UI"
```

# Bucketed Request Volume & Top Models Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add server-side bucketed request aggregates (24h hourly, 7d 6-hour) to the Overview charts and a Top models by requests chart, with safe fallback to the daily chart.

**Architecture:** Extend the existing localhost sidecar (`log-trim-proxy.py`) with `GET /spend/buckets`, which forwards the caller's `Authorization` to LiteLLM `/spend/logs/v2`, aggregates rows into UTC buckets server-side, caches briefly, and returns aggregates only. The SvelteKit dashboard fetches those buckets for `24h`/`7d`, falls back to daily data on error/empty/incomplete/truncated, and builds the Top models chart from the existing daily `model_groups` breakdown.

**Tech Stack:** Python 3 stdlib (`http.server`, `urllib`, `concurrent.futures`), nginx, SvelteKit + Svelte 5 runes, TypeScript, Tailwind CSS 4, existing Node test runner (`npm test` via esbuild).

**Spec:** `docs/superpowers/specs/2026-12-31-bucketed-request-volume-design.md`

## Global Constraints

- No LiteLLM proxy/image/config/database changes; no DB credentials or direct DB access in the sidecar.
- Sidecar forwards the browser's `Authorization`; never log `Authorization`, query strings, tokens, or PII; cache keys hash `Authorization` with SHA-256.
- Sidecar validation: `start`/`end` ISO-8601 UTC, `start < end`, window ≤ 8 days, `bucket` ∈ `{60, 360}` (default 60); `MAX_PAGES = 20`, `page_size = 1000`, `sort_by=startTime`, `sort_order=asc`; cache TTL 30s, max 32 entries, `refresh=1` bypass.
- Bucket response is aggregates only: no rows, request IDs, users, key aliases, or metadata. `OPTIONS` returns 204 with CORS; all GET/error responses include `Access-Control-Allow-Origin: *`.
- Frontend: `24h` → 60-minute buckets (24 buckets), `7d` → 360-minute buckets over the same 8-day UTC window as `filterDailyRange` (32 buckets), `30d` → daily aggregate only.
- Bucket chart fallback to daily on error, empty/zero requests, `complete: false`, or `truncated: true`; no partial-bucket chart.
- KPI cards and deltas stay daily; provider/latency/Request logs panels unchanged; hide “Period before” and previous line only in bucket mode.
- Top models chart uses daily `model_groups` breakdown for all ranges; top 6 by requests + `Other`; success/failed split; clicking a model filters Overview; hidden when no requests.
- Keep the custom dashboard styling; no official UI clone; no new dependencies.
- Follow `/opt/litellm/AGENTS.md`: never print secrets/PII; mask credentials in commands and output.
- Each task leaves `npm test`, `npm run check` (0 errors, 0 warnings), `npm run build`, and sidecar tests passing.

## Review Focus

- `7d` spans 8 UTC dates and the last day is partial: expect 32 six-hour buckets aligned at 00/06/12/18 UTC, with multi-day date+hour labels and readable 4–5 tick labels.
- Upstream `/spend/logs/v2` returns more than 20 pages, fails mid-pagination, or returns 401/403: expect no partial chart; HTTP status/JSON and CORS are passed through, or truncated response triggers daily fallback.
- Invalid bucket query (`start`/`end` missing, non-ISO, `start >= end`, window > 8 days, `bucket=90`) or an unauthorized caller: expect 400/401/403 JSON with CORS and no secret/query logging.
- Empty range, all-zero requests, or a selected model with no usage: bucket chart falls back to daily/empty state, Top models is hidden, no crash; `Other` is not clickable.
- More than 6 model groups, tied request counts, or selected-model filter: top 6 sorted by requests then name, remaining folded into `Other`, single-row filtered view has share 100 and no `Other`.

---

### Task 1: Sidecar `GET /spend/buckets` endpoint

**Files:**
- Modify: `ops/log-trim-proxy.py`
- Test: `ops/test_log_trim_proxy.py`

**Interfaces:**
- Produces in `ops/log-trim-proxy.py`:
  ```python
  BUCKET_PATH = "/spend/buckets"
  ALLOWED_BUCKETS = {60, 360}
  MAX_PAGES = 20
  CACHE_TTL = 30
  CACHE_MAX = 32
  def parse_bucket_query(query: str) -> dict  # start/end datetime UTC, start_iso/end_iso, bucket, model, refresh; raises ValueError
  def bucket_cache_key(start_iso: str, end_iso: str, bucket: int, model: str | None, authorization: str | None) -> tuple
  def aggregate_buckets(rows: list[dict], start: datetime, end: datetime, bucket_minutes: int) -> tuple[list[dict], dict]
  ```
- `aggregate_buckets` returns zero-filled buckets from `floor(start)` through `floor(end)` inclusive and totals; row failure when `status`/`metadata.status` is `failure|error|failed` (case-insensitive) or `status_code`/`metadata.status_code >= 400`; tokens from `total_tokens` fallback `prompt_tokens + completion_tokens`; include `promptTokens`, `completionTokens`, `cacheReadTokens` (`cache_read_input_tokens`, default 0).
- Handler: `do_GET` dispatches exact path `/spend/buckets` to `_handle_buckets`, else `_proxy`; existing `/spend/logs/` trim, pass-through, and CORS behavior unchanged.
- `_handle_buckets`: validate query (`ValueError` → 400 JSON with CORS); use cache unless `refresh`; forward `Authorization`; fetch `/spend/logs/v2` page 1, then remaining pages `2..min(total_pages, MAX_PAGES)` with `ThreadPoolExecutor(max_workers=4)`; any upstream error aborts and returns upstream status (or 502 `{ "error": "upstream unavailable" }`); `truncated = total_pages > MAX_PAGES`, `complete = not truncated`; respond with JSON keys `start`, `end`, `bucketMinutes`, `buckets`, `totals`, `complete`, `pagesFetched`, `truncated`; cache only successful payloads keyed by SHA-256 of Authorization; protect cache with `threading.Lock`, evict oldest when size > `CACHE_MAX`; log only `GET /spend/buckets <status>`.

- [ ] **Step 1: Write failing sidecar tests**

Add tests in `ops/test_log_trim_proxy.py`:

```python
def test_aggregate_buckets_60_minutes_zero_fills_and_sums():
    start = datetime(2026, 12, 31, 0, 0, tzinfo=timezone.utc)
    end = datetime(2026, 12, 31, 23, 59, 59, tzinfo=timezone.utc)
    rows = [
        {"startTime": "2026-12-31T10:15:00Z", "status": "success", "spend": 0.5, "total_tokens": 10, "prompt_tokens": 6, "completion_tokens": 4},
        {"startTime": "2026-12-31T10:45:00+00:00", "status_code": 500, "spend": 0.25, "prompt_tokens": 3, "completion_tokens": 2},
    ]
    buckets, totals = log_trim_proxy.aggregate_buckets(rows, start, end, 60)
    assert len(buckets) == 24
    assert buckets[0]["start"] == "2026-12-31T00:00:00Z"
    assert buckets[10]["requests"] == 2
    assert buckets[10]["successful"] == 1
    assert buckets[10]["failed"] == 1
    assert buckets[10]["spend"] == 0.75
    assert buckets[10]["tokens"] == 15
    assert totals["requests"] == 2 and totals["failed"] == 1
```

```python
def test_aggregate_buckets_360_minutes_returns_32_six_hour_buckets():
    start = datetime(2026, 12, 24, 0, 0, tzinfo=timezone.utc)
    end = datetime(2026, 12, 31, 23, 59, 59, tzinfo=timezone.utc)
    rows = [{"startTime": "2026-12-24T07:30:00Z", "status": "success"}]
    buckets, _ = log_trim_proxy.aggregate_buckets(rows, start, end, 360)
    assert len(buckets) == 32
    assert buckets[1]["start"] == "2026-12-24T06:00:00Z"
    assert buckets[1]["requests"] == 1
```

```python
def test_parse_bucket_query_validation_and_cache_key_hashes_auth():
    parsed = log_trim_proxy.parse_bucket_query("start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=360&model=m&refresh=1")
    assert parsed["bucket"] == 360 and parsed["model"] == "m" and parsed["refresh"] is True
    for query in ["", "start=bad&end=2026-12-31T23:59:59Z", "start=2026-12-31T00:00:00Z&end=2026-12-31T00:00:00Z", "start=2026-12-24T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=90", "start=2026-12-23T00:00:00Z&end=2026-12-31T23:59:59Z"]:
        with self.assertRaises(ValueError):
            log_trim_proxy.parse_bucket_query(query)
    key = log_trim_proxy.bucket_cache_key("2026-12-31T00:00:00Z", "2026-12-31T23:59:59Z", 60, None, "Bearer secret-token")
    assert "secret-token" not in repr(key)
```

Integration tests extend `StubUpstream` to record `/spend/logs/v2` query strings, return two pages with `total_pages=2` (or configurable `total_pages=25`), return 401 for `Authorization: Bearer bad`, and assert:
- `GET /spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60` → 200, `bucketMinutes=60`, 24 buckets, `complete=true`, `truncated=false`, upstream received `page_size=1000`, `sort_order=asc`, page 2 fetched, `model_group` forwarded when `model` set.
- `total_pages=25` → 20 pages fetched, `truncated=true`, `complete=false`.
- Invalid query → 400 JSON with `Access-Control-Allow-Origin: *`; `OPTIONS /spend/buckets` → 204 with CORS; bad auth → 401 passthrough with CORS.
- Second identical GET uses cache (stub hit count unchanged); `refresh=1` refetches; different Authorization does not reuse cache.
- Existing trim/pass-through/detail/error tests still pass.

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest ops/test_log_trim_proxy.py -v`
Expected: FAIL with `AttributeError`/`404` for new bucket functions/endpoint.

- [ ] **Step 3: Implement bucket parsing, aggregation, cache, and handler**

Add the constants/functions above. Use `urllib.parse.urlsplit`/`parse_qs`; parse ISO with `datetime.fromisoformat(value.replace("Z", "+00:00"))` and require UTC offset; bucket floor via UTC timestamp; format bucket starts as `YYYY-MM-DDTHH:MM:SSZ`. Build upstream query with `urllib.parse.urlencode`; format `start_date`/`end_date` as `YYYY-MM-DD HH:MM:SS`. Send JSON with `Content-Type: application/json`, `Content-Length`, and CORS headers. Keep `print` logging to path + status only.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python3 -m unittest ops/test_log_trim_proxy.py -v`
Expected: all tests OK.

- [ ] **Step 5: Commit**

```bash
git add ops/log-trim-proxy.py ops/test_log_trim_proxy.py
git commit -m "feat: add bucketed spend-log aggregate endpoint to sidecar"
```

---

### Task 2: Frontend bucket types and `fetchUsageBuckets`

**Files:**
- Modify: `src/types.ts`
- Modify: `src/lib/litellm.ts`
- Test: `test/litellm-data.test.ts`

**Interfaces:**
- Consumes: existing `apiRequest`, `asRecord`, `asNumber`, `LiteLLMError` in `src/lib/litellm.ts`.
- Produces in `src/types.ts`:
  ```ts
  export interface UsageBucket {
    start: string; requests: number; successful: number; failed: number;
    spend: number; tokens: number; promptTokens: number; completionTokens: number; cacheReadTokens: number;
  }
  export interface UsageBucketsResponse {
    start: string; end: string; bucketMinutes: number; buckets: UsageBucket[];
    totals: { requests: number; successful: number; failed: number; spend: number; tokens: number };
    complete: boolean; pagesFetched: number; truncated: boolean;
  }
  ```
- Produces in `src/lib/litellm.ts`:
  ```ts
  export async function fetchUsageBuckets(
    config: ConnectionConfig,
    options: { start: string; end: string; bucketMinutes: 60 | 360; model?: string; refresh?: boolean },
  ): Promise<UsageBucketsResponse>
  ```
  Builds `/spend/buckets?start=...&end=...&bucket=...` with `URLSearchParams`; adds `model` when non-empty and `refresh=1` when true; normalizes missing/non-numeric fields to 0, `buckets` to `[]`, `bucketMinutes` to the requested value when response invalid, `complete = body.complete !== false`, `truncated = body.truncated === true`.

- [ ] **Step 1: Write failing tests**

Add `fetchUsageBuckets` and `LiteLLMError` to the import from `../src/lib/litellm.ts`, then add to `test/litellm-data.test.ts`:
```ts
test("fetchUsageBuckets sends bucket query and normalizes response", async () => {
  let called = "";
  globalThis.fetch = async (input) => {
    called = String(input);
    return json({
      start: "2026-12-31T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 60,
      buckets: [{ start: "2026-12-31T00:00:00Z", requests: 2, successful: 1, failed: 1, spend: 0.5, tokens: 10, promptTokens: 6, completionTokens: 4, cacheReadTokens: 0 }],
      totals: { requests: 2, successful: 1, failed: 1, spend: 0.5, tokens: 10 },
      complete: true, pagesFetched: 1, truncated: false,
    });
  };
  const result = await fetchUsageBuckets(config, { start: "2026-12-31T00:00:00Z", end: "2026-12-31T23:59:59Z", bucketMinutes: 60, model: "m", refresh: true });
  assert.match(called, /\/spend\/buckets\?/);
  assert.match(called, /bucket=60/);
  assert.match(called, /model=m/);
  assert.match(called, /refresh=1/);
  assert.equal(result.buckets.length, 1);
  assert.equal(result.totals.requests, 2);
});
```
Also test: missing fields normalize to zeros/empty and `complete` defaults true; non-2xx response throws `LiteLLMError` with status.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL because `fetchUsageBuckets` is not exported.

- [ ] **Step 3: Implement types and `fetchUsageBuckets`**

Add types to `src/types.ts`; implement `fetchUsageBuckets` in `src/lib/litellm.ts` using `apiRequest<unknown>` and existing helpers. Import the new types.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/lib/litellm.ts test/litellm-data.test.ts
git commit -m "feat: fetch bucketed usage aggregates in frontend"
```

---

### Task 3: Overview bucket and top-model helpers

**Files:**
- Modify: `src/lib/overview.ts`
- Test: `test/overview.test.ts`

**Interfaces:**
- Consumes: `DailyAggregate`, `DailyPoint`, `DailyTotals`, `RangeKey`, `UsageBucket` from `../types`; `rollupBreakdown` from `./analytics`.
- Produces in `src/lib/overview.ts`:
  ```ts
  export interface BucketSpec { start: string; end: string; bucketMinutes: 60 | 360; }
  export function bucketSpecForRange(range: RangeKey, now?: number): BucketSpec | null
  export function bucketsToDailyPoints(buckets: readonly UsageBucket[]): DailyPoint[]
  export function resolveOverviewSeries(input: { daily: DailyPoint[]; buckets: UsageBucket[] | null; bucketComplete?: boolean }): DailyPoint[]
  export type ChartDateKind = "daily" | "hourly" | "multi-day";
  export function chartDateKind(dates: readonly string[]): ChartDateKind
  export function chartTickIndexes(count: number): number[]
  export interface TopModelRow {
    name: string; requests: number; successful: number; failed: number;
    share: number; isOther: boolean;
  }
  export function topModelsByRequests(input: {
    daily: readonly DailyAggregate[]; model: string; totals: DailyTotals; limit?: number;
  }): TopModelRow[]
  ```
- `bucketSpecForRange`: `24h` = today UTC `00:00:00Z` to `23:59:59Z`, bucket 60; `7d` = today−7 days UTC `00:00:00Z` to today `23:59:59Z`, bucket 360; `12h`/`30d` = `null`.
- `bucketsToDailyPoints`: maps each bucket `start` to `DailyPoint.date`, `requests`, `successful`, `failed`, `spend`, `totalTokens = tokens`, token breakdowns, and `cached = 0`, `p50 = 0`, `p99 = 0`.
- `resolveOverviewSeries`: return mapped buckets only when buckets non-empty, `bucketComplete !== false`, and sum of bucket requests > 0; otherwise return the `daily` input reference unchanged.
- `chartDateKind`: all dates length ≤ 10 → `daily`; all same first 10 chars → `hourly`; otherwise `multi-day`.
- `chartTickIndexes`: count ≥ 16 → `[0, round((n-1)/4), round((n-1)/2), round(3*(n-1)/4), n-1]` deduped; count ≥ 3 → `[0, mid, n-1]`; else `[0, n-1]`.
- `topModelsByRequests`: `model !== "all"` returns one row `{ name: model, requests: totals.requests, successful: totals.successful, failed: totals.failed, share: 100, isOther: false }` when `totals.requests > 0`, else `[]`. `model === "all"` rolls up `modelGroups`, filters `requests > 0`, sorts by requests desc then name asc, takes `limit` (default 6), folds remaining into `Other` (`isOther: true`); `share = requests / totalRequests * 100` where `totalRequests = totals.requests > 0 ? totals.requests : sum(row.requests)`; returns `[]` when no rows or total is 0.

- [ ] **Step 1: Write failing tests**

Add to `test/overview.test.ts`:
```ts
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

test("resolveOverviewSeries falls back to daily unless buckets are complete and non-empty", () => {
  const daily = [{ date: "2026-12-31", requests: 1, successful: 1, failed: 0, cached: 0, spend: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, p50: 0, p99: 0 }];
  const buckets = [{ start: "2026-12-31T00:00:00Z", requests: 2, successful: 2, failed: 0, spend: 1, tokens: 5, promptTokens: 3, completionTokens: 2, cacheReadTokens: 0 }];
  assert.equal(resolveOverviewSeries({ daily, buckets, bucketComplete: true })[0].requests, 2);
  assert.equal(resolveOverviewSeries({ daily, buckets: null }).length, 1);
  assert.equal(resolveOverviewSeries({ daily, buckets: [], bucketComplete: true }), daily);
  assert.equal(resolveOverviewSeries({ daily, buckets, bucketComplete: false }), daily);
  assert.equal(resolveOverviewSeries({ daily, buckets: [{ ...buckets[0], requests: 0, successful: 0 }], bucketComplete: true }), daily);
});
```
Add tests for `bucketsToDailyPoints` mapping, `chartDateKind`/`chartTickIndexes` (`chartTickIndexes(32)` = `[0, 8, 16, 23, 31]`), and `topModelsByRequests` top 6 + Other fold, sort/tie behavior, share calculation, zero-request `[]`, and single-model row share 100.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL because new helpers are not exported.

- [ ] **Step 3: Implement helpers**

Implement in `src/lib/overview.ts` using `isoDate` from `./format` if needed, and `rollupBreakdown` for model groups. Keep `resolveOverviewSeries` returning the original `daily` array on fallback.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/overview.ts test/overview.test.ts
git commit -m "feat: add bucket and top-model overview helpers"
```

---

### Task 4: Chart labels and ticks for bucket points

**Files:**
- Modify: `src/components/TrafficChart.svelte`
- Modify: `src/components/SuccessRateChart.svelte`

**Interfaces:**
- Consumes: `chartDateKind`, `chartTickIndexes` from `../lib/overview`.
- Behavior: daily points (date length 10) keep `dateLabel` and existing last-tick “Today” behavior; bucket points on one UTC date show hour only (e.g. `12 AM`, `6 AM`); multi-day bucket points show short date + hour (e.g. `Dec 24 12AM`, built from month/day + hour with the space before AM/PM removed); tooltips show full date + time (`Dec 24, 6:00 AM`) for bucket timestamps; use `chartTickIndexes(current.length)` for both charts and anchor middle ticks centered.

- [ ] **Step 1: Implement chart formatting and ticks**

Update `formatDate` in both components to branch on `chartDateKind`; add a tooltip date formatter for timestamps longer than 10 chars using `Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })`. Replace the inline tick index arrays with `chartTickIndexes`. In `TrafficChart`, only show “Today” for the last tick when the date kind is `daily`. In `SuccessRateChart`, use the same tick indexes and set `text-anchor` to `start`/`middle`/`end` based on tick position.

- [ ] **Step 2: Verify**

Run: `npm test && npm run check && npm run build`
Expected: tests pass, 0 errors/0 warnings, build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/components/TrafficChart.svelte src/components/SuccessRateChart.svelte
git commit -m "feat: format multi-day bucket labels in overview charts"
```

---

### Task 5: `TopModelsChart.svelte`

**Files:**
- Create: `src/components/TopModelsChart.svelte`

**Interfaces:**
- Consumes: `TopModelRow` from `../lib/overview`; `compactNumber` from `../lib/format`.
- Produces:
  ```ts
  let { rows, onSelectModel }: {
    rows: TopModelRow[];
    onSelectModel?: (name: string) => void;
  } = $props();
  ```
- Behavior: renders nothing when `rows.length === 0`; panel titled **Top models by requests** with Success/Failed legend; rows in requests-descending order; each row shows model name, total requests, share `%`, and a horizontal bar whose width is `requests / maxRequests * 100%`; bar splits success (`var(--chart-success-rate)`) and failed (`var(--chart-failed)`) portions; non-`Other` rows are buttons calling `onSelectModel?.(name)`; `Other` is non-clickable. Use existing panel/divider/text utility classes and dark tokens; include an accessible `aria-label` with model, requests, and share.

- [ ] **Step 1: Create the component**

Implement the markup and derived `maxRequests = Math.max(1, ...rows.map((row) => row.requests))`; compute success/failed widths from `row.requests` with zero guard. Keep rows sorted by requests desc then name asc in a derived value.

- [ ] **Step 2: Verify**

Run: `npm run check && npm run build`
Expected: 0 errors/0 warnings, build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/components/TopModelsChart.svelte
git commit -m "feat: add top models by requests chart component"
```

---

### Task 6: Overview bucket fetch, fallback, and Top models integration

**Files:**
- Modify: `src/components/Overview.svelte`

**Interfaces:**
- Consumes: `fetchUsageBuckets` from `../lib/litellm`; `bucketSpecForRange`, `bucketsToDailyPoints`, `resolveOverviewSeries`, `topModelsByRequests` from `../lib/overview`; `TopModelsChart` component; existing `config`, `data`, `model`, `onModelChange`, `activeRange`, `usageState`, `series`, `previousSeries`, `aggregateDaily`, `current`.
- Produces: no new props or `+page.svelte` changes.

- [ ] **Step 1: Add bucket state and effect**

Add state for bucket points, completeness, truncation, failure, retry token, and request sequence. Derive `bucketSpec = bucketSpecForRange(activeRange)`. In an `$effect`, depend on `bucketSpec`, `model`, `data.generatedAt`, `usageState`, and `bucketRetryToken`; when spec exists and `usageState === "ready"`, increment a sequence guard and call `fetchUsageBuckets(config, { start, end, bucketMinutes, model: model === "all" ? undefined : model, refresh: manualRetry })`; set `manualRetry` only for the effect run triggered by the retry button (track the last consumed retry token; later range/model refetches use `false`). Store `bucketComplete = response.complete && !response.truncated` and `bucketTruncated = response.truncated`; ignore stale responses; on error clear bucket points, set `bucketComplete = false`, `bucketRequestFailed = true`. When spec is null or usage is not ready, increment the sequence guard and reset bucket state.

- [ ] **Step 2: Derive chart series and fallback**

Derive `chartSeries = resolveOverviewSeries({ daily: series, buckets: bucketPoints, bucketComplete })`; derive `usingBuckets = chartSeries !== series`; `chartPreviousSeries = usingBuckets ? [] : previousSeries`; derive `errorSpark` from `chartSeries`; derive `topModels = topModelsByRequests({ daily: aggregateDaily, model, totals: current, limit: 6 })`. Pass `chartSeries` to `TrafficChart` and `SuccessRateChart`, `chartPreviousSeries` to `TrafficChart`. Hide the “Period before” legend when `usingBuckets`. Add a subtle `Hourly (UTC)` or `6-hour (UTC)` label next to the Request volume title when `usingBuckets`, and show a small non-blocking `Hourly unavailable`/`6-hour unavailable` note with a retry button (`bucketRetryToken += 1`) when `bucketRequestFailed` and daily data exists.

- [ ] **Step 3: Render Top models chart and loading skeleton**

Render `<TopModelsChart rows={topModels} onSelectModel={onModelChange} />` only when `usageState === "ready"` and `topModels.length > 0`, between the Request volume/Success rate section and `<OverviewLogs ... />`. Add a matching loading skeleton panel in the `usageState === "loading"` branch (title + 4–5 skeleton rows). Keep KPI cards/deltas, provider/latency panels, and Request logs behavior unchanged.

- [ ] **Step 4: Verify**

Run: `npm test && npm run check && npm run build`
Expected: all tests pass, 0 errors/0 warnings, build succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/components/Overview.svelte
git commit -m "feat: wire bucket charts and top models into overview"
```

---

### Task 7: Ops nginx route, docs, and host activation

**Files:**
- Create: `ops/nginx-lane-buckets.conf`
- Modify: `ops/README.md`
- Host files (not committed): `/etc/nginx/sites-available/lane.gourl.my.id.conf`, `/opt/litellm/log-trim-proxy.py`

**Interfaces:**
- Produces nginx snippet:
  ```nginx
  location = /spend/buckets {
    proxy_pass http://127.0.0.1:4001;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
    proxy_send_timeout 120s;
  }
  ```
- README documents the new endpoint/route, tests, installation, verification, and rollback.

- [ ] **Step 1: Add ops files and README updates**

Create `ops/nginx-lane-buckets.conf` with the exact snippet; update `ops/README.md` to list the new file/route, the `/spend/buckets` contract (60/360, max 8 days, cache 30s), and activation/rollback steps. Commit:
  ```bash
  git add ops/nginx-lane-buckets.conf ops/README.md
  git commit -m "docs: add nginx route and ops notes for spend buckets"
  ```

- [ ] **Step 2: Install sidecar and activate nginx on host**

Run (never print `.env` values):
```bash
cd /opt/litellm/frontend-svelte
cp -a /etc/nginx/sites-available/lane.gourl.my.id.conf \
  /etc/nginx/sites-available/lane.gourl.my.id.conf.bak.$(date +%Y%m%d-%H%M%S)
install -m 755 ops/log-trim-proxy.py /opt/litellm/log-trim-proxy.py
systemctl restart litellm-log-trim.service
systemctl is-active litellm-log-trim.service
```
Insert the `location = /spend/buckets { ... }` block into the lane HTTPS server block before `location /` (same style as `/spend/logs/`), then run:
```bash
nginx -t && systemctl reload nginx
```

- [ ] **Step 3: Verify through nginx (no secrets in output)**

Run:
```bash
curl -sk -m 30 -X OPTIONS --resolve lane.gourl.my.id:443:127.0.0.1 \
  -H 'Origin: https://aillm.gourl.my.id' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Headers: authorization' \
  -D - -o /dev/null https://lane.gourl.my.id/spend/buckets
```
Expected: `204`, `access-control-allow-origin: *`, `access-control-allow-headers: authorization`.

Authenticated checks (read master key into a shell variable without echoing it; print only status/bytes/bucket counts):
```bash
MK=$(grep '^LITELLM_MASTER_KEY=' /opt/litellm/.env | cut -d= -f2-)
curl -sk -m 60 --resolve lane.gourl.my.id:443:127.0.0.1 \
  -H "Authorization: Bearer $MK" \
  "https://lane.gourl.my.id/spend/buckets?start=2026-12-31T00:00:00Z&end=2026-12-31T23:59:59Z&bucket=60" \
  -o /tmp/opencode/buckets-smoke.json -w 'status=%{http_code} bytes=%{size_download}\n'
python3 -c "import json; d=json.load(open('/tmp/opencode/buckets-smoke.json')); print('buckets=', len(d.get('buckets', [])), 'complete=', d.get('complete'), 'truncated=', d.get('truncated'), 'requests=', d.get('totals', {}).get('requests'))"
rm -f /tmp/opencode/buckets-smoke.json
```
Expected: 200, 24 buckets, `truncated=false`, small payload (KB-scale); invalid query returns 400 with CORS; `/spend/logs/v2?page=1` still returns trimmed primitive metadata.

- [ ] **Step 4: Verify sidecar tests again**

Run: `python3 -m unittest ops/test_log_trim_proxy.py -v`
Expected: all tests OK.

---

### Task 8: Final verification, deploy, and live smoke

**Files:**
- No committed code changes expected.

- [ ] **Step 1: Run full local verification**

Run:
```bash
cd /opt/litellm/frontend-svelte
npm test
npm run check
npm run build
python3 -m unittest ops/test_log_trim_proxy.py -v
```
Expected: all tests pass, 0 errors/0 warnings, build succeeds.

- [ ] **Step 2: Bounded browser smoke**

Using the existing authenticated browser session (never print or re-enter the API key), verify against the local preview or live dashboard:
- Today shows 24 hourly Request volume/Success rate bars with hour-only labels and `Hourly (UTC)`; “Period before” hidden.
- 7d shows 32 six-hour bars with date+hour labels and 4–5 readable ticks, `6-hour (UTC)`.
- 30d stays daily with existing labels.
- Blocking `/spend/buckets` (or using an empty response) falls back to the daily chart without a blocking error.
- Top models by requests shows top 6 + Other, success/failed bars, and clicking a model filters Overview; selecting a model with no usage hides the chart; 0 console errors.

- [ ] **Step 3: Deploy frontend and verify live**

Run:
```bash
cd /opt/litellm/frontend-svelte
npm run deploy
```
Expected: Worker deploy succeeds (local wrangler OAuth). Then verify `https://aillm.gourl.my.id` serves the new build and repeat the live smoke for Today/7d/30d, Top models, and `/spend/buckets` payload size; confirm `/spend/logs/` trimming still works. If Cloudflare Workers Builds auto-deploy remains blocked by the deleted/rolled build token, note it and use local `npm run deploy`; do not expose tokens.

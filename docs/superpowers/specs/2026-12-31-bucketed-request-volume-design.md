# Bucketed Request Volume & Top Models for Overview (Option 2)

Date: 2026-12-31
Status: proposed
Scope: local sidecar (`ops/log-trim-proxy.py`), nginx route, and frontend Overview charts/API helper. No LiteLLM proxy/image/config changes.

## Intent

Overview's Request volume and Success rate charts use `/user/daily/activity`, which is daily-only. For Today (`24h`) the API returns one daily bucket; for `7d` it returns daily buckets. The default LiteLLM UI is also daily-only.

This change adds:

1. A small local aggregation endpoint to the existing spend-log sidecar so the browser receives tiny bucketed aggregates instead of downloading spend logs:
   - **Today (`24h`)**: 24 hourly buckets for the current UTC day.
   - **Last 7 days (`7d`)**: 6-hour buckets across the same 8-day UTC window used by the daily aggregate (32 buckets).
   - **30d**: stays on daily aggregate.
2. A **Top models by requests** chart on Overview, built from the daily aggregate's `model_groups` breakdown (top 6 model groups by request count, with success/failed split; rest folded into “Other”).

The sidecar aggregates server-side by reading `/spend/logs/v2` with the caller's `Authorization` header, so no database credentials or direct DB access are needed. If a bucket request fails, is empty, or is truncated, Overview falls back to the existing daily chart.

## Goals

- Today (`24h`) shows 24 hourly buckets; `7d` shows 32 six-hour buckets; `30d` remains daily.
- Browser payload stays tiny (aggregates only, no log rows/metadata) and is cached briefly server-side.
- Sidecar uses the existing LiteLLM `/spend/logs/v2` API with forwarded auth; no new secrets, no DB access, no LiteLLM changes.
- Optional model filter is honored (`model_group`).
- Bucket endpoint failure/empty/truncation falls back to the existing daily chart; no broken or empty chart UI.
- Overview shows a **Top models by requests** chart (top 6 + Other, success/failed split) for the active range/filter; hidden when there are no model request rows.
- KPI cards, provider/latency panels, and Request logs panel remain unchanged.
- Sidecar tests, frontend tests, `npm run check`, `npm run build`, and a live smoke test pass.

## Non-goals

- Bucketed data for `30d`.
- Restoring the `12h` option in Overview (endpoint accepts arbitrary `start`/`end` and `bucket`, so it can be added later).
- Previous-period bucket comparison line in v1 (KPI deltas still use daily previous-period totals; chart hides “Period before” in bucket mode).
- Direct Postgres queries or storing DB credentials in the sidecar.
- Client-side bulk log fetching.
- Top-models chart by spend/tokens (this chart is request-count only); no per-model latency chart.
- Changes to the default LiteLLM UI or backend.

## Approaches

1. **Client-side logs fetch** — browser fetches `/spend/logs/v2` pages and buckets in JS. Rejected: live Today is 5,234 rows / 6 pages × ~1.6 MB ≈ 9.6 MB; 7d is larger; heavy on mobile and repeated on range/model changes.
2. **Sidecar bucket aggregate** — new `GET /spend/buckets` on the existing local sidecar; it fetches logs server-side with forwarded auth, aggregates per bucket, caches briefly, and returns small JSON. Chosen: lightweight browser, no DB credentials, reuses LiteLLM auth/scoping.
3. **Sidecar direct Postgres query** — fast SQL `date_trunc` but requires DB credentials in the sidecar and bypasses LiteLLM auth/scoping. Rejected for security and schema coupling.

Chosen: **2**.

## Design

### 1. Sidecar endpoint

Route: `GET /spend/buckets?start=<ISO-UTC>&end=<ISO-UTC>&bucket=<minutes>[&model=<model_group>][&refresh=1]`

- Served by `log-trim-proxy.py` on `127.0.0.1:4001`; nginx gets a new exact location for `/spend/buckets` proxying to the sidecar (same proxy headers/timeouts as `/spend/logs/`).
- Existing `/spend/logs/` trim behavior, CORS/OPTIONS handling, and pass-through paths remain unchanged.
- Auth: forward the incoming `Authorization` header to LiteLLM. Missing/invalid auth returns LiteLLM's 401/403 JSON with CORS headers. The sidecar never logs `Authorization` or query strings; it logs only `GET /spend/buckets <status>`.
- Validation:
  - `start` and `end` required, ISO-8601 UTC (e.g. `2026-12-31T00:00:00Z`), `start < end`.
  - Window length ≤ 8 days (covers the 8-day `7d` UTC window; safety bound).
  - `bucket` required or defaults to `60`; allowed values `60` (hourly) or `360` (6-hour). Invalid → `400`.
  - Invalid input → `400` `{ "error": "..." }` with CORS headers.
- Upstream fetch:
  - `GET /spend/logs/v2?start_date=YYYY-MM-DD HH:MM:SS&end_date=YYYY-MM-DD HH:MM:SS&page=N&page_size=1000&sort_by=startTime&sort_order=asc` (+ `model_group=<model>` when `model` is provided).
  - Fetch page 1 first to learn `total_pages`; fetch remaining pages concurrently (max 4 workers).
  - Cap at `MAX_PAGES = 20` (20,000 rows). If `total_pages > 20`, fetch the first 20 pages and mark `truncated: true`; otherwise `truncated: false`.
  - Any upstream HTTP/network error returns the upstream status (HTTP errors) or `502` JSON `{ "error": "upstream unavailable" }`; error responses include CORS headers.
- Aggregation:
  - Bucket key = UTC epoch time floored to `bucket * 60` seconds (60 → `HH:00:00Z`; 360 → `00:00`, `06:00`, `12:00`, `18:00` UTC).
  - Row metrics: `requests += 1`; failure when `status` is `failure`/`error`/`failed` (case-insensitive) or `status_code >= 400` → `failed += 1`, else `successful += 1`; `spend += number(spend)`; `tokens += total_tokens` (fallback `prompt_tokens + completion_tokens`); include `promptTokens`, `completionTokens`, `cacheReadTokens` if available.
  - Return every bucket covering the requested window (24 hourly buckets for a 24h window; 32 six-hour buckets for the 8-day `7d` window), zero-filled for buckets without rows. If there are no requests at all, `totals.requests === 0` (frontend treats as no bucket data).
  - `totals` sums all returned buckets.
- Response shape:
  ```json
  {
    "start": "2026-12-24T00:00:00Z",
    "end": "2026-12-31T23:59:59Z",
    "bucketMinutes": 360,
    "buckets": [
      {
        "start": "2026-12-24T00:00:00Z",
        "requests": 12,
        "successful": 11,
        "failed": 1,
        "spend": 0.123,
        "tokens": 340,
        "promptTokens": 200,
        "completionTokens": 140,
        "cacheReadTokens": 100
      }
    ],
    "totals": {
      "requests": 12345,
      "successful": 12000,
      "failed": 345,
      "spend": 42.1,
      "tokens": 12345678
    },
    "complete": true,
    "pagesFetched": 12,
    "truncated": false
  }
  ```
- Cache:
  - In-memory dict keyed by `(start, end, bucket, model, sha256(authorization))`; TTL 30 seconds; max 32 entries (evict oldest); protected by a lock.
  - `refresh=1` bypasses cache read and updates the entry. Raw `Authorization` is never stored in the cache key.
- CORS: `OPTIONS /spend/buckets` → `204` with `Access-Control-Allow-Origin: *`, allowed methods, and requested/`Authorization, Content-Type` headers; all GET/error responses include `Access-Control-Allow-Origin: *`.

### 2. Frontend API and helpers

`src/types.ts`:
```ts
export interface UsageBucket {
  start: string;
  requests: number;
  successful: number;
  failed: number;
  spend: number;
  tokens: number;
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
}
export interface UsageBucketsResponse {
  start: string;
  end: string;
  bucketMinutes: number;
  buckets: UsageBucket[];
  totals: { requests: number; successful: number; failed: number; spend: number; tokens: number };
  complete: boolean;
  pagesFetched: number;
  truncated: boolean;
}
```

`src/lib/litellm.ts`:
```ts
export async function fetchUsageBuckets(
  config: ConnectionConfig,
  options: { start: string; end: string; bucketMinutes: 60 | 360; model?: string; refresh?: boolean },
): Promise<UsageBucketsResponse>
```
Builds `/spend/buckets?...` with `URLSearchParams`, calls `apiRequest<unknown>`, and normalizes numbers/defaults defensively. HTTP/network errors use existing `LiteLLMError` behavior.

`src/lib/overview.ts`:
```ts
export interface BucketSpec { start: string; end: string; bucketMinutes: 60 | 360; }
export function bucketSpecForRange(range: RangeKey, now?: number): BucketSpec | null
export function bucketsToDailyPoints(buckets: readonly UsageBucket[]): DailyPoint[]
export function resolveOverviewSeries(input: {
  daily: DailyPoint[];
  buckets: UsageBucket[] | null;
  bucketComplete?: boolean;
}): DailyPoint[]
```
- `bucketSpecForRange`:
  - `24h`: today UTC `00:00:00Z` → today `23:59:59Z`, `bucketMinutes: 60` (24 buckets).
  - `7d`: today−7 days UTC `00:00:00Z` → today `23:59:59Z`, `bucketMinutes: 360` (32 buckets; matches the current 8-date `7d` daily window).
  - Other ranges: `null` (use daily aggregate).
- `bucketsToDailyPoints`: maps each bucket `start` to `DailyPoint.date` (`requests`, `successful`, `failed`, `spend`, `totalTokens = tokens`, token breakdowns; `cached = 0`, `p50/p99 = 0`).
- `resolveOverviewSeries`: use mapped buckets only when `buckets` is non-empty, `bucketComplete !== false`, and the sum of bucket requests > 0; otherwise fall back to `daily`.

Top models helper:
```ts
export interface TopModelRow {
  name: string;
  requests: number;
  successful: number;
  failed: number;
  share: number; // 0-100 of total requests
  isOther: boolean;
}
export function topModelsByRequests(input: {
  daily: readonly DailyAggregate[];
  model: string;
  totals: DailyTotals;
  limit?: number; // default 6
}): TopModelRow[]
```
- `model !== "all"`: return a single row for the selected model using filtered `totals` (`requests`, `successful`, `failed`, `share: 100`) when `totals.requests > 0`; otherwise `[]`.
- `model === "all"`: roll up `model_groups` from the filtered `daily` aggregates, filter rows with `requests > 0`, sort by `requests` descending. Take top `limit` (default 6); if more model groups remain, fold their requests/successful/failed into one `Other` row (`isOther: true`). `share` = row.requests / totalRequests × 100 for each row (including Other). Return `[]` when total requests is 0.

### 3. Top models by requests chart

New component `src/components/TopModelsChart.svelte`:
```ts
let { rows, onSelectModel }: {
  rows: TopModelRow[];
  onSelectModel?: (name: string) => void;
} = $props();
```
- Custom dashboard styling (not an official UI clone): a panel titled **Top models by requests** with a small Success/Failed legend.
- Rows sorted by requests descending: model name, total requests, share %, and a horizontal bar whose length is `requests / maxRequests × 100%` of the widest row; inside the bar, the success portion uses the existing success/chart token and the failed portion uses `--chart-failed`.
- Each row with `!isOther` is clickable and calls `onSelectModel(name)` to filter Overview to that model; `Other` is not clickable.
- Renders nothing when `rows.length === 0` (parent also hides it).
- Overview computes `topModels = topModelsByRequests({ daily: aggregateDaily, model, totals: current, limit: 6 })`, renders `<TopModelsChart rows={topModels} onSelectModel={onModelChange} />` only in `usageState === "ready"` and when `topModels.length > 0`, placed between the Request volume/Success rate row and the Request logs panel.
- The chart uses daily `model_groups` breakdown for all ranges (Today/7d/30d); it does not depend on the bucket endpoint. Add a matching loading skeleton panel in the loading state.

### 4. Overview integration

- Fetch buckets only when `bucketSpecForRange(activeRange)` is non-null and the daily usage state is `"ready"` (or loading after data exists):
  - Window and bucket size come from `bucketSpecForRange(activeRange)`.
  - Model: `model === "all" ? undefined : model`.
  - Refetch on range/model/`data.generatedAt`/manual retry; use a request sequence guard so stale responses are ignored.
  - Manual retry passes `refresh: true` to bypass the 30s sidecar cache.
- Chart data:
  - `chartSeries = resolveOverviewSeries({ daily: toDailyPoints(daily), buckets: bucketPoints, bucketComplete: bucketResponse?.complete })`.
  - In bucket mode (24h or 7d, when buckets are used): `chartPreviousSeries = []`; hide the “Period before” legend.
  - Otherwise keep current daily `series` / `previousSeries`.
  - Request volume (`TrafficChart`) and Success rate (`SuccessRateChart`) both consume `chartSeries`; `errorSpark` derives from `chartSeries`.
  - Add a subtle label next to the Request volume title: `Hourly (UTC)` for 24h buckets, `6-hour (UTC)` for 7d buckets.
- Chart labels for multi-day buckets:
  - Update `TrafficChart` and `SuccessRateChart` date formatting:
    - If all points are on the same UTC date (Today hourly): show hour only (e.g. `12 AM`, `6 AM`).
    - If points span multiple days (7d 6-hour): show short date + hour (e.g. `Dec 24 12AM`, `Dec 25 6AM`); tooltips show full date + time (`Dec 24, 6:00 AM`).
    - Daily points (date length 10) keep the existing `dateLabel` behavior.
  - Tick labels for 32-bucket 7d view: use a small readable set (e.g. 4–5 ticks across the window) so dates are visible without crowding.
- Loading/error/fallback:
  - While buckets are loading, keep the daily chart visible (no layout jump).
  - If the bucket request fails, returns zero requests, is incomplete (`complete: false`), or is truncated (`truncated: true`), keep the daily chart (existing behavior) without showing a blocking error.
- KPI cards remain daily totals/deltas (unchanged); provider/latency panels and Request logs panel remain unchanged.
- `Overview.svelte` already receives `config`; no new props needed. `src/routes/+page.svelte` unchanged unless a retry token is passed.

### 5. Ops and host activation

- Update repo `ops/log-trim-proxy.py` and `ops/test_log_trim_proxy.py`.
- Add `ops/nginx-lane-buckets.conf` snippet:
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
- Update `ops/README.md` with installation/rollback steps and the new route.
- Host activation: backup `/etc/nginx/sites-available/lane.gourl.my.id.conf`, add the location, `nginx -t`, reload nginx; install updated sidecar to `/opt/litellm/log-trim-proxy.py`, restart `litellm-log-trim.service`.
- Verify via nginx: `OPTIONS /spend/buckets` returns 204 with CORS headers; authenticated `GET /spend/buckets?start=...&end=...&bucket=60|360` returns 200 with expected buckets and small payload; invalid params return 400; `/spend/logs/` trimming still works.
- Frontend: `npm test`, `npm run check`, `npm run build`, deploy Worker, confirm live version matches local build.

## Security and limits

- No secrets/tokens in logs, responses, or cache keys (hash Authorization only).
- Only aggregate metrics are returned; no log rows, metadata, request IDs, user info, or key aliases.
- Auth is delegated to LiteLLM by forwarding `Authorization`; the sidecar does not bypass permissions or query the database.
- Bounded work: window ≤ 8 days, max 20 upstream pages, request timeout 30s, cache TTL 30s / max 32 entries.
- Follow `/opt/litellm/AGENTS.md`: never print/expose credentials or PII.

## Verification

- Sidecar unit/integration tests (`python3 -m unittest ops/test_log_trim_proxy.py -v`):
  - UTC bucket bucketing for 60-minute and 360-minute buckets, failure detection (status and status_code), spend/token sums, zero-bucket fill, empty result.
  - Validation errors (missing/invalid start/end, start ≥ end, window > 8 days, invalid bucket).
  - Pagination: page 1 then parallel pages, page_size=1000, sort asc, model_group forwarding, max-pages cap/truncated.
  - Cache hit/TTL/refresh bypass and CORS OPTIONS/error headers.
  - Existing trim tests still pass.
- Frontend tests (`npm test`):
  - `bucketSpecForRange` for 24h/7d/30d/12h (UTC bounds and bucket size).
  - `bucketsToDailyPoints`, `resolveOverviewSeries` fallback on null/empty/incomplete/zero-request.
  - `fetchUsageBuckets` query params/model/refresh and error handling.
  - `topModelsByRequests`: sort by requests, top 6 + Other fold, share calculation, zero-request empty result, single-row model filter behavior.
- `npm run check` (0 errors/0 warnings), `npm run build`.
- Bounded Playwright smoke against local preview + mock endpoint:
  - Today shows 24 hourly bars with hour labels; 7d shows 32 six-hour bars with date+hour labels; 30d unchanged; bucket failure falls back to daily chart.
  - Top models by requests chart renders bars, success/failed split, top 6 + Other, and clicking a model filters Overview; hidden when no requests; 0 console errors.
- Live check: `https://aillm.gourl.my.id` Today/7d charts use buckets; top models chart renders; `/spend/buckets` payload is small (~KB); `/spend/logs/` still trimmed.

## Calls made in this spec (confirm if different)

- Endpoint path is `GET /spend/buckets` with a new exact nginx location; sidecar name remains `litellm-log-trim.service`.
- Bucket sizes: `24h` → 60 minutes (24 buckets); `7d` → 360 minutes (32 buckets over the current 8-day UTC window); `30d` stays daily.
- Buckets are UTC-aligned; browser labels use local time with date+hour for multi-day buckets.
- Previous-period line is hidden in bucket mode; KPI deltas remain daily.
- Sidecar aggregates by fetching `/spend/logs/v2` server-side with forwarded auth (no direct DB access).
- Fallback to daily chart on bucket error/empty/truncated; no partial-bucket chart.
- Cache TTL 30s, max 32 entries, `refresh=1` bypass.
- Top models chart uses daily `model_groups` breakdown (no bucket endpoint dependency), shows top 6 + Other by request count with success/failed split, and clicking a model filters Overview to that model; hidden when there are no requests.

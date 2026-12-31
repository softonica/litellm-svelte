# Connection & Logs Performance Optimization

Date: 2026-12-31
Status: implemented — revised to default UI parity
Scope: `frontend-svelte` + local backend trim proxy (nginx/LiteLLM boundary)

## Revision: default UI parity

After the initial proposal, the direction changed to **follow the default LiteLLM UI log logic to stay light**. Where the sections below conflict with this revision, this revision wins.

Implemented behavior:

- **Core + recent logs only on connect.** `loadCoreData` loads the non-log endpoints; the store makes exactly one recent-logs request (`/spend/logs/v2?page=1&page_size=50`, 60-day window). There is no full-range bulk fetch, no lazy range-log store, and no `ensureRangeLogs` / `logsLoading` / `logsError` state.
- **Ranges.** Dashboard range defaults to `7d`; Logs page range defaults to `24h` and persists separately as `litellm-logs-range`. `12h` remains selectable, but there is no one-time `12h` migration.
- **Overview.** Charts and KPIs use the `/user/daily/activity` daily aggregate (with recent-log fallback for filtered views where needed). Request volume uses `TrafficChart` in `mode="status"` (success vs failed). The Latency P50/P99 card was removed. Project/error/expensive/model tables use the recent 50 logs.
- **Logs page.** Server-side pagination via `fetchLogsPage` with `page_size` 25 (default), 50, or 100; server-side search, status/model/cache filters, and sorting; retry and page controls. `fetchLogs`, `loadLiveData`, and `LogFetchResult` were removed. Export covers the current page.
- **Other pages.** Keys/Models/Layout derive their period stats from `app.recentLogs`; Header, CommandPalette, and Keys project names also use recent logs. No page requests full-range logs.
- **Sidecar trim remains.** `ops/log-trim-proxy.py` still strips non-primitive `metadata` from `/spend/logs/` list responses; host activation remains deferred to merge/deploy.

Revised verification (completed in the isolated worktree):

- `npm test` (7 tests), `npm run check` (0 errors / 0 warnings), `npm run build` (success).
- Bounded Playwright smoke against the local preview + forward proxy + sidecar: fresh connect rendered the Overview shell in <1s, made exactly one `/spend/logs/v2` request with `page_size=50`, showed Request volume + Success rate and no Latency card; Logs page requested `page_size=25`, and status filter (`status_filter=failure`), sort (`sort_by=spend`), and next page (`page=2`) produced the expected server-side query params; zero console errors.

## Intent

Initial connection to the LiteLLM backend currently takes ~11 seconds and downloads ~122 MB before the dashboard becomes usable. Almost all of that is the bulk `/spend/logs/v2` fetch (10 pages × 1,000 rows × ~13 MB) plus heavy `metadata` that the frontend discards.

This change makes connection feel immediate and cuts the default data volume:

1. Render the dashboard as soon as lightweight core data is ready; load logs progressively.
2. Lazy-load logs: Overview uses daily aggregates + recent logs; the Logs page loads full range logs on demand.
3. Fetch logs only for the selected range (+ previous comparison window), add a **12h** range, and make **12h the default**.
4. Strip unused heavy metadata from `/spend/logs/v2` responses at the local proxy boundary.

## Goals

- Dashboard shell renders after core endpoints only; logs no longer block first paint.
- Default range is `12h` for new and existing sessions (one-time migration).
- `12h` produces 12 hourly buckets, with previous-12h comparison working like 24h today.
- Overview charts for 7d/30d come from `/user/daily/activity` (already loaded in core); log-dependent tables use recent logs until full logs are requested.
- Logs page fetches full logs for the active range lazily, with loading/error/empty states.
- `/spend/logs/v2` payload drops by roughly 90% (measured baseline: 13.07 MB → expected ~1.2 MB per 1,000-row page) without losing any field the UI uses.
- `svelte-check`: 0 errors, 0 warnings; no regression in existing dashboard features.

## Non-goals

- No page redesign, chart style change, or new analytics features.
- No change to LiteLLM routing, model config, caching, keys, or database schema.
- No change to authentication, CORS, or streaming behavior (`/v1/chat/completions` SSE stays direct to LiteLLM).
- No change to log retention or LiteLLM logging configuration.
- No new frontend dependencies or test framework.

## Baseline (measured 2026-12-31, local `127.0.0.1:4000`)

| Step | Payload | Time |
| --- | ---: | ---: |
| `/health/readiness` (awaited first) | 37 B | 0.03 s |
| `/user/daily/activity` | 264 KB | 0.13 s |
| `/v2/model/info` | 219 KB | 0.06 s |
| `/public/providers/fields` | 92 KB | 0.003 s |
| 12 other non-log endpoints | < 6 KB each | < 0.03 s |
| `/spend/logs/v2` (9,274 logs, 10 pages) | **122.3 MB** | **11.65 s** (page 1: 1.68 s; pages 2–10 parallel: 9.97 s) |

`/spend/logs/v2` page 1 is 13.07 MB; `metadata` alone is 12.03 MB, of which `metadata.model_map_information` is 8.98 MB. `normalizeLog` in `src/lib/litellm.ts` keeps only primitive metadata values and drops nested objects/arrays, so most of the downloaded metadata is never used.

## Approaches

### A. Connection/data loading

1. **Keep `loadLiveData` monolithic; only add 12h** — still blocks the UI on all log pages; rejected.
2. **Split core data + progressive logs** — `connect()` awaits core endpoints only, renders the shell, then loads recent/range logs in the background; chosen.
3. **Server-side dashboard summary endpoint** — requires backend work and new API surface; out of scope.

Chosen: **2**.

### B. Log fetching & ranges

1. **Keep fetching 60 days / 10 pages on connect** — baseline problem; rejected.
2. **Range-scoped lazy fetch** — fetch logs for selected range + previous window, use recent page for Overview, full range logs only on demand (Logs page / 12h–24h charts / log-dependent filters); add `12h` default; chosen.
3. **Infinite scroll only** — does not fix initial connection; rejected.

Chosen: **2**.

### C. Metadata trimming

1. **Patch LiteLLM upstream/image** — works but creates a custom image to rebuild and maintain on every upgrade; rejected.
2. **Nginx `sub_filter`** — nginx has no JSON-aware module (no njs/lua); string replacement is fragile; rejected.
3. **Local trim sidecar behind nginx `/spend/logs/`** — small localhost service forwards spend-log list requests to LiteLLM and strips non-primitive metadata; nginx routes only `/spend/logs/` through it; chosen.
4. **Cloudflare Worker proxy** — adds routing, streaming, and key-passthrough complexity; rejected.

Chosen: **3**.

## Design

### 1. Progressive connect

Split data loading in `src/lib/litellm.ts`:

- `loadCoreData(config): Promise<DashboardData>` — calls `/health/readiness` first (existing behavior), then the 14 non-log endpoints in parallel:
  `/user/daily/activity` (60-day window for daily + model breakdown), `/v2/model/info`, `/v1/models`, `/key/list`, `/team/list`, `/user/list`, `/budget/list`, `/credentials`, `/public/providers/fields`, `/config/pass_through_endpoint`, `/health/latest`, `/health/deployment_warnings`, `/router/settings`, `/model/deprecations`.
  Returns core data with `logs: []`; no `/spend/logs/v2` call.
- `fetchLogs(config, window, options)` — fetches `/spend/logs/v2` for a date window, normalizes rows to `RequestLog[]`, returns `{ logs, total, pagesFetched, truncated }`. Default `page_size=1000`, `maxPages=10`; `truncated` is true when `total_pages > maxPages`.
- `fetchRecentLogs(config, limit = 200)` — one request (`page=1&page_size=200`, 60-day window, newest first) normalized to `RequestLog[]`.
- Keep `loadLiveData` only as a compatibility wrapper if needed by tests/scripts; app flows use the split functions.

Store changes in `src/lib/app.svelte.ts`:

- `app.data: DashboardData` keeps core data; `app.data.logs` holds full range logs once loaded.
- New state: `recentLogs`, `logsLoading`, `logsError`, `logsRange: RangeKey | null`, `recentLogsLoading`.
- `connect(config)`:
  1. `app.loading = true`; await `loadCoreData(normalized)`.
  2. Set `app.data`, `app.connected = true`, persist connection, stop `app.loading`.
  3. Start background loads without awaiting: `loadRecentLogs()`; and `ensureRangeLogs(app.range)` when range is `12h`/`24h` (charts need hourly logs).
- `refreshLive()` reloads core and recent logs; if full range logs are loaded for the current range, reload them too. Does not block shell on logs.
- `ensureRangeLogs(range)` deduplicates in-flight requests and ignores stale responses (request sequence counter). If `logsRange === range` and data is fresh, reuse.
- `ensureRecentLogs()` loads latest 200 logs once; invalidated on manual refresh.
- On range change: update `app.range`; if range is `12h`/`24h`, or the active page is Logs, or a log-derived project filter is active, call `ensureRangeLogs(range)`; otherwise Overview continues using daily aggregates + recent logs.
- Error handling: core failure still fails connect with existing error UI; logs failure sets `logsError`, shows non-blocking banner/toast, and keeps the shell usable. `partialErrors` continues to collect endpoint-level failures.

UI behavior:

- `ConnectScreen` spinner ends after core connect; no waiting for logs.
- `+layout.svelte` shows a subtle "Loading request logs…" indicator when `logsLoading` (existing top loading bar or header badge); existing reconnect-on-mount (`litellm-was-live`) uses the same progressive flow.
- Overview/Logs and log-dependent panels render loading placeholders (same card height, `animate-pulse` + text) instead of blank/zero data while logs are loading.

### 2. Lazy logs

Data sources by view:

| View | Required data | When loaded |
| --- | --- | --- |
| Dashboard shell, models, keys, teams, users, budgets, health | core (no logs) | awaited on connect |
| Overview charts 7d/30d (no project filter) | `data.daily` / `data.dailyByModel` | immediate from core |
| Overview charts 12h/24h | full range logs (current + previous window) | background on connect/range change |
| Overview charts with project filter (7d/30d) | full range logs (existing fallback `dailyFromLogs`) | trigger `ensureRangeLogs(range)` when project filter is active |
| Overview tables (Projects, Recent errors, Most expensive, Top models) | `recentLogs` until full range logs exist, then range logs | background on connect |
| Logs page | full range logs | `ensureRangeLogs(range)` on mount and range change |
| Keys/Models/Teams/Users period stats | full range logs (existing `filterByPeriod(app.data.logs)`) | `ensureRangeLogs(range)` on mount if not loaded; show loading state |

Behavior:

- Overview keeps its existing "latest page loaded" wording when showing recent logs; once full range logs are loaded, tables use them.
- Logs page shows loading state while `logsLoading` and a retry button on `logsError`; filters/search remain disabled until data exists.
- Switching ranges does not clear already-rendered core data; log-derived panels show loading until the new range resolves.
- Stale responses from an older range are discarded via request sequence; no duplicate requests when multiple components call `ensureRangeLogs` simultaneously.
- Cap behavior stays at 10 pages (10,000 logs); when `truncated`, show a note that only the latest 10,000 requests in the range are loaded.

### 3. Range model, 12h default, range-scoped log windows

Types and helpers:

- `RangeKey = '12h' | '24h' | '7d' | '30d'` in `src/types.ts`.
- `RangeSelect.svelte` options in order: `12h` → "Last 12 hours", `24h` → "Last 24 hours", `7d` → "Last 7 days", `30d` → "Last 30 days".
- `src/lib/analytics.ts`:
  - Add `rangeHours(range)` / `rangeWindowMs(range)`: 12h → 12h, 24h → 24h, 7d → 7d, 30d → 30d.
  - `filterByPeriod(logs, range, previous)` handles `12h`: current `[now - 12h, now)`, previous `[now - 24h, now - 12h)`.
  - `hourlyFromLogs(logs, endTime = Date.now(), hours = 24)` builds `hours` buckets; 12h uses 12 buckets, 24h keeps 24.
  - `pointsForRange` / `rangeDays` remain for daily aggregates (`7d`/`30d` only); `12h`/`24h` never use daily points.
- `Overview.svelte`:
  - `range === '12h'`: current series = `hourlyFromLogs(logs, Date.now(), 12)`; previous = `hourlyFromLogs(previousLogs, Date.now() - 12h, 12)`.
  - `hasAggregateSeries` stays false for 12h/24h; true for 7d/30d when daily/modelDaily exists.
- Default + migration:
  - `initialRange()` fallback becomes `'12h'`; valid values list includes `'12h'`.
  - One-time migration: if `litellm-range-default-12h` flag is absent, set range to `'12h'` and write the flag (so existing users with saved `30d`/`24h` also get the new lighter default once); subsequent explicit user choices persist normally.
- Log query windows (`logsQueryWindow(range)` = current range + previous range):

| Range | Log window fetched | Rationale |
| --- | --- | --- |
| 12h (default) | 24h | current 12h + previous 12h; half of 24h-range window, far lighter than 60 days |
| 24h | 48h | current 24h + previous 24h |
| 7d | 14d | current 7d + previous 7d (for project-filter fallback / comparisons) |
| 30d | 60d | current 30d + previous 30d |

- Daily aggregate API remains a 60-day window (needed for 7d/30d previous period and model breakdown); it is small (~264 KB) and part of core.

### 4. Trim heavy metadata at the proxy boundary

Add a small localhost-only trim service:

- File: `/opt/litellm/log-trim-proxy.py` (Python standard library; no new dependencies), systemd unit `litellm-log-trim.service`, bound to `127.0.0.1:4001`.
- Nginx `/etc/nginx/sites-available/lane.gourl.my.id.conf`: add `location ^~ /spend/logs/` proxying to `http://127.0.0.1:4001` with the same headers/timeouts; keep `location /` direct to `http://127.0.0.1:4000` so streaming and all other API paths are untouched.

Sidecar behavior:

- Forward method, path, query string, `Authorization`, and relevant request headers to `http://127.0.0.1:4000` with a 30s timeout.
- Trim only list responses: `GET /spend/logs/v2` and `GET /spend/logs/ui` (exact list path; `/spend/logs/ui/{request_id}` detail passes through unchanged).
- If upstream returns 2xx JSON with a `data` array: for each row whose `metadata` is an object, keep only entries whose value is `string`, `number`, `boolean`, or `null`; drop nested objects/arrays (e.g. `model_map_information`, `usage_object`, `additional_usage_values`, `cost_breakdown`, `error_information`). Drop `metadata` if empty. Preserve all row fields, top-level pagination fields (`total`, `page`, `page_size`, `total_pages`), status codes, and non-JSON/error responses unchanged.
- This matches the existing `normalizeLog` contract: every metadata field used by the UI is primitive (`status`, `status_code`, `key_alias`, `provider`, `project`, `project_id`, `user_api_key_project`, `team_alias`, `environment`, `time_to_first_token`, `error`, `exception`, `trace_id`, etc.), and the LogDrawer metadata tab already displays primitive metadata only.
- Never log request/response bodies or `Authorization` headers; bind only to loopback; nginx `cloudflare_only` guard remains the public entry.
- Deployment: backup nginx config, `nginx -t`, reload nginx, enable/start systemd service; verify all other paths still hit LiteLLM directly.

Expected effect (verify after implementation): page 1 drops from 13.07 MB to ~1.2 MB (metadata 12.03 MB → ~0.1–0.3 MB), 10 pages from 122 MB to ~12 MB; combined with 12h default the default log window is ~24h (roughly half of current 24h data) and no longer blocks first paint.

## Files touched (expected)

Frontend:

- `src/types.ts` — `RangeKey`, log state/result types as needed.
- `src/lib/analytics.ts` — range helpers, `12h` filter, `hourlyFromLogs` hours param.
- `src/lib/litellm.ts` — split `loadCoreData` / `fetchLogs` / `fetchRecentLogs`; keep normalization.
- `src/lib/app.svelte.ts` — progressive connect, log state, `ensureRangeLogs`/`ensureRecentLogs`, default migration.
- `src/routes/+layout.svelte` — logs loading indicator, navigation/range triggers, reconnect flow.
- `src/routes/+page.svelte`, `src/routes/logs/+page.svelte`, and log-dependent routes — pass loading/error state and trigger lazy loads.
- `src/components/ConnectScreen.svelte`, `Overview.svelte`, `Logs.svelte`, `RangeSelect.svelte` — loading states, 12h option, data source selection.
- Other routes using `filterByPeriod(app.data.logs, ...)` (`keys`, `models`, `teams`, `users`) — ensure logs/loading state.

Backend/ops:

- `/opt/litellm/log-trim-proxy.py` + systemd unit `litellm-log-trim.service`.
- `/etc/nginx/sites-available/lane.gourl.my.id.conf` — `/spend/logs/` location to sidecar (backup before edit).

## Verification

- `npm run check` → 0 errors, 0 warnings; `npm run build`.
- Deploy to `aillm.gourl.my.id`; confirm live `_app/version.json` matches local build.
- Playwright smoke test (production build):
  - Fresh storage → default range shows "Last 12 hours"; 12 hourly buckets in Request volume, Success rate, Latency; previous-12h comparison renders.
  - Existing storage with `30d`/`24h` → migrated once to `12h`; user can still select 24h/7d/30d and choice persists.
  - Connect shell appears before logs finish; logs loading indicator resolves; no zero-data flash or layout jump.
  - Overview 7d/30d charts render from daily aggregates immediately; 12h/24h charts and tables load after range logs; project filter triggers range logs.
  - Logs page loads range logs lazily; range switch triggers correct window; stale responses ignored; loading/error/retry states work.
  - Core failure still shows connect error; logs failure leaves shell usable with banner/toast.
- Backend checks:
  - `curl` `/spend/logs/v2` through nginx/`lane.gourl.my.id` (or local 4001): response has no `metadata.model_map_information`/nested metadata, primitive metadata intact, pagination fields unchanged; compare normalized sample row before/after.
  - `/spend/logs/ui/{request_id}` and `/v1/chat/completions` streaming still pass through unchanged.
  - Measure page 1 and total log payload/time before/after; confirm expected reduction.
- Zero app console errors; clean up any temp test data.

## Rollback

- Frontend: redeploy previous build/commit.
- Backend: restore nginx config backup (`nginx -t && systemctl reload nginx`), stop/disable `litellm-log-trim.service`; no data/schema migration to undo.

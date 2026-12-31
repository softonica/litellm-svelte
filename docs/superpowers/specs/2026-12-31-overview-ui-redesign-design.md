# Overview UI Redesign — Default Usage & Logs Parity

Date: 2026-12-31
Status: proposed
Scope: `frontend-svelte` Overview page UI + its frontend data mapping/tests. No backend, LiteLLM proxy, nginx, or other pages (except removing dead project UI).

## Intent

The Overview currently renders UI that is not backed by data: synthetic zero-filled days for dates with no usage, KPI cards/charts with zeros and flat sparklines, a "Gateway is stable" banner with no requests, a Projects table built from recent-log metadata that is `Unassigned` on live logs, an empty Spend by provider panel, and P50/P99/cache cards derived from 50 recent logs.

The user wants the Overview redesigned to follow the default LiteLLM UI logic (`/ui/usage` Overview and `/ui/logs/` Request logs):

- Only show sections that have data in the selected range/filter.
- Use the same data logic as the default usage Overview (`/user/daily/activity` metadata + breakdown).
- Replace the old log tables with a default-logs-style Request logs panel in the Overview.

This is a UI redesign only; system/data logic mirrors the default UI and no backend changes are made.

## Findings: default UI logic

Observed from live responses and upstream source (`litellm-upstream/litellm/ui/litellm-dashboard/src/app/(dashboard)/usage` and `logs`):

- **Daily activity response** — `/user/daily/activity` returns `results[]` only for dates with usage (live 60-day range returned 3 days: Dec 29–31) plus `metadata` with range totals: `total_spend`, `total_api_requests`, `total_successful_requests`, `total_failed_requests`, `total_tokens`, `total_prompt_tokens`, `total_completion_tokens`, `total_cache_read_input_tokens`, `total_cache_creation_input_tokens`, `total_response_time_ms`, `total_timed_requests`. Each result carries `breakdown` dimensions: `models`, `model_groups`, `providers`, `api_keys`, `mcp_servers`, `endpoints`, `entities`.
- **Usage Overview sections**:
  - Stat strip: Spend; Total Requests with ok/failed counts; Total Tokens with cache-read hint and token breakdown; Avg cost/request; Avg latency with success-rate hint. Sparklines render only when there is more than one daily point.
  - Daily usage stacked chart by model (metric toggle Spend/Tokens/Requests, top 8 + Other) and top-models leaderboard.
  - Top Agents (conditional), Spend by Provider (share bar only when spend > 0), Top Virtual Keys, Top Users by Spend, Gateway Requests by Endpoint (panel rendered only when route rows exist).
- **Empty/loading behavior**:
  - Loading shows pending/skeleton states, not zeros.
  - Failed aggregate request renders an error state with Retry.
  - Chart/leaderboard only uses dates returned by the API; empty message `No usage in this range`.
  - Provider table empty message `No provider usage data`; top users `No user activity in this date range`; top agents `No agent traffic in this range`.
  - Gateway-by-endpoint panel is omitted entirely when there are no route rows.
- **Logs UI (`/ui/logs/`)**:
  - Request logs panel with server-side pagination (default 50), sorting, search, filters (status, cache, model, key alias, user, team, credential, span type, error code), time range picker (default last 24 hours) with timezone, Live Tail (default on, 15s refresh on page 0), Hide health checks toggle, Reset filters, Export, Refresh.
  - Columns include Time, Type, Status, Session ID, Request ID, Cost, model/tokens/latency/user/key details.
  - Row click opens a log detail drawer.
  - Explicit loading/error-with-retry and two empty states: unfiltered (`No request logs`) vs filtered (`No matching logs`).

## Current Overview gaps ("UI tanpa data")

- `normalizeDaily` starts from `dailyFromLogs(logs, 60)` and fills missing dates with `emptyPoint`; `pointsForRange` slices the last N days. Because the aggregate API returns only dates with usage, charts plot placeholder zero days. `dailyByModel` zero-fills the same way.
- Only `model_groups` is parsed; `providers`, `api_keys`, metadata totals, cache read/write tokens, response time/timed requests are ignored.
- Incident banner always says "Gateway is stable", even with zero requests.
- KPI cards show `0`, `0.00%`, `$0.00`, flat sparklines and `0.0%` deltas with no data; `previousLogs` is always `[]` on Overview.
- Request volume and Success rate panels render empty axes/zero series when there is no data.
- Projects table comes from recent-log `metadata.project` (live logs are all `Unassigned`); Top models lists configured models with zero requests; Spend by provider is derived from 50 recent logs and renders empty with `$0.00`; P50/P99/Cache card shows `0ms / 0.0%` from recent logs.
- Recent-logs loading is not represented; tables can flash empty states before logs arrive.
- Old log tabs (Projects / Recent errors / Most expensive / Top models) do not match the default logs UI.

## Goals

- Overview renders only sections backed by data in the selected range/filter.
- Stat strip, chart, top models, providers, and top keys are driven by `/user/daily/activity` results + breakdown, using the same fields as the default usage Overview.
- Charts never synthesize dates with no data.
- No "Gateway is stable", zero KPI cards, empty charts, or empty panels when there is no data; a single clear empty state is shown instead.
- KPI values are computed from the filtered daily results for the selected range (same values as the default UI's metadata totals for that range).
- Loading uses skeleton/pending states; failed aggregate load shows an error state with Retry.
- Overview includes a default-logs-style Request logs panel (server-side page, search/filter/sort/pagination, time range default 24h, row details) that replaces the old Projects/Recent errors/Most expensive/Top models tables and the old latency/cache card.
- No bulk log fetch: the logs panel uses the existing `fetchLogsPage` one page at a time.
- `svelte-check` 0 errors/0 warnings, tests updated, build succeeds.

## Non-goals

- Backend, LiteLLM proxy, nginx/sidecar, database, or log-retention changes.
- New API endpoints or backend aggregation logic.
- Changes to other pages (Models, Keys, Logs page, etc.) beyond shared frontend types/helpers needed for Overview.
- Copying the default UI's visual theme; Overview keeps the current dark design tokens/components while following default UI information architecture and data logic.
- Audit logs / deleted keys / deleted teams tabs, Top Users, Top Agents, or prompt-caching tabs (their endpoints/data are not currently loaded in this dashboard).
- Live Tail polling in the Overview logs panel (default logs page has it; Overview uses manual Refresh to avoid background requests).

## Constraints

- Use existing endpoints: `/user/daily/activity` (already loaded by `loadCoreData`) and `/spend/logs/v2` via `fetchLogsPage`; `/key/list` data is available for alias lookup.
- Logs panel makes one page request per query (default `page_size=25`, range `24h`), no full-range fetch. Existing `recentLogs` fetch (`page_size=50`) stays for Header/Sidebar/CommandPalette.
- Security: never render raw API key hashes/tokens; show alias or masked id. No secrets/PII in UI, exports, or logs.
- Reuse existing components/tokens (`panel`, `data-table`, `EmptyState`, `Sparkline`, `ProviderMark`, `LogDrawer`, `SearchField`, `FilterPanel`) and add no new dependencies.
- Keep the Overview's existing dark visual language; "redesign" means structure, sections, and empty/loading behavior.

## Approaches

1. **Patch empty states on the current Overview** — hide panels when `logs`/`daily` are empty, but keep synthetic zero-filled series and recent-log-derived provider/latency panels. Smallest diff, but data logic stays inconsistent with the default UI and old log tables remain. Rejected.
2. **Rebuild Overview around default usage + logs logic** — parse the full daily activity response (metadata + breakdown), render default-UI-style sections only when backed by data, and replace the old log tabs with a server-side Request logs panel based on `fetchLogsPage`. Fits "UI redesign with default UI logic" and keeps payloads light. Chosen.
3. **Full clone of default Usage + Logs pages** — all usage tabs (models, prompt caching, key/user activity, MCP, endpoints, errors, reconciliation) and all logs tabs (audit, deleted keys/teams, live tail). Too large and requires endpoints not currently loaded. Rejected.

Chosen: **2**.

## Design

### 1. Data mapping (frontend only)

Extend `src/types.ts` and `src/lib/litellm.ts`:

- `DailyMetrics`: `spend`, `requests`, `successful`, `failed`, `tokens`, `promptTokens`, `completionTokens`, `cacheReadTokens`, `cacheCreationTokens`, `responseTimeMs`, `timedRequests`.
- `DailyBreakdownEntry { metrics: DailyMetrics; metadata: { keyAlias?: string; keyExists?: boolean } }`.
- `DailyBreakdown { models, modelGroups, providers, apiKeys }` (map name → entry).
- `DailyAggregate { date: string; metrics: DailyMetrics; breakdown: DailyBreakdown }`.
- `DailyTotals` from response metadata: `spend`, `requests`, `successful`, `failed`, `tokens`, `promptTokens`, `completionTokens`, `cacheReadTokens`, `cacheCreationTokens`, `responseTimeMs`, `timedRequests`.
- `normalizeDaily(payload)` returns `{ daily: DailyAggregate[]; totals: DailyTotals; breakdownByModel: Record<string, DailyAggregate[]> }`:
  - **Only dates returned by the API**, sorted ascending; no `dailyFromLogs`/`emptyPoint` gap filling for aggregate series.
  - Parse `breakdown.model_groups`, `breakdown.models`, `breakdown.providers`, `breakdown.api_keys` (metrics + key metadata alias/existence).
  - `breakdownByModel` is derived from each day's `model_groups` entry; a model appears only on dates where it has an entry.
- Add `dailyTotals` to `DashboardData`; replace `daily`/`dailyByModel` with the new aggregate shape. `dailyFromLogs` stays only for non-Overview helpers/tests.
- `loadCoreData` keeps the same `/user/daily/activity` request (60-day window, `page_size=1000`, `include_current_utc_day=true`); no new endpoints.
- Range filter helper `filterDailyRange(daily, range, now)` keeps only dates inside the selected window (no padding). For a model filter, use `breakdownByModel[model]`; stat totals are computed by summing the filtered daily results for the selected range (equivalent to the default UI's metadata totals for that range). The response metadata totals are retained for the full loaded window but are not used directly for narrower Overview ranges.

### 2. Overview page composition

Header/filter bar (current visual style):

- Model filter (existing; options from `data.models`).
- Range selector: **Today (`24h`), `7d`, `30d`** for Overview. `12h` is removed from the Overview selector (day-granular, like default usage); a saved `12h` falls back to Today on Overview. Other pages keep their existing range options.
- Remove project filter badge and incident banner ("Gateway is stable").
- Export CSV button acts on the Request logs panel and is disabled when there are no log rows.

Page-level states:

- Initial loading with no data: skeleton blocks for stat strip/chart/logs — no zeros.
- Daily activity failed (`partialErrors` includes Daily activity): error state with Retry (refresh) instead of empty sections.
- Refresh with existing data: keep data visible with a subtle loading indicator (default UI keeps data while refetching).
- No daily results after range/filter: single `EmptyState` ("No usage in this range") with the active range/filter hint; hide stat strip, chart, provider, and top-key panels.

Stat strip (4 cells, existing panel styling):

1. **Spend** — `totals.spend`; sparkline of daily spend only when ≥2 returned days.
2. **Total requests** — `totals.requests`, subline `X ok · Y failed`; sparkline daily requests only when ≥2 days.
3. **Total tokens** — `totals.tokens`, subline `X cache read`; sparkline daily tokens only when ≥2 days.
4. **Avg cost / request + Avg latency** — `spend / requests`, `responseTimeMs / timedRequests` (or `—`); hint `success rate X%` when available.

No percent-change arrows/deltas (default stat strip has none; previous-period aggregates are not loaded). No flat zero sparkline.

Daily usage chart + top models (new `UsageBreakdownChart.svelte`):

- Stacked bars per returned date, stacked by top 8 `model_groups` + `Other`.
- Metric toggle: Spend / Tokens / Requests.
- Uses only dates present in filtered results; no synthetic days.
- Tooltip shows date, series values, and day total.
- Top-models leaderboard below (top 10 by selected metric, rows with value > 0): model name, share %, metric value.
- Panel hidden when there are no results.

Spend by Provider panel:

- Aggregated from `breakdown.providers` across filtered dates.
- Columns: Provider, Spend, Requests, Successful, Failed, Tokens; share bar only when total spend > 0.
- Unknown and zero-spend rows hidden by default with small toggles (`Show unknown`, `Show zero spend`) matching default UI.
- Panel hidden when no provider rows remain.

Top Virtual Keys panel:

- Aggregated from `breakdown.api_keys`; top 5 by spend, rows with requests > 0.
- Show key alias from breakdown metadata when present, else masked key id (`first 8 chars…`); never render the full key token/hash.
- Columns: Key, Spend, Requests (plus Successful/Failed if space allows).
- Panel hidden when no rows.

Request logs panel (replaces old log UI):

- New `OverviewLogs.svelte` modeled on `/ui/logs/` Request logs panel, compact for Overview.
- Data: `fetchLogsPage(config, logsRange, query)` server-side, one page per request; default `pageSize=25`, default range `24h`; page sizes 25/50/100; debounced search (300ms); status (All/Success/Failure), model, cache (All/Hit/Miss) filters; server-side sorting (time/cost/latency/tokens); manual Refresh; export current page; row click opens existing `LogDrawer`.
- Columns (default-logs-inspired, limited to available fields): Time, Status, Model, Request ID, Tokens, Latency, Spend, Key alias.
- Toolbar reuses existing `SearchField`/`FilterPanel` patterns and range control.
- States:
  - Loading: skeleton rows.
  - Error: inline error + Retry.
  - Unfiltered query returns zero rows: hide the whole Request logs section (no empty table/pagination chrome).
  - Filter/search yields zero rows: keep panel visible with "No logs match these filters" + Reset filters.
- No live tail polling in Overview (manual Refresh only).

Removed from Overview:

- Incident banner, Projects tab/table, Recent errors / Most expensive / Top models tabs, P50/P99/Cache hit rate panel, KPI delta arrows, synthetic zero days, `previousLogs` prop usage.
- Project filter from Overview, plus the Projects list in Sidebar/CommandPalette (it only surfaces `Unassigned` on live logs; clicking it would become dead UI).

### 3. Empty/loading/error matrix

| Condition | Overview UI |
| --- | --- |
| Initial load, no data yet | Skeletons for stat strip/chart/logs; no zeros |
| Daily activity request failed | Error state + Retry |
| No daily results for range/filter | Single EmptyState; no stat strip/chart/provider/key panels |
| Daily results present | Stat strip; chart + top models; provider panel if rows; top keys if rows |
| Fewer than 2 daily points | No sparklines; chart still shows available point(s) |
| Provider rows all zero/unknown | Provider panel hidden |
| No API key breakdown rows | Top keys panel hidden |
| Logs query loading | Logs panel skeleton rows |
| Logs query failed | Inline error + Retry |
| Logs query empty, no filters | Logs panel hidden |
| Logs query empty with filters | Inline "No logs match these filters" + Reset |

### 4. Planned files

- Modify: `src/types.ts` — daily aggregate/totals/breakdown types.
- Modify: `src/lib/litellm.ts` — rewrite `normalizeDaily`, attach totals/breakdown in `loadCoreData`.
- Modify: `src/lib/analytics.ts` — add `filterDailyRange`, `summarizeDaily`, breakdown rollup helpers; keep legacy helpers only where still used.
- Modify: `src/components/Overview.svelte` — new composition, remove old sections.
- Create: `src/components/UsageBreakdownChart.svelte`, `src/components/OverviewLogs.svelte` (plus small provider/top-key panels or snippets).
- Modify: `src/routes/+page.svelte` — pass config/logsRange/onSelectLog; drop project/previousLogs props.
- Modify (dead project UI cleanup): `src/routes/+layout.svelte`, `src/components/Sidebar.svelte`, `src/components/CommandPalette.svelte`.
- Tests: update `test/litellm-data.test.ts` and `test/analytics.test.ts`; add coverage for no zero-fill normalization, metadata totals, breakdown rollups, and logs empty-state predicates.

## Verification

- Unit tests: `normalizeDaily` keeps only API dates and parses metadata/breakdown; range filtering and model filtering; breakdown aggregation; logs panel query params/empty predicates.
- `npm test`, `npm run check`, `npm run build`.
- Bounded Playwright smoke with a mock API:
  - Empty daily + empty logs → no KPI cards/charts/tables, single empty state, no console errors.
  - Daily data present → stat strip, stacked chart, top models, provider, top keys render; chart dates equal returned dates (no zero-filled gaps).
  - Logs data present → server-side pagination/filter/sort query params, row click opens drawer; filtered-empty shows reset state.

## Calls made in this spec (confirm if different)

- Overview range presets become Today / 7d / 30d; `12h` is removed from Overview only.
- Model filter keeps only sections filterable by model (stat strip, chart, top models); provider and top-key panels hide while a model filter is active.
- Logs panel uses server-side default 25 rows, 24h range, manual refresh (no live tail in Overview).
- Projects UI is removed from Overview and Sidebar/CommandPalette because live project metadata is `Unassigned`.
- Top keys show alias or masked id, never the raw key hash.

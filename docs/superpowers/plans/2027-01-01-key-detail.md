# Key Detail Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `/keys` behave like the official LiteLLM Admin UI: clicking a row opens a full-page key detail with Overview, Activity, and Settings tabs, and the key can be edited from Settings.

**Architecture:** The detail replaces the list on the same `/keys` route using `?key=<token>&tab=<tab>` URL state, exactly like the official UI. `src/lib/keyUrl.ts` owns the query shape, `src/lib/keyEdit.ts` owns the edit form values and dirty patch, and the UI is a shell (`KeyDetail.svelte`) with three tab components. Data comes from `app.data` first and `GET /key/info` as fallback.

**Tech Stack:** SvelteKit 3 (adapter-static), Svelte 5 runes, TypeScript, Tailwind utility classes already in `src/app.css`, Node `node:test` for unit tests.

**Spec:** `frontend-svelte/docs/specs/2027-01-01-key-detail-design.md` (read it before starting; this plan argues from it).

## Global Constraints

- This workspace is **not a git repository**. Do not run `git`. Every task ends with a checkpoint tarball under `/tmp/opencode/key-detail-checkpoints/` instead of a commit.
- Node 22, Svelte 5 runes (`$props`, `$state`, `$derived`, `$effect`). No new dependencies.
- Do not change backend code or add endpoints. The proxy is LiteLLM v1.115.1 at `https://lane.gourl.my.id`.
- Never print, commit, or store virtual key secrets. The regenerate secret lives in component memory only, never in `localStorage`/`sessionStorage`.
- UI labels stay English like the existing dashboard and the official UI; backend error messages are shown verbatim.
- Reuse existing classes (`panel`, `badge`, `input`, `select`, `textarea`, `progress-track`, `data-table`, `btn`, `filter-label`, `muted`, `divider`) and helpers (`money`, `compactNumber`, `relativeTime`, `dateLabel`, `copyText`).
- `npm run check` must finish with **0 errors and 0 warnings**. `npm test` must stay green.
- Phase 1 tabs: `overview`, `activity`, `settings` only. Lens/Savings/Auto-router and the advanced editors in spec §8.3 are out of scope.
- `/key/update` is always called with an explicit `key: <token_id>` and only dirty fields (spec §6.4, §8.5).
- Playwright/UI smoke tests are ad-hoc scripts in `/tmp/opencode`, never committed.

## Review Focus

The spec implies these inputs but no single task's tests obviously cover them. Each gets a test in the task that owns the code.

1. **A key with no `key_alias` and no `token` (only `token_id`/`key_name`)** — the detail must still open, edit, and act on `token_id`; the alias fallback must be `key_name`, and the update payload must not depend on an alias. (Tasks 1, 5.)
2. **Metadata edits** — `/key/update` replaces `metadata` wholesale. An unchanged metadata field must not be sent, and a changed one must round-trip every untouched key. (Task 5.)
3. **Null or zero budget scopes** — team/user/member rows with `max_budget: 0` or `null` must not render as "over budget" nor produce an `overBudget` status. (Task 1.)
4. **Stale or regenerated token in the URL** — `/key/info` returning an empty record must produce a "not found" state, not a crash; regenerate must rewrite `?key=` before reload. (Tasks 1, 7, 8.)
5. **Activity endpoint 403/404** — the Activity tab must show an informational panel, not a toast error or an infinite skeleton. (Task 4.)
6. **All-models sentinels** — `models: []`, `["all-team-models"]`, and `["all-proxy-models"]` must render the official "All team models"/"All proxy models" copy, never a model list. (Task 3.)

---

## File Structure

| File | Responsibility |
| --- | --- |
| `src/types.ts` | `KeyRecord`, `BudgetLimit`, `KeyStatus`, `AppliedBudget`; `ApiKey.keyName`, `ApiKey.raw` |
| `src/lib/litellm.ts` | record normalizers and key endpoints: info, update, activity, user info, regenerate |
| `src/lib/analytics.ts` | `keyStatus`, `appliedBudgets`, `rotationState`, `accessSummary`, `missingSections` |
| `src/lib/keyUrl.ts` | `?key`/`?tab`/filter query parsing and building |
| `src/lib/keyActivity.ts` | activity date windows and error classification |
| `src/lib/keyEdit.ts` | edit form values, validation, dirty patch builder, expiry math |
| `src/components/keys/KeyDetail.svelte` | shell: load record, URL tab state, actions, modals |
| `src/components/keys/KeyDetailHeader.svelte` | identity, status, metadata chips, action buttons |
| `src/components/keys/KeyOverviewTab.svelte` | official card order for Overview |
| `src/components/keys/BudgetMeter.svelte` | spend/limit meter used by Overview/Header |
| `src/components/keys/KeyActivityTab.svelte` | daily activity, metrics, chart, model table |
| `src/components/keys/KeySettingsTab.svelte` | read-only facts + edit toggle |
| `src/components/keys/KeyEditForm.svelte` | phase 1 form, dirty payload, inline errors |
| `src/components/keys/RegenerateKeyModal.svelte` | confirm + alias/duration + one-time secret |
| `src/components/keys/KeyActionModal.svelte` | confirmation for block/unblock/reset/delete |
| `src/components/Keys.svelte` | list only: URL-backed filters, clickable rows, no row actions |
| `src/routes/keys/+page.svelte` | reads URL, renders list or detail, navigation helpers |
| `src/lib/app.svelte.ts` | `updateKey(tokenId, patch)` |
| `test/key-data.test.ts`, `test/key-display.test.ts`, `test/key-url.test.ts`, `test/key-activity.test.ts`, `test/key-edit.test.ts` | unit coverage for the modules above |

---

### Task 1: Key record and data layer

**Files:**
- Modify: `src/types.ts`
- Modify: `src/lib/litellm.ts`
- Modify: `src/lib/analytics.ts`
- Modify: `src/components/Keys.svelte` (only the `regenerate` result shape)
- Test: `test/key-data.test.ts`
- Test: `test/key-display.test.ts`

**Interfaces:**
- Consumes: existing `apiRequest`, `asRecord`, `asString`, `asNumber`, `normalizeDailyActivity`.
- Produces:
  - `apiKeyFromRecord(record: KeyRecord, index?: number): ApiKey`
  - `fetchKeyInfo(config, token): Promise<{ key: string; info: KeyRecord }>` — throws `LiteLLMError('Key tidak ditemukan', 404)` when `info` is empty.
  - `updateKeyFields(config, token: string, patch: Record<string, unknown>): Promise<KeyRecord>` — body is `{ ...patch, key: token }`, so the identifier always wins.
  - `fetchKeyActivity(config, token, query: { startDate: string; endDate: string; userId?: string; page?: number }): Promise<{ daily: DailyAggregate[]; totals: DailyTotals; dailyByModel: Record<string, DailySeriesPoint[]> }>`
  - `fetchUserInfo(config, userId): Promise<{ userId: string; email: string; alias: string; maxBudget: number; spend: number; budgetDuration: string }>`
  - `regenerateKey(config, key): Promise<RegenerateResult>` where `RegenerateResult = { secret: string | null; tokenId: string | null; raw: Record<string, unknown> }`
  - `keyStatus(record: KeyRecord, budgets: AppliedBudget[], now?: number): KeyStatus`
  - `appliedBudgets(input: { key: ApiKey; record?: KeyRecord; team?: Team; user?: User }): AppliedBudget[]`

- [ ] **Step 1: Write the failing data-layer tests**

Add `test/key-data.test.ts` (same style as `test/litellm-data.test.ts`: stub `globalThis.fetch`, define `window` timers, use `node:test`/`assert`). Assertions:

```ts
test("apiKeyFromRecord keeps raw fields and key_name", () => {
  const record = { token_id: "tok-1", key_name: "sk-…abcd", key_alias: "Payments", metadata: { project: "Web" }, spend: 2 };
  const key = apiKeyFromRecord(record);
  assert.equal(key.id, "tok-1");
  assert.equal(key.alias, "Payments");
  assert.equal(key.keyName, "sk-…abcd");
  assert.equal(key.project, "Web");
  assert.equal(key.raw, record);
});

test("apiKeyFromRecord falls back to key_name when alias is missing", () => {
  const key = apiKeyFromRecord({ token_id: "tok-2", key_name: "sk-…efgh" });
  assert.equal(key.alias, "sk-…efgh");
  assert.equal(key.id, "tok-2");
});

test("fetchKeyInfo requests /key/info and returns info", async () => {
  // fetch stub returns { key: "sk-masked", info: { token_id: "tok-1", key_alias: "A" } }
  const result = await fetchKeyInfo(config, "tok-1");
  assert.match(urls[0], /\/key\/info\?key=tok-1$/);
  assert.equal(result.info.token_id, "tok-1");
});

test("fetchKeyInfo throws 404 for an empty info record", async () => {
  // fetch stub returns { key: "x", info: {} }
  await assert.rejects(fetchKeyInfo(config, "tok-x"), (error: LiteLLMError) => error.status === 404);
});

test("updateKeyFields sends key plus only the patch fields", async () => {
  // fetch stub records the JSON body and returns { key_alias: "New" }
  const result = await updateKeyFields(config, "tok-1", { key_alias: "New", max_budget: null });
  assert.deepEqual(body, { key_alias: "New", max_budget: null, key: "tok-1" });
  assert.equal(result.key_alias, "New");
});

test("fetchKeyActivity filters by api_key and date window", async () => {
  // fetch stub returns { results: [], metadata: { total_spend: 3, total_api_requests: 4 } }
  const activity = await fetchKeyActivity(config, "sk-test", { startDate: "2026-12-25", endDate: "2027-01-01", page: 2 });
  assert.match(urls[0], /api_key=sk-test/);
  assert.match(urls[0], /start_date=2026-12-25/);
  assert.match(urls[0], /end_date=2027-01-01/);
  assert.match(urls[0], /page=2/);
  assert.match(urls[0], /timezone=-?\d+/);
  assert.equal(activity.totals.spend, 3);
});
```

Also assert `fetchUserInfo` maps `max_budget`/`spend`, and `regenerateKey` returns `{ secret: "sk-new", tokenId: "tok-2" }` for a body `{ key: "sk-new", token_id: "tok-2" }`, and `null`s for an empty body.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- --test-name-pattern="apiKeyFromRecord|fetchKeyInfo|updateKeyFields|fetchKeyActivity"` (or `npm test`)
Expected: FAIL — `apiKeyFromRecord`, `fetchKeyInfo`, etc. are not exported.

- [ ] **Step 3: Add the types**

In `src/types.ts`:

```ts
export type KeyStatus = 'active' | 'blocked' | 'overBudget' | 'expired';

export interface BudgetLimit { budget_duration: string; max_budget: number | null }

export interface KeyRecord {
  token_id?: string;
  token?: string;
  key_name?: string;
  key_alias?: string | null;
  spend?: number;
  total_spend?: number;
  max_budget?: number | null;
  soft_budget?: number | null;
  litellm_budget_table?: { soft_budget?: number | null } | null;
  budget_duration?: string | null;
  budget_reset_at?: string | null;
  models?: string[];
  blocked?: boolean | null;
  rpm_limit?: number | null;
  tpm_limit?: number | null;
  tpd_limit?: number | null;
  max_parallel_requests?: number | null;
  team_id?: string | null;
  user_id?: string | null;
  organization_id?: string | null;
  project_id?: string | null;
  created_at?: string | null;
  created_by?: string | null;
  updated_at?: string | null;
  last_active?: string | null;
  expires?: string | null;
  last_rotation_at?: string | null;
  rotation_interval?: string | null;
  auto_rotate?: boolean | null;
  allowed_routes?: string[] | null;
  allowed_ips?: string[] | null;
  tags?: string[] | null;
  enable_prompt_caching?: boolean | null;
  metadata?: Record<string, unknown> | null;
  object_permission?: Record<string, unknown> | null;
  budget_limits?: BudgetLimit[] | null;
  model_max_budget?: Record<string, number> | null;
  model_tpm_limit?: Record<string, number> | null;
  model_rpm_limit?: Record<string, number> | null;
  tag_rpm_limit?: Record<string, number> | null;
  guardrails?: string[] | null;
  policies?: string[] | null;
  prompts?: string[] | null;
  router_settings?: Record<string, unknown> | null;
  budget_fallbacks?: Record<string, string[]> | null;
  [key: string]: unknown;
}

export interface AppliedBudget {
  scope: 'Key' | 'Team' | 'Team member' | 'User';
  name: string;
  spend: number;
  limit: number | null;
  duration: string | null;
  resetAt: string | null;
}
```

Extend `ApiKey` with `keyName: string;` and `raw: KeyRecord;`.

- [ ] **Step 4: Implement the normalizers and endpoints in `src/lib/litellm.ts`**

- Rename the body of the existing `normalizeKey` into exported `apiKeyFromRecord(record: KeyRecord, index = 0): ApiKey`; `normalizeKey(value, index)` becomes `apiKeyFromRecord(asRecord(value) as KeyRecord, index)`. Set `keyName: asString(row.key_name)`, `raw: row`, and keep `id = token_id || token || key`.
- Add `fetchKeyInfo`: `GET /key/info?key=${encodeURIComponent(token)}`; return `{ key: asString(body.key), info: asRecord(body.info) as KeyRecord }`; if `Object.keys(info).length === 0`, throw `new LiteLLMError('Key tidak ditemukan', 404)`.
- Add `updateKeyFields`: `POST /key/update` with `JSON.stringify({ ...patch, key: token })`, return `asRecord(payload) as KeyRecord`.
- Add `fetchKeyActivity`: build `URLSearchParams` with `start_date`, `end_date`, `api_key`, `page ?? 1`, `timezone: String(new Date().getTimezoneOffset())`, plus `user_id` only when provided; call `/user/daily/activity/aggregated?…`; return `normalizeDailyActivity(payload)`.
- Add `fetchUserInfo`: `GET /v2/user/info?user_id=…`; map `user_id`, `user_email`, `user_alias`, `max_budget`, `spend`, `budget_duration`.
- Change `regenerateKey` to return `RegenerateResult` (`secret` from `body.key`, `tokenId` from `body.token_id || body.token`, `raw`).
- In `src/components/Keys.svelte`, update the regenerate handler to use `result.secret` instead of parsing the raw object (Task 2 removes this handler entirely).

- [ ] **Step 5: Implement `keyStatus` and `appliedBudgets` in `src/lib/analytics.ts`**

- `keyStatus`: `blocked === true` → `blocked`; any budget with `limit != null && limit > 0 && spend >= limit` → `overBudget`; `expires < now` → `expired`; else `active` (this is the spec §7.1 priority order: blocked, overBudget, expired, active).
- `appliedBudgets`: in order `Key`, `Team`, `Team member`, `User`. Include a scope only when its limit is a finite number `> 0`. Key spend from `record.spend ?? key.spend`; team from `team.spend/maxBudget/budgetDuration`; member is `team.members.find(m => m.userId === key.userId)`; user from `user.spend/maxBudget`. `name` is the alias/email where available, else the id.

- [ ] **Step 6: Write the failing display/status tests, then implement until green**

Add `test/key-display.test.ts`:

```ts
const at = Date.parse("2027-01-01T00:00:00Z");
const budget = (scope: AppliedBudget["scope"], limit: number | null, spend: number): AppliedBudget =>
  ({ scope, name: scope, spend, limit, duration: null, resetAt: null });

test("keyStatus prioritizes blocked, then over budget, then expired", () => {
  assert.equal(keyStatus({ blocked: true, expires: "2020-01-01T00:00:00Z" }, [], at), "blocked");
  assert.equal(keyStatus({ expires: "2026-12-31T00:00:00Z" }, [], at), "expired");
  assert.equal(keyStatus({ expires: "2026-12-31T00:00:00Z" }, [budget("Key", 10, 10)], at), "overBudget");
  assert.equal(keyStatus({}, [budget("Key", 10, 10)], at), "overBudget");
  assert.equal(keyStatus({}, [budget("Key", 0, 5)], at), "active");
  assert.equal(keyStatus({}, [], at), "active");
});

test("appliedBudgets lists Key, Team, Team member and User and ignores empty limits", () => {
  const key = apiKeyFromRecord({ token_id: "tok-1", user_id: "u1", team_id: "t1", max_budget: 10, spend: 4 });
  const team = { id: "t1", alias: "Core", spend: 20, maxBudget: 100, budgetDuration: "30d", members: [{ userId: "u1", role: "member", spend: 3, maxBudget: 5 }] } as unknown as Team;
  const user = { id: "u1", alias: "ada", maxBudget: 50, spend: 8 } as unknown as User;
  assert.deepEqual(appliedBudgets({ key, team, user }).map((row) => row.scope), ["Key", "Team", "Team member", "User"]);
  assert.deepEqual(appliedBudgets({ key, team: { ...team, maxBudget: 0 } as Team, user: { ...user, maxBudget: 0 } as User }).map((row) => row.scope), ["Key", "Team member"]);
});
```

Run `npm test` until all of Task 1 is green, then `npm run check`.

- [ ] **Step 7: Checkpoint (no git)**

```bash
mkdir -p /tmp/opencode/key-detail-checkpoints
tar -czf /tmp/opencode/key-detail-checkpoints/task-1.tgz -C /opt/litellm/frontend-svelte src test
```

---

### Task 2: URL state, list-only `/keys`, detail shell and header

**Files:**
- Create: `src/lib/keyUrl.ts`
- Create: `src/components/keys/KeyDetail.svelte`
- Create: `src/components/keys/KeyDetailHeader.svelte`
- Modify: `src/routes/keys/+page.svelte`
- Modify: `src/components/Keys.svelte`
- Delete: `src/components/EditLimitsModal.svelte`
- Test: `test/key-url.test.ts`

**Interfaces:**
- Consumes: `apiKeyFromRecord`, `fetchKeyInfo`, `keyStatus`, `appliedBudgets`, `copyText`, `goto`, `replaceState`, `page` from `$app/state`.
- Produces:
  - `type KeyTab = 'overview' | 'activity' | 'settings'`
  - `readKeysQuery(params: URLSearchParams): { key: string | null; tab: KeyTab; q: string; status: string; env: string }`
  - `keysPath(query: Partial<{ key: string | null; tab: KeyTab; q: string; status: string; env: string }>): string`
  - `KeyDetail` props: `{ token: string; tab: KeyTab; data: DashboardData; config: ConnectionConfig; canEdit?: boolean; canDelete?: boolean; onBack: () => void; onTabChange: (tab: KeyTab) => void; onTokenChange: (token: string) => void; onNotify: (message: string, tone?: 'default' | 'success' | 'error') => void }` (`canEdit`/`canDelete` default to `true`)
  - `KeyDetailHeader` props: `{ keyItem: ApiKey; status: KeyStatus; owner?: { id: string; alias: string; email: string }; canEdit?: boolean; canDelete?: boolean; onBack: () => void; onCopy: (value: string, label: string) => void; onRegenerate?: () => void; onToggleBlock?: () => void; onResetSpend?: () => void; onDelete?: () => void }` — the action group renders only when at least one handler is passed; `canEdit`/`canDelete` default to `true`.

- [ ] **Step 1: Write the failing URL tests**

`test/key-url.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it to verify it fails, then implement `src/lib/keyUrl.ts`**

Use `URLSearchParams`; `send` only non-default values (`tab !== 'overview'`, `q !== ''`, `status !== 'all'`, `env !== 'all'`, `key` when non-null). Run `npm test` until green.

- [ ] **Step 3: Rewrite `src/components/Keys.svelte` as a list only**

- Props: `{ data, logs, range, onRangeChange, config, filters, onFiltersChange, onOpenKey, onCreateKey, onOpenBudgets, onReload, onNotify }` where `filters` is `{ q: string; status: string; env: string }` and `onFiltersChange` takes a partial patch.
- Keep summary cards, `CreateKeyModal`, the created-secret modal, `FilterPanel`, empty state, footer.
- Remove the Actions column, all per-row action buttons, `EditLimitsModal`, `busyKey`, `revokeTarget`, `actionError`, and the block/regenerate/reset/revoke handlers.
- Row: `tabindex="0"`, `role="link"`, `aria-label={\`Open key ${key.alias}\`}`, `onclick={() => onOpenKey(key.id)}`, `onkeydown` activating on Enter/Space, `cursor-pointer`.
- Search uses a local `searchDraft` state seeded from `filters.q`; an `$effect` calls `onFiltersChange({ q: searchDraft })` when it differs. Status/environment selects use `value={filters.status}` / `value={filters.env}` with `onchange={(event) => onFiltersChange({ status: event.currentTarget.value })}` (no `bind:`).
- The key alias cell shows `key.keyName` in small mono text under the alias instead of the old copy button; copy stays only for the key ID (detail header).

- [ ] **Step 4: Wire `src/routes/keys/+page.svelte`**

```ts
import { goto, replaceState } from "$app/navigation";
import { page } from "$app/state";
import { readKeysQuery, keysPath } from "#lib/keyUrl.ts";

const query = $derived(readKeysQuery(page.url.searchParams));
const openKey = (id: string) => goto(keysPath({ ...query, key: id, tab: "overview" }));
const back = () => goto(keysPath({ ...query, key: null, tab: "overview" }), { replaceState: true });
const changeTab = (tab: KeyTab) => replaceState(keysPath({ ...query, tab }), {});
const changeFilters = (patch: Partial<{ q: string; status: string; env: string }>) =>
  replaceState(keysPath({ ...query, ...patch }), {});
```

Render `<KeyDetail … />` when `query.key`, else `<Keys … />`. Pass `filters={{ q: query.q, status: query.status, env: query.env }}` and `canEdit={app.connected}` to both the header and Settings.

- [ ] **Step 5: Implement the shell and header**

`KeyDetail.svelte`:
- Resolve `listKey = data.keys.find(k => k.id === token || k.raw.token === token)`; keep `record` and `loading` state. On `token` change (use `$effect`), seed `record` from `listKey.raw`; otherwise call `fetchKeyInfo(config, token)` and use `info`. An empty/404 result sets `notFound`.
- Render skeleton while loading, a "Key not found" panel with Retry on failure.
- Tabs: buttons in a `role="tablist"` with `aria-selected`; content area `role="tabpanel"`. For now render `<div class="panel p-4">Overview</div>` placeholders (replaced in Tasks 3–6).
- Header receives `keyItem = listKey ?? apiKeyFromRecord(record)` and `budgets = appliedBudgets({ key: keyItem, record, team, user })`. The owner comes from `data.users.find(u => u.id === record.user_id)`; when the list does not contain the user, call `fetchUserInfo(config, record.user_id)` once and pass the mapped `{ id, alias, email }` instead.
- `onCopy` uses `copyText` and `onNotify`.
- Escape key calls `onBack` when no modal is open (modals arrive in Task 7).

`KeyDetailHeader.svelte`:
- Back button ("Back to keys"), key icon, `key_alias` fallback `key_name`, copy-alias button, status badge (colors: active emerald, blocked amber, overBudget/expired red).
- Metadata line: owner (alias/email/user id, title with all three + copy), team name or id, organization id raw, project (`metadata.project` fallback `project_id`), `key_name` chip read-only, key ID chip middle-truncated with copy.
- Right-side action group when handlers exist: "Regenerate key" primary-ish button, and a menu button `…` with Unblock/Block, Reset spend, Delete.

- [ ] **Step 6: Delete the old modal and verify**

```bash
rm /opt/litellm/frontend-svelte/src/components/EditLimitsModal.svelte
npm run check
```
Expected: 0 errors, 0 warnings. Fix any a11y warnings by keeping `role`, `tabindex`, and `onkeydown` together on the row.

- [ ] **Step 7: Checkpoint**

```bash
tar -czf /tmp/opencode/key-detail-checkpoints/task-2.tgz -C /opt/litellm/frontend-svelte src test
```

---

### Task 3: Overview tab

**Files:**
- Create: `src/components/keys/BudgetMeter.svelte`
- Create: `src/components/keys/KeyOverviewTab.svelte`
- Modify: `src/lib/analytics.ts`
- Modify: `src/components/keys/KeyDetail.svelte`
- Test: `test/key-display.test.ts`

**Interfaces:**
- Consumes: `appliedBudgets`, `keyStatus`, `money`, `compactNumber`, `relativeTime`, `dateLabel`.
- Produces:
  - `rotationState(record: KeyRecord, now?: number): 'never' | 'off' | 'moot' | 'warn' | 'ok'`
  - `accessSummary(record: KeyRecord): { mode: 'all-team' | 'all-proxy' | 'list'; models: string[] }`
  - `missingSections(record: KeyRecord): string[]`
  - `BudgetMeter` props: `{ label: string; spend: number; limit: number | null; duration?: string | null; resetAt?: string | null; compact?: boolean }`

- [ ] **Step 1: Write the failing tests**

```ts
test("rotationState follows the official timeline rules", () => {
  assert.equal(rotationState({}, at), "never");
  assert.equal(rotationState({ auto_rotate: false, last_rotation_at: "2026-12-01T00:00:00Z" }, at), "off");
  assert.equal(rotationState({ last_rotation_at: "2026-12-31T00:00:00Z", expires: "2026-12-30T00:00:00Z" }, at), "moot");
  assert.equal(rotationState({ expires: "2027-01-05T00:00:00Z" }, at), "warn");
});

test("accessSummary treats sentinels as all-models", () => {
  assert.deepEqual(accessSummary({ team_id: "t1" }), { mode: "all-team", models: [] });
  assert.deepEqual(accessSummary({ models: ["all-proxy-models"] }), { mode: "all-proxy", models: [] });
  assert.deepEqual(accessSummary({ models: ["gpt-4o", "claude"] }), { mode: "list", models: ["gpt-4o", "claude"] });
});

test("missingSections lists only absent optional blocks", () => {
  assert.deepEqual(missingSections({}), ["rate limits", "MCP servers", "vector stores", "agents", "skills", "guardrails", "policies", "logging"]);
  assert.ok(!missingSections({ rpm_limit: 10, guardrails: ["pii"] }).includes("rate limits"));
});
```

- [ ] **Step 2: Run to verify fail, implement the analytics helpers**

`rotationState`: no rotation timestamp and no `auto_rotate` → `never`; rotation after `expires` → `moot`; `auto_rotate` false but rotation history → `off`; `expires` within 7 days or already past → `warn`; else `ok`.
`accessSummary`: models containing `all-team-models` or empty with `team_id` → all-team; `all-proxy-models` or empty without team → all-proxy; else list.
`missingSections`: check `rpm_limit/tpm_limit/tpd_limit/max_parallel_requests`, `object_permission.mcp_servers`, `object_permission.vector_stores`, `object_permission.agents`, `object_permission.skills`, `guardrails`, `policies`, and logging metadata (`litellm_disabled_callbacks` or metadata callbacks).

- [ ] **Step 3: Build `BudgetMeter.svelte`**

Renders `label`, `money(spend)` vs `money(limit)` (or "No limit"), a `progress-track`/`progress-fill` with the same red/amber thresholds as the list (`>= 90` red, `>= 80` amber), and optional duration/reset hint. Compact mode is one line for the header.

- [ ] **Step 4: Build `KeyOverviewTab.svelte` in official order**

Props: `{ keyItem: ApiKey; record: KeyRecord; budgets: AppliedBudget[]; team?: Team; onOpenActivity: () => void; onUnblock?: () => void }`.

1. Alerts: blocked key with Unblock button; over-budget scopes with spend/limit, reset, link to `/budgets`.
2. Spend card: period spend (`record.spend`), lifetime (`record.total_spend`) with backfill hint when lower, "Can still spend" meter with throttled/blocking badge, applied budgets list, footer with `metadata.max_budget_alert_emails` and `budget_fallbacks`, "Open activity" button.
3. Lifecycle timeline: created/created_by, last rotated, last updated, last used, expires ("Never"), next rotation, auto-rotate off. Dot classes from `rotationState`.
4. Rate limits card only when a limit exists: RPM/TPM/TPD/max parallel plus per-model and per-tag tables from metadata.
5. Access card: `accessSummary` label, then MCP servers, vector stores, agents, search tools, skills from `object_permission`.
6. Guardrails + logging card only when data exists.
7. Other settings: tags, allowed routes, pass-through routes, prompts, prompt caching, estimated output tokens, router settings count + JSON toggle, metadata JSON (`<details>`).
8. "Not set" strip from `missingSections`.

- [ ] **Step 5: Render it from `KeyDetail` when `tab === 'overview'`**

Pass team = `data.teams.find(t => t.id === record.team_id)`; `onOpenActivity = () => onTabChange('activity')`; `onUnblock` is a no-op until Task 7 (pass `undefined` and hide the button — adjust the prop to optional).

- [ ] **Step 6: Verify**

Run: `npm test && npm run check`
Expected: green, 0 warnings.

- [ ] **Step 7: Checkpoint**

```bash
tar -czf /tmp/opencode/key-detail-checkpoints/task-3.tgz -C /opt/litellm/frontend-svelte src test
```

---

### Task 4: Activity tab

**Files:**
- Create: `src/lib/keyActivity.ts`
- Create: `src/components/keys/KeyActivityTab.svelte`
- Modify: `src/components/keys/KeyDetail.svelte`
- Test: `test/key-activity.test.ts`

**Interfaces:**
- Consumes: `fetchKeyActivity`, `RangeSelect`, `Sparkline`, `MiniBars`, `rollupBreakdown`, `summarizeDailyMetrics`.
- Produces:
  - `activityWindow(range: RangeKey, now?: number): { startDate: string; endDate: string }` — `12h`/`24h` → today only; `7d` → today-6…today; `30d` → today-29…today.
  - `activityErrorKind(status: number | undefined): 'forbidden' | 'not-found' | 'other'` — 403 → forbidden, 404 → not-found.
  - `KeyActivityTab` props: `{ token: string; onNotify: (message: string, tone?: 'default' | 'success' | 'error') => void }`

- [ ] **Step 1: Write the failing tests**

```ts
const at = Date.parse("2027-01-01T12:00:00Z");
test("activityWindow maps ranges to inclusive UTC dates", () => {
  assert.deepEqual(activityWindow("24h", at), { startDate: "2027-01-01", endDate: "2027-01-01" });
  assert.deepEqual(activityWindow("7d", at), { startDate: "2026-12-26", endDate: "2027-01-01" });
  assert.deepEqual(activityWindow("30d", at), { startDate: "2026-12-03", endDate: "2027-01-01" });
});
test("activityErrorKind classifies 403 and 404", () => {
  assert.equal(activityErrorKind(403), "forbidden");
  assert.equal(activityErrorKind(404), "not-found");
  assert.equal(activityErrorKind(500), "other");
});
```

- [ ] **Step 2: Implement `keyActivity.ts`, run tests**

Use `isoDate(new Date(now))` and subtract whole days in UTC.

- [ ] **Step 3: Build `KeyActivityTab.svelte`**

- Local `range` state default `'7d'`; `$effect` reloads when range or token changes.
- Summary cards: total spend, requests, success rate (`successful/requests`), total tokens, cache read/creation, average response time (`responseTimeMs / max(timedRequests,1)`).
- Charts: `Sparkline` for daily spend, `MiniBars` for daily requests (values from `daily`).
- Model table: `rollupBreakdown(daily, 'modelGroups')` top 10, columns model/requests/tokens/spend.
- Empty: "No activity in this range".
- Error: when the request fails, render a panel ("Activity unavailable" + reason for 403/404, retry button for other errors); do not call `onNotify` for 403/404.
- The dashboard connects with an admin key (spec §10), so the tab calls `fetchKeyActivity` without `userId`; the optional parameter stays in the API function for the future multi-user case.

- [ ] **Step 4: Render from `KeyDetail` when `tab === 'activity'`, verify**

Pass `<KeyActivityTab token={token} onNotify={onNotify} />`. Run: `npm test && npm run check`

- [ ] **Step 5: Checkpoint**

```bash
tar -czf /tmp/opencode/key-detail-checkpoints/task-4.tgz -C /opt/litellm/frontend-svelte src test
```

---

### Task 5: Edit values and dirty-patch module

**Files:**
- Create: `src/lib/keyEdit.ts`
- Test: `test/key-edit.test.ts`

**Interfaces:**
- Consumes: `KeyRecord`, `BudgetLimit`.
- Produces:
  - `KeyEditValues` (all fields as strings/booleans/arrays): `keyAlias, models, keyType, extraRoutes, allowedIps, maxBudget, softBudget, budgetDuration, tpmLimit, rpmLimit, tpdLimit, maxParallel, throttleOnBudget, promptCaching, tags, teamId, metadata, duration, autoRotate, rotationInterval`
  - `editValuesFromRecord(record: KeyRecord): KeyEditValues`
  - `buildKeyPatch(initial: KeyEditValues, current: KeyEditValues, now?: number): Record<string, unknown>`
  - `validateEditValues(values: KeyEditValues): Record<string, string>`
  - `durationToExpires(duration: string, now?: number): string | null`

- [ ] **Step 1: Write the failing tests**

```ts
const at = Date.parse("2027-01-01T00:00:00Z");
const record = { token_id: "tok-1", key_alias: "A", models: ["gpt-4"], max_budget: 10, budget_duration: "30d", metadata: { project: "Web", throttle_on_budget_exceeded: true } };
const initial = editValuesFromRecord(record);

test("identical values produce an empty patch", () => {
  assert.deepEqual(buildKeyPatch(initial, initial), {});
});

test("a key without key_alias does not copy key_name into the form or the patch", () => {
  const values = editValuesFromRecord({ token_id: "tok-9", key_name: "sk-…9" });
  assert.equal(values.keyAlias, "");
  assert.deepEqual(buildKeyPatch(values, values), {});
});

test("only changed fields are sent", () => {
  assert.deepEqual(buildKeyPatch(initial, { ...initial, keyAlias: "B" }), { key_alias: "B" });
});

test("clearing budget and duration sends null", () => {
  assert.deepEqual(buildKeyPatch(initial, { ...initial, maxBudget: "", budgetDuration: "" }), { max_budget: null, budget_duration: null });
});

test("unchanged allowed_routes are not re-sent; changing key type sends routes and clears models", () => {
  assert.equal("allowed_routes" in buildKeyPatch(initial, initial), false);
  const patch = buildKeyPatch(initial, { ...initial, keyType: "management" });
  assert.deepEqual(patch.allowed_routes, ["management_routes"]);
  assert.deepEqual(patch.models, []);
});

test("metadata is sent only when changed and must stay an object", () => {
  assert.equal("metadata" in buildKeyPatch(initial, initial), false);
  const patch = buildKeyPatch(initial, { ...initial, metadata: '{"project":"Web","team":"x"}' });
  assert.deepEqual(patch.metadata, { project: "Web", team: "x" });
  assert.throws(() => buildKeyPatch(initial, { ...initial, metadata: "[]" }), /JSON object/);
});

test("duration produces an expiry preview", () => {
  assert.equal(durationToExpires("24h", at), "2027-01-02T00:00:00.000Z");
  assert.equal(durationToExpires("", at), null);
});
```

Plus: tags change → top-level `tags` array; `auto_rotate`/`rotation_interval` only when changed; `team_id: null` when team cleared; `validateEditValues` flags negative budgets, bad durations, bad IPs/CIDRs, non-object metadata, and `buildKeyPatch` never includes advanced §8.3 fields.

- [ ] **Step 2: Run to verify fail, implement `keyEdit.ts`**

Rules:
- Read values: alias from `key_alias` only (never `key_name`, so a key without an alias keeps an empty form field); models from `models`; key type from `allowed_routes` (`management_routes`/`llm_api_routes`) with leftover routes in `extraRoutes`; numbers as strings (`null` → `""`); `softBudget` from `litellm_budget_table.soft_budget` fallback `soft_budget`; `budgetDuration` from `budget_duration`; booleans from `metadata.throttle_on_budget_exceeded` / `metadata.enable_prompt_caching`; tags from `tags` fallback `metadata.tags`; metadata pretty-printed JSON of the full object; `teamId` from `team_id`; duration empty.
- `buildKeyPatch` compares normalized values: sets for arrays, trimmed strings, numbers; sends `null` for cleared budgets/limits/durations/team; sends `duration` only when changed (`null` when emptied); sends `metadata` only when the text changed; sends `tags` only when changed; never sends `budget_limits`, `model_max_budget`, `model_tpm_limit`, `model_rpm_limit`, `tag_rpm_limit`, `max_budget_alert_emails`, `logging_settings`, `disabled_callbacks`, `router_settings`, `budget_fallbacks`.
- `validateEditValues` returns `{ field: message }`; duration pattern `^(\d+(s|m|h|d|w|mo))?$`; IP entries validate as IPv4/CIDR or anything containing `:` (IPv6).
- Throw `new Error("Metadata harus berupa JSON object")` from `buildKeyPatch` only as a guard; the form calls `validateEditValues` first.

- [ ] **Step 3: Run tests until green, then `npm run check`**

- [ ] **Step 4: Checkpoint**

```bash
tar -czf /tmp/opencode/key-detail-checkpoints/task-5.tgz -C /opt/litellm/frontend-svelte src test
```

---

### Task 6: Settings tab and edit form

**Files:**
- Create: `src/components/keys/KeySettingsTab.svelte`
- Create: `src/components/keys/KeyEditForm.svelte`
- Modify: `src/components/keys/KeyDetail.svelte`
- Modify: `src/lib/app.svelte.ts`
- Modify: `src/lib/litellm.ts` only if the update return type needs adjusting
- Test: covered by `test/key-edit.test.ts` (Task 5) plus `npm run check`

**Interfaces:**
- Consumes: `editValuesFromRecord`, `buildKeyPatch`, `validateEditValues`, `durationToExpires`, `updateKeyFields`, `reload`.
- Produces:
  - `app.updateKey(tokenId: string, patch: Record<string, unknown>): Promise<KeyRecord>` — calls `updateKeyFields`, notifies "Key updated", awaits `reload()`, returns the response record.
  - `KeySettingsTab` props: `{ keyItem: ApiKey; record: KeyRecord; data: DashboardData; canEdit: boolean; lastRegeneratedAt?: string | null; onDirtyChange?: (dirty: boolean) => void; onSave: (patch: Record<string, unknown>) => Promise<void>; onNotify: (message: string, tone?: 'default' | 'success' | 'error') => void }`
  - `KeyEditForm` props: `{ record: KeyRecord; teams: Team[]; saving: boolean; error: string; onSubmit: (patch: Record<string, unknown>) => void; onCancel: () => void }`

- [ ] **Step 1: Change `app.updateKey` to the patch signature**

Remove `KeyLimitsInput` usage from `app.svelte.ts`; the old `EditLimitsModal` is already deleted in Task 2. Keep `updateVirtualKey` in `litellm.ts` only if nothing else uses it (delete it if unused).

- [ ] **Step 2: Build the read-only `KeySettingsTab`**

Two-column grid of facts: key ID (copy), key alias, `key_name` (no copy), team, project, organization, created at, last regenerated (session-only value passed via `lastRegeneratedAt` optional prop), expires ("Never"), prompt caching, auto rotation (status/interval/next), spend, lifetime spend, budget view (`BudgetMeter`), rate limits, model access (`accessSummary`), tags, allowed routes, metadata summary (`<details>` JSON). "Edit" button top-right only when `canEdit`.

- [ ] **Step 3: Build `KeyEditForm`**

Render phase 1 fields from spec §8.2 in the official order: key alias, models (text input comma-separated is acceptable; reuse `ModelMultiSelect` only if it accepts a simple value), key type select, extra routes (shown for default/llm_api), allowed IPs, max budget, soft budget, budget reset duration, TPM/RPM/TPD, max parallel, throttle on budget, prompt caching, tags, team select from `teams`, metadata textarea, expiry duration with preview from `durationToExpires`, auto rotate + rotation interval. Footer sticky Cancel/Save; Save disabled while `saving` or `Object.keys(validateEditValues(values)).length > 0`.

Enterprise fields from spec §8.4 (guardrails, policies, prompts, access groups, passthrough routes, vector stores, MCP, agents, skills) are **not rendered** in phase 1, so they are never sent; the advanced §8.3 fields are read-only on Overview and are never sent either.

On submit: `validateEditValues` first; verify `Object.keys(patch).length > 0` (else close without a request); call `onSubmit(patch)`; show `error` from the parent inline under the footer.

- [ ] **Step 4: Wire from `KeyDetail` and `KeySettingsTab`**

`KeyDetail` imports `updateKey` from `#lib/app.svelte.ts` and passes `onSave={(patch) => updateKey(keyItem.id, patch)}`. After success, merge the returned record into the local `record` (`record = { ...record, ...response }`) so Overview/Settings update without a full reload. Catch `LiteLLMError` inside the tab and pass `error.message` to the form; keep the form open on failure.

- [ ] **Step 5: Verify**

Run: `npm run check && npm test`
Expected: 0 warnings, tests green.

- [ ] **Step 6: Checkpoint**

```bash
tar -czf /tmp/opencode/key-detail-checkpoints/task-6.tgz -C /opt/litellm/frontend-svelte src test
```

---

### Task 7: Actions and modals

**Files:**
- Create: `src/components/keys/RegenerateKeyModal.svelte`
- Create: `src/components/keys/KeyActionModal.svelte`
- Modify: `src/components/keys/KeyDetail.svelte`
- Modify: `src/components/keys/KeyDetailHeader.svelte` (pass handlers)

**Interfaces:**
- Consumes: `blockKey`, `unblockKey`, `resetKeySpend`, `deleteVirtualKeys`, `regenerateKey`, `reload`, `notify`.
- Produces:
  - `RegenerateKeyModal` props: `{ open: boolean; record: KeyRecord; onClose: () => void; onRegenerated: (result: { secret: string | null; tokenId: string | null }) => void }`
  - `KeyActionModal` props: `{ open: boolean; title: string; description: string; confirmLabel: string; tone?: 'default' | 'danger'; busy?: boolean; error?: string; onClose: () => void; onConfirm: () => void }`

- [ ] **Step 1: Build `KeyActionModal`**

Generic confirmation using `Modal`; `role="dialog"` already provided by `Modal`; confirm button uses `btn-danger` for delete/reset; shows `error` inline.

- [ ] **Step 2: Build `RegenerateKeyModal`**

Fields: key alias (prefilled), duration (`30d`, `24h`, empty = keep), grace period omitted; expiry preview. On confirm: `POST /key/{token}/regenerate` with `{ key_alias?: string; duration?: string }` (omit empty values). Show the returned `secret` once with copy button and the warning "LiteLLM stores only the hash; this cannot be shown again." Keep it in component state only. Close resets it.

- [ ] **Step 3: Wire actions in `KeyDetail`**

- Block/unblock: `blockKey(config, keyItem.id)` / `unblockKey(config, keyItem.id)`; update local `record.blocked`; `await reload()`.
- Reset spend: `resetKeySpend(config, keyItem.id, 0)`; set local `record.spend = 0`; reload.
- Delete: `deleteVirtualKeys(config, [keyItem.id])`; then `onBack()`; reload.
- Regenerate: on result, if `tokenId` and `tokenId !== token`, call `onTokenChange(tokenId)` before `reload()`; if no tokenId, keep the current token and refetch. Store `lastRegeneratedAt = new Date().toISOString()` in the shell and pass it to `KeySettingsTab`.
- Errors go into the modal (`error` prop); success uses `onNotify(..., 'success')`.
- The header menu closes on outside click/Escape.

- [ ] **Step 4: Verify**

Run: `npm run check`
Expected: 0 warnings.

- [ ] **Step 5: Checkpoint**

```bash
tar -czf /tmp/opencode/key-detail-checkpoints/task-7.tgz -C /opt/litellm/frontend-svelte src test
```

---

### Task 8: Resilience and accessibility polish

**Files:**
- Modify: `src/components/keys/KeyDetail.svelte`
- Modify: `src/components/keys/KeyDetailHeader.svelte`
- Modify: `src/components/keys/KeyOverviewTab.svelte`
- Modify: `src/components/keys/KeySettingsTab.svelte`
- Modify: `src/components/keys/KeyActivityTab.svelte`
- Modify: `src/routes/keys/+page.svelte` (only if focus/scroll handling needs it)

- [ ] **Step 1: Add the missing states**

- Skeleton rows/cards while `loading`.
- "Key not found" panel with the token (truncated), Retry, and Back.
- Error banner inside the detail when `reload()` or `/key/info` fails, without unmounting the header.
- Escape returns to the list only when no modal is open and the edit form is not dirty; `KeySettingsTab` reports `onDirtyChange` so the shell can ask for confirmation via `window.confirm` before leaving.
- Tab buttons keep focus after switching; `aria-controls`/`id` pairs for tab and panel.
- Middle-truncate long IDs with a `middleTruncate(value, 8)` helper inside `KeyDetailHeader` (full value in `title` and copy).
- Copy actions announce via `onNotify` ("Key ID copied", "Key alias copied").

- [ ] **Step 2: Verify no dead code and no warnings**

```bash
cd /opt/litellm/frontend-svelte
npm run check
npm test
```
Expected: 0 errors, 0 warnings, tests green.

- [ ] **Step 3: Checkpoint**

```bash
tar -czf /tmp/opencode/key-detail-checkpoints/task-8.tgz -C /opt/litellm/frontend-svelte src test
```

---

### Task 9: Verification and live smoke

**Files:**
- Create (not committed): `/tmp/opencode/mock-litellm.mjs`
- No changes under `src/` unless a smoke failure requires a fix.

- [ ] **Step 1: Static verification**

```bash
cd /opt/litellm/frontend-svelte
npm run check
npm test
npm run build
```
Expected: 0 errors/warnings, all tests pass, build succeeds.

- [ ] **Step 2: Mock-server UI smoke (Playwright MCP, no secrets)**

Write `/tmp/opencode/mock-litellm.mjs`: a Node HTTP server on `:4100` with `Access-Control-Allow-Origin: *`, `OPTIONS` handling, and fixtures for all endpoints `loadCoreData` calls plus `/key/info`, `/user/daily/activity/aggregated`, `/key/update` (record the last body and echo the merged key), `/key/block`, `/key/unblock`, `/key/{id}/reset_spend`, `/key/{id}/regenerate`, `/key/delete`. One fixture key: `token_id: "tok-smoke"`, `key_alias: "Smoke key"`, `key_name: "sk-…1234"`, `metadata: { project: "Smoke" }`, `max_budget: 10`, `spend: 2`.

Run the dev server (`npm run dev -- --port 4173`) and the mock server in the background. With Playwright MCP:
1. Navigate to `http://localhost:4173`, enter proxy `http://localhost:4100` and key `sk-test` (dummy), connect.
2. Click the "Smoke key" row; assert the detail header, status `active`, and `?key=tok-smoke` in the URL.
3. Switch to Activity and Settings; reload the page and assert the detail is still open.
4. Edit the alias to "Smoke key edited", Save; assert the row/list (after Back) shows the new alias and the mock server recorded a payload containing `key: "tok-smoke"` and only `key_alias`.
5. Regenerate: assert the modal shows a one-time secret and the URL token changes.
6. Check the browser console for errors.

- [ ] **Step 3: Live API round-trip (no secret exposure)**

Use the master key from `/opt/litellm/.env` inside the shell only; never echo it. Create a disposable key, apply the exact Svelte patch shape, verify via `/key/list`, then delete it. Print only aliases/ids you create, never the secret.

```bash
set -a; . /opt/litellm/.env; set +a
BASE=https://lane.gourl.my.id
ALIAS="svelte-smoke-$(date +%s)"
TOKEN_ID=$(curl -s -X POST "$BASE/key/generate" -H "Authorization: Bearer $LITELLM_MASTER_KEY" -H 'Content-Type: application/json' -d "{\"key_alias\":\"$ALIAS\"}" | jq -r '.token_id // .token')
curl -s -X POST "$BASE/key/update" -H "Authorization: Bearer $LITELLM_MASTER_KEY" -H 'Content-Type: application/json' \
  -d "{\"key\":\"$TOKEN_ID\",\"key_alias\":\"$ALIAS-edited\"}" | jq -r '.key_alias'
curl -s "$BASE/key/list?page=1&size=100&return_full_object=true" -H "Authorization: Bearer $LITELLM_MASTER_KEY" \
  | jq -r --arg id "$TOKEN_ID" '.keys[] | select(.token_id == $id) | .key_alias'
curl -s -X POST "$BASE/key/delete" -H "Authorization: Bearer $LITELLM_MASTER_KEY" -H 'Content-Type: application/json' -d "{\"keys\":[\"$TOKEN_ID\"]}" >/dev/null
```
Expected: `$ALIAS-edited` appears both times, then the key is deleted.

- [ ] **Step 4: Final checkpoint**

```bash
tar -czf /tmp/opencode/key-detail-checkpoints/final.tgz -C /opt/litellm/frontend-svelte src test
```

---

## Deviations from the Spec

- **`fetchKeyList` pagination (§9.1)** is not added. The list still uses `loadCoreData`'s 100-key fetch, matching the accepted phase 1 decision; adding an unused envelope function would be dead code.
- **Team inheritance comes from `app.data.teams`** (`max_budget`, `budget_duration`, members) instead of an extra `GET /team/info` per key; the loader already fetches the same fields, so the additional request would only add latency.
- **Live UI smoke uses a mock server plus a live API round-trip**, not Playwright MCP against the production UI. Driving the real dashboard would require typing the master key into an MCP tool call, which the workspace security policy forbids. The mock smoke covers the UI workflow; the API round-trip proves the exact payload against v1.115.1. Both are ad-hoc and uncommitted.
- **Owner/team/org links** follow the spec decision: no organization link and no live org fetch; project reads `metadata.project` then `project_id`.

## Self-Review Notes

- Every spec section maps to a task: §3/§4 → Task 2, §6 → Task 1, §7.1 → Task 2, §7.2 → Task 3, §7.3 → Task 4, §7.4/§8 → Tasks 5–6, §6.4 actions → Task 7, §11 → Tasks 2/7/8, §13 acceptance → Task 9.
- Types used across tasks are defined once: `KeyRecord`/`AppliedBudget` (Task 1), `KeyTab`/query (Task 2), `KeyEditValues` (Task 5). Later tasks consume those names verbatim.
- The six Review Focus inputs each have a test in Tasks 1, 4, or 5, or in the Task 9 smoke (stale token/regenerate URL).

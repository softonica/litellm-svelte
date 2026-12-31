# Settings Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `/models/settings` editable: router settings, cache settings (test/save/flush), and deployment-warning actions.

**Architecture:** A schema-driven `SettingsField` renders inputs from API metadata. Three focused panels (`RouterSettingsPanel`, `CacheSettingsPanel`, `DeploymentWarningsPanel`) own their draft state, confirmations, and API calls; `ModelSettings` composes them and keeps deprecations read-only. API helpers are appended to `src/lib/litellm.ts`; local response types live in `src/lib/settingsTypes.ts`.

**Tech Stack:** Svelte 5 runes, TypeScript, Tailwind 4, existing `Modal`/`InfoTooltip`, LiteLLM v1.115.1 endpoints.

**Spec:** `docs/superpowers/specs/2026-12-31-settings-editor-design.md`

## Global Constraints

- Router sends only changed fields; cache sends the full effective non-secret config (backend replaces the cache row) with untouched secrets and `redis_type` omitted.
- Never prefill or display stored secrets; blank secret means “keep stored”.
- Confirmation modal before router save, cache save, and cache flush.
- No write calls to production during verification; use a mock proxy.
- Do not stage the user's unstaged chart changes (`TrafficChart`, `SuccessRateChart`, `analytics.ts`, `litellm.ts` cached hunks, `theme.css`, `types.ts`).
- Keep existing colors/typography and panel layout.
- `npm run check` must end with `0 errors and 0 warnings`.
- No deploy.

## Review Focus

- Saving router settings must not send untouched keys or values that would clear defaults.
- Invalid JSON/number input must block the save with a clear inline error, not send a partial payload.
- Cache save/test must omit untouched `password`/`sentinel_password`/`url` so stored secrets survive; clearing a non-secret must still be possible.
- Cache field grouping must not drop unknown fields returned by the API.
- Warning actions must target the right `id` and refresh after PATCH; failures must surface.
- Confirmation modals must be keyboard/Escape closable and not submit on cancel.

---

### Task 1: Settings types and API helpers

**Files:**
- Create: `src/lib/settingsTypes.ts`
- Modify: `src/lib/litellm.ts` (append only)

**Interfaces:**
- `CacheSettingsField`, `CacheSettingsPayload`, `CacheTestResult` in `settingsTypes.ts`.
- `getRouterSettings(config): Promise<RouterField[]>` → GET `/router/settings`, reuse `normalizeRouterField`.
- `updateRouterSettings(config, settings): Promise<unknown>` → POST `/config/update` body `{ router_settings: settings }`.
- `testCacheConnection(config, settings): Promise<CacheTestResult>` → POST `/cache/settings/test` body `{ cache_settings: settings }`.
- `saveCacheSettings(config, settings): Promise<unknown>` → POST `/cache/settings` body `{ cache_settings: settings }`.
- `updateDeploymentWarning(config, id, update): Promise<unknown>` → PATCH `/health/deployment_warnings/{id}`.

- [ ] **Step 1: Add `settingsTypes.ts`**

Define the cache field/payload/test-result interfaces matching the API (`field_name`, `field_type`, `field_value`, `field_default`, `field_description`, `ui_field_name`, `options`, `current_values`, `redis_type_descriptions`).

- [ ] **Step 2: Append helpers to `litellm.ts`**

Import `CacheTestResult`/`CacheSettingsPayload` types if needed. Use `apiRequest`; keep all existing code untouched. For `getRouterSettings`, parse `payload`/`payload.fields` like `loadLiveData` and map with `normalizeRouterField`.

- [ ] **Step 3: Verify**

Run: `npm run check`
Expected: 0 errors, 0 warnings.

- [ ] **Step 4: Commit only this task's hunks**

```bash
git add src/lib/settingsTypes.ts
git add -p src/lib/litellm.ts   # select only the appended settings helpers/imports
git commit -m "feat: add settings API helpers"
```

---

### Task 2: SettingsField and router panel

**Files:**
- Create: `src/components/SettingsField.svelte`
- Create: `src/components/RouterSettingsPanel.svelte`

**Interfaces:**
- `SettingsField` props: `label`, `fieldName`, `type`, `description`, `defaultValue`, `options`, `value` (bindable string | boolean), `secret`, `disabled`, `placeholder`.
- `RouterSettingsPanel` props: `fields: RouterField[]`, `config: ConnectionConfig`, `onReload: () => Promise<void>`, `onNotify`.

- [ ] **Step 1: Write `SettingsField.svelte`**

Type-driven inputs: select for options, true/false select for Boolean, number inputs for Integer/Float, JSON textarea for Dictionary/List, password input for secret, text otherwise. Real `<label>`, `InfoTooltip` description, muted default hint. `Models_Select` support via `modelOptions` prop (optional array) for reuse in cache.

- [ ] **Step 2: Write `RouterSettingsPanel.svelte`**

- Local `routerFields`, `draft`, `original`, `dirty` derived, `error`, `saving`, `confirmOpen`, `pendingPayload`.
- Initialize from `fields`: effective value = `fieldValue ?? fieldDefault`; objects/arrays as pretty JSON; booleans as booleans; numbers as strings for input.
- `buildPayload()` validates and returns only changed keys with parsed types; throws a readable error for invalid JSON/number.
- Save opens confirmation modal listing changed field names; confirm calls `updateRouterSettings`, toast, `getRouterSettings` to refresh, reset draft.
- Refresh button re-fetches `getRouterSettings` and resets draft; Reset changes restores draft.
- Use `Modal` for confirmation.

- [ ] **Step 3: Verify**

Run: `npm run check`
Expected: 0 errors, 0 warnings.

- [ ] **Step 4: Commit**

```bash
git add src/components/SettingsField.svelte src/components/RouterSettingsPanel.svelte
git commit -m "feat: add editable router settings panel"
```

---

### Task 3: Cache and warnings panels

**Files:**
- Create: `src/components/CacheSettingsPanel.svelte`
- Create: `src/components/DeploymentWarningsPanel.svelte`

**Interfaces:**
- `CacheSettingsPanel` props: `config`, `modelNames: string[]`, `onReload`, `onNotify`.
- `DeploymentWarningsPanel` props: `warnings: DeploymentWarning[]`, `config`, `onReload`, `onNotify`.

- [ ] **Step 1: Write `CacheSettingsPanel.svelte`**

- Auto-load `getCacheSettings(config)` on mount; Reload button; `loading`, `error`.
- `cacheFields`, `original`, `draft`; initialize redacted (`***REDACTED***`) secrets as empty string + `secretStored` flag; objects/arrays as JSON; booleans as booleans.
- Group fields (Connection, Cluster/sentinel, Semantic cache, Advanced `<details>`); unknown fields fall into Advanced.
- `buildPayload()` includes `type: "redis"`, all effective non-secret fields from `current_values`, and changed fields; omit untouched secrets and `redis_type`; parse types; validate JSON/numbers. Handle URL mode: disable overridden discrete fields while a stored URL is active, and send `url: ""` only on explicit switch.
- Test connection: POST `/cache/settings/test`, inline result message.
- Save: confirmation modal listing changed field names + “cache reinitializes live”; POST `/cache/settings`; reload cache settings + `onReload()`; toast.
- Flush: confirmation modal; POST `/cache/flushall`; toast.
- Show concise status/error instead of dumping raw JSON.

- [ ] **Step 2: Write `DeploymentWarningsPanel.svelte`**

- Render severity badge (critical red, warning amber, neutral), id, ignored state/until.
- Actions: Ignore, Snooze 7d, Snooze 30d when not ignored; Restore when ignored.
- Per-warning busy; PATCH `updateDeploymentWarning`; toast; `onReload()`; surface errors.

- [ ] **Step 3: Verify**

Run: `npm run check`
Expected: 0 errors, 0 warnings.

- [ ] **Step 4: Commit**

```bash
git add src/components/CacheSettingsPanel.svelte src/components/DeploymentWarningsPanel.svelte
git commit -m "feat: add editable cache settings and warning actions"
```

---

### Task 4: Compose ModelSettings

**Files:**
- Rewrite: `src/components/ModelSettings.svelte`

**Interfaces:**
- Consumes all three panels and existing deprecations rendering.

- [ ] **Step 1: Replace ModelSettings**

Keep the two-column layout. Left: `RouterSettingsPanel` + `DeploymentWarningsPanel`. Right: model deprecations (unchanged) + `CacheSettingsPanel`. Remove the old `getCacheSettings`/`flushCache` local handlers and raw JSON `cacheOutput` state.

- [ ] **Step 2: Verify**

Run: `npm run check && npm run build`
Expected: 0/0; build exit 0.

- [ ] **Step 3: Commit**

```bash
git add src/components/ModelSettings.svelte
git commit -m "feat: wire editable settings page"
```

---

### Task 5: Mock verification

**Files:** none expected.

- [ ] **Step 1: Playwright mock proxy**

Use the existing mock route pattern or local mock server to verify:
- Router: edit `num_retries`; confirmation shows only `num_retries`; POST `/config/update` body `{router_settings:{num_retries:...}}`; invalid JSON blocks save.
- Cache: auto-load; Test connection posts changed fields + `type:"redis"`; untouched password omitted; Save confirmation + POST; Flush confirmation + POST.
- Warnings: Ignore/Snooze/Restore PATCH bodies and refresh; error toast on 503.
- No production writes.

- [ ] **Step 2: Static checks**

Run: `npm run check && npm run build`
Expected: 0/0; build exit 0.

- [ ] **Step 3: Report**

Show results; do not deploy.

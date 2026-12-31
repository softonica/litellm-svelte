# Settings Editor (`/models/settings`)

Date: 2026-12-31
Status: proposed

## Intent

Make `/models/settings` functional instead of read-only: edit and save router settings, edit/test/save cache settings, and act on deployment warnings (ignore, snooze, restore). Model deprecations stay informational.

## Goals

- Schema-driven forms generated from the API's field metadata (22 router fields, 27 cache fields).
- Router sends only changed fields; cache sends the full effective non-secret config because the v1.115.1 backend replaces the cache row. Show a confirmation before global/cache writes.
- Never display or resubmit stored secrets. Blank secret input means “keep stored secret”.
- Surface API errors inline/toast; refresh from the server after writes.
- Keep existing colors/typography and the current panel layout.

## Non-goals

- No general settings, model list, YAML editor, or arbitrary config editing.
- No raw `config.yaml` editing; no file-system changes.
- No auto-save; no optimistic UI for failed writes.
- No changes to model deprecations.
- No deploy in this work.

## Constraints

- Frontend-only. Proxy endpoints already exist in LiteLLM v1.115.1:
  - `GET /router/settings`, `POST /config/update` (`{router_settings: {...}}`), proxy-admin only.
  - `GET /cache/settings`, `POST /cache/settings/test`, `POST /cache/settings` (`{cache_settings: {...}}`), `POST /cache/flushall`.
  - `PATCH /health/deployment_warnings/{id}` (`{ignored, snooze_seconds?}`).
- `store_model_in_db` is true; cache is Redis.
- Field metadata drives type, options, default, and description.
- Do not touch the user's unstaged chart files (`TrafficChart`, `SuccessRateChart`, `analytics.ts`, `litellm.ts` cached changes, `theme.css`, `types.ts`) beyond appending settings API helpers to `litellm.ts`; stage only our hunks.

## Approaches

1. **Schema-driven form + one field component** — parse `field_type` and `options` into inputs; reuse for router and cache. Handles all fields uniformly.
2. **Hand-written forms per section** — best control, but 49 fields of brittle markup.
3. **Raw JSON textarea per section** — fastest, but poor usability and higher risk of malformed writes.

Chosen: **1**.

## Design

### Shared field renderer

`src/components/SettingsField.svelte`:

- Props: `label`, `fieldName`, `type`, `description`, `defaultValue`, `options`, `value` (bindable), `secret`, `disabled`, `placeholder`.
- Renders:
  - options present → `<select>`
  - `Boolean` → `<select>` true/false
  - `Integer` / `Float` → `<input type="number">` (`step="1"` / `step="any"`)
  - `Dictionary` / `List` → `<textarea>` with pretty JSON, monospace, 4 rows
  - `Models_Select` → `<select>` from `data.models` names, with a blank option
  - secret (`password`, `sentinel_password`, `url`) → `<input type="password">`, blank when server value is `***REDACTED***`, placeholder “Stored secret — leave blank to keep”
  - otherwise `<input type="text">`
- Label is a real `<label>`; description via `InfoTooltip`; default shown as a muted hint.
- No internal API calls.

### Router settings

- Local `routerFields` initialized from `data.routerSettings`; explicit **Refresh** re-fetches `GET /router/settings`.
- Draft values initialized from `fieldValue ?? fieldDefault` (objects/arrays as pretty JSON).
- Dirty detection compares parsed draft to the initial effective value.
- **Save** validates numbers/JSON, then opens a confirmation modal listing only changed field names (never values). Confirm → `POST /config/update` with `{ router_settings: { changed fields } }`.
- On success: toast, re-fetch router settings, reset draft. On failure: keep draft and show the API error.
- **Reset changes** restores the draft.
- Save disabled when clean or busy.

### Cache settings

- Auto-load `GET /cache/settings` on mount; **Reload** repeats it.
- Render fields grouped:
  - Connection: `redis_type`, `url`, `host`, `port`, `db`, `username`, `password`, `ssl`, `namespace`, `ttl`, `max_connections`
  - Cluster/sentinel: `redis_startup_nodes`, `sentinel_nodes`, `service_name`, `sentinel_password`
  - Semantic cache: `similarity_threshold`, `redis_semantic_cache_embedding_model`, `semantic_cache_scope`
  - Advanced (`<details>` collapsed): GCP/SSL/AWS fields and any unknown field
- `redis_type` is a read-only derived indicator (the backend derives it from connection mode and strips it on save); it is excluded from payloads.
- Secret handling: server `***REDACTED***` becomes an empty password input; unchanged secrets are omitted from payloads. Typing a value sends it; clearing a non-secret sends an empty value.
- Cache payload: always include `type: "redis"`, every effective non-secret field from `current_values`, and changed fields. Omit untouched secrets and `redis_type`. This is required because `_merge_over_saved` only restores sensitive fields; the backend replaces the row.
- URL mode: when a stored `url` exists, show that URL mode is active and disable the overridden discrete fields (`host`, `port`, `db`, `username`, `password`). Provide an explicit “Switch to host/port” action that sends `url: ""`; typing a new URL replaces the stored one. This prevents silent no-op edits and preserves URL-mode settings.
- **Test connection** → `POST /cache/settings/test` with the payload; show inline result (`success`/`failed` message). No save.
- **Save cache** → confirmation modal listing changed field names + note that cache reinitializes live; `POST /cache/settings`; on success reload cache settings and toast.
- **Flush cache** → confirmation modal (destructive); `POST /cache/flushall`; toast; keep existing JSON output behavior only for errors/optional debug? Remove the raw JSON dump from normal view; show a concise result.

### Deployment warnings

- Keep the list; add actions per warning:
  - Not ignored: **Ignore** (`{ignored: true}`), **Snooze 7d**, **Snooze 30d** (`{ignored: true, snooze_seconds: 604800|2592000}`).
  - Ignored: **Restore** (`{ignored: false}`).
- Per-warning busy state; PATCH `/health/deployment_warnings/{id}`; toast; `onReload()` to refresh warnings.
- Severity tone: `critical` red, `warning` amber, otherwise neutral.
- Env-var-ignored warnings (`ignore.source === "env_var"`) show the env var name and hide Restore; only admin ignores can be restored.
- If PATCH fails (e.g., no DB), show the API error.

### API helpers (`src/lib/litellm.ts`)

- `getRouterSettings(config): Promise<unknown>` → GET `/router/settings`.
- `updateRouterSettings(config, settings: Record<string, unknown>): Promise<unknown>` → POST `/config/update`.
- `testCacheConnection(config, settings): Promise<{ status: string; message?: string; error?: string }>` → POST `/cache/settings/test`.
- `saveCacheSettings(config, settings): Promise<unknown>` → POST `/cache/settings`.
- `updateDeploymentWarning(config, id, update: { ignored: boolean; snooze_seconds?: number }): Promise<unknown>` → PATCH `/health/deployment_warnings/{id}`.
- Reuse existing `getCacheSettings` and `flushCache`; reuse `normalizeRouterField` for GET router settings.

### Files

- Create: `src/components/SettingsField.svelte`
- Rewrite: `src/components/ModelSettings.svelte`
- Modify: `src/lib/litellm.ts` (append helpers only)
- Optional: `src/lib/settingsTypes.ts` for local response/field types

## Verification

- `npm run check` → 0 errors, 0 warnings; `npm run build` → exit 0.
- Playwright with a mock proxy (never write to production during tests):
  - Router: edit `num_retries`, save sends only that key; confirmation shows field name; success refreshes; invalid JSON blocks save.
  - Cache: auto-loads; test connection success/failure; save omits untouched password; flush requires confirmation.
  - Warnings: ignore/snooze/restore send the right PATCH bodies and refresh.
- Live read-only check: GET endpoints load; do not POST/PATCH production.
- Ask before deploy.

## Risks

- `/config/update` changes global router settings in the DB; only changed keys are sent and confirmation lists them.
- Cache save reinitializes Redis cache live; confirmation + test connection mitigate.
- Config-owned router fields (if returned) cannot be changed via DB; surface the API error and keep the draft.
- No rollback UI; the user can edit values back.

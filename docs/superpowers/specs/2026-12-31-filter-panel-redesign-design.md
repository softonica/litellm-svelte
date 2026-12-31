# Filter Panel Redesign

Date: 2026-12-31
Status: approved
Reference: `https://tordl.vidsku.com/torrents` (source: `/home/tordl/web/src/routes/torrents/+page.svelte`)

## Intent

Replace the dashboard's flat search/select toolbar with the reference's collapsible, labeled filter layout while keeping the existing dark theme and per-page live search. Search stays always visible above the panel; filters collapse under a `Filter` summary with an active-count badge and a reset action.

Layout only: color, typography, spacing scale, borders, and shadows continue to come from the existing project tokens (`src/theme.css`, `src/app.css`). Nothing from the reference palette is imported.

## Goals

- One consistent filter pattern across list pages.
- Search remains visible and works exactly as today.
- Filter values stay page-local; no API or data-flow changes.
- Mobile-first: search full width, controls wrap, panel grid adapts.
- Reuse one shared implementation instead of eight copies.

## Non-goals

- No new backend/API filters, no query-string persistence.
- No changes to `Overview` header filters (compact dashboard controls, not a list filter).
- No theme change; the reference's cyan/glass palette is not copied.
- No change to `CommandPalette` (global `Ctrl K` search).

## Constraints

- Svelte 5 runes, Tailwind 4, existing tokens in `src/theme.css`.
- Shared classes: `.panel`, `.input`, `.select`, `.badge`, `.divider`.
- `svelte-check` must stay at 0 errors / 0 warnings.
- Keep all current filter behavior and reset semantics.

## Approaches

1. **Inline restyle per page** — copy the reference markup into each toolbar. Fast, but eight copies drift.
2. **Shared components + small CSS layer** — `SearchField.svelte`, `FilterPanel.svelte`, `FilterSelect.svelte`, plus `.filter-label` / `.filter-grid`. More upfront work, one behavior.
3. **Exact reference clone** — collapsible panel that also hides search, cyan glass palette, global-only search. Rejected: breaks per-page search and the project theme.

Chosen: **2**.

## Design

### Components

`src/components/SearchField.svelte`
- Bindable `value`, `placeholder`, optional wrapper class.
- Search icon left, clear `X` right, same 32px height and `text-px10` as today.

`src/components/FilterPanel.svelte`
- Renders a native `<details class="group filter-panel">` inside the existing table panel, directly below the search/action toolbar.
- Summary: sliders icon (`text-violet-400`), `Filter`, active-count badge (`bg-violet-400 text-zinc-950`) when > 0, chevron that rotates when open. Hover uses the existing subtle tint.
- Body: top border, `p-3 sm:p-4`, `.filter-grid`, then “Reset semua filter” text button when active.
- Closed by default; no JS state.
- No extra card, border radius, background, or shadow: the parent `.panel` already supplies them.

`src/app.css`
- `.filter-label`: 9px, 600, uppercase, letter-spacing, `--neutral-500`, 6px bottom margin.
- `.filter-grid`: `grid`, `repeat(auto-fit, minmax(150px, 1fr))`, 10px gap.
- Hide the native `details` marker.

Filter fields stay native `<select>` elements wrapped in a labeled div; no select-wrapper component.

### Page mapping

| Page | Always visible | Panel fields | Active count |
| --- | --- | --- | --- |
| Logs | search, range, export | status, model, project, cache | non-default fields |
| Models (models) | search, range, add | provider, mode, health | non-default fields |
| Models (deployments) | search, count | status | non-default |
| Keys | search, range, create | status, environment | non-default fields |
| Users | search, create | role | non-default |
| Teams, Budgets, Credentials, PassThrough | search, action | none | no panel |

Search-only pages use `SearchField` only; their toolbars otherwise stay unchanged.

### Behavior

- Search filtering and debounce-free derived filtering are unchanged.
- Panel reset clears only panel fields; the search `X` clears search.
- Empty-state “clear filters” keeps working and also clears search where it exists today.
- Range selector, export, and create/add buttons stay in the top row.
- Panel is collapsed by default on every page.

## Verification

- `npm run check` → 0 errors, 0 warnings.
- `npm run build`.
- Playwright smoke test on Logs, Models, Keys, Users: search still filters, panel opens/closes, badge count updates, reset restores rows, mobile viewport has no overflow.
- Deploy only after verification and review.

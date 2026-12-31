# Filter Panel Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the dashboard's search/filter area to the reference's labeled, collapsible layout while preserving existing behavior and the project's own color scheme.

**Architecture:** Two small shared Svelte 5 components (`SearchField`, `FilterPanel`) plus three CSS classes replace eight copies of inline search/filter markup. Each list page keeps its current state, derived filtering, and actions; only the surrounding markup and class structure change.

**Tech Stack:** SvelteKit 3, Svelte 5 runes, Tailwind 4, existing `src/theme.css` / `src/app.css` tokens, `svelte-check`.

**Spec:** `docs/superpowers/specs/2026-12-31-filter-panel-redesign-design.md`

## Global Constraints

- Layout only: no palette, typography, border, or shadow changes outside the two new components and the three new CSS classes.
- Search stays visible above the filter panel; the panel is collapsed by default.
- No API, state-shape, or derived-filter changes.
- No new dependencies and no test framework.
- `npm run check` must end with `0 errors and 0 warnings`.
- `Overview` header filters and `CommandPalette` are untouched.

## Review Focus

- Mobile: search, range selector, and action buttons must wrap without horizontal overflow.
- `details`/`summary` must remain keyboard-operable and must not show the native triangle.
- Active-count badges must match the visible non-default filter values and reach zero after reset.
- Empty states that offer “clear filters” must still clear both search and panel fields where they do today.
- Page-local search text must not be wiped when only the filter panel is reset.

---

### Task 1: Shared layout primitives

**Files:**
- Create: `src/components/SearchField.svelte`
- Create: `src/components/FilterPanel.svelte`
- Modify: `src/app.css`

**Interfaces:**
- `SearchField.svelte` props: `value = $bindable("")`, `placeholder = "Search…"`, `ariaLabel = placeholder`, `class = ""`. Renders the existing icon/input/clear-button markup at `h-8`, `text-px10`.
- `FilterPanel.svelte` props: `activeCount = 0`, `onReset?: () => void`, `children: Snippet`. Renders `<details class="group filter-panel">` with a summary row and a body grid.
- CSS: `.filter-label`, `.filter-grid`, `.filter-panel summary::-webkit-details-marker`.

- [ ] **Step 1: Write `SearchField.svelte`**

Use `Search` and `X` from `@lucide/svelte`; the clear button appears only when `value` is non-empty and sets `value = ""`. Wrapper accepts the caller's width class.

- [ ] **Step 2: Write `FilterPanel.svelte`**

Summary row: `SlidersHorizontal` at `size={13}`, text `Filter`, optional badge `${activeCount} aktif` with existing `badge` class plus `border-transparent bg-violet-400 text-zinc-950`, chevron with `group-open:rotate-180`. Body: `border-t divider p-3 sm:p-4`, `div class="filter-grid"` with `{@render children()}`, then the reset button (`Reset semua filter`) only when `activeCount > 0 && onReset`.

- [ ] **Step 3: Add CSS classes to `src/app.css`**

```css
.filter-label { display: block; margin-bottom: 6px; color: var(--neutral-500); font-size: var(--fs-9); font-weight: 600; letter-spacing: .06em; text-transform: uppercase; }
.filter-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.filter-panel summary { list-style: none; }
.filter-panel summary::-webkit-details-marker { display: none; }
```

- [ ] **Step 4: Verify**

Run: `npm run check`
Expected: `svelte-check found 0 errors and 0 warnings`.

- [ ] **Step 5: Commit**

```bash
git add src/components/SearchField.svelte src/components/FilterPanel.svelte src/app.css docs/superpowers/specs/2026-12-31-filter-panel-redesign-design.md
git commit -m "feat: add shared filter panel layout components"
```

---

### Task 2: Logs page

**Files:**
- Modify: `src/components/Logs.svelte`

**Interfaces:**
- Consumes: `SearchField`, `FilterPanel` from Task 1.

- [ ] **Step 1: Replace the toolbar search markup**

Swap the inline search block for `<SearchField bind:value={search} placeholder="Search request ID, user, key, trace…" class="flex-1 xl:max-w-sm" />`. Remove `Search` and `X` from imports if no longer used.

- [ ] **Step 2: Move the four selects into the panel**

After the toolbar div, add:

```svelte
<FilterPanel activeCount={activeFilters} onReset={clearPanelFilters}>
  <div><span class="filter-label">Status</span><select ...>...</select></div>
  <div><span class="filter-label">Model</span><select ...>...</select></div>
  <div><span class="filter-label">Project</span><select ...>...</select></div>
  <div><span class="filter-label">Cache</span><select ...>...</select></div>
</FilterPanel>
```

Keep the existing options and `bind:value` bindings. Remove the top “Clear” button (the panel owns reset); keep the count row and bottom clear-all behavior.

- [ ] **Step 3: Add derived count and reset**

```ts
const activeFilters = $derived([status !== "all", model !== "all", project !== "all", cache !== "all"].filter(Boolean).length);
const clearPanelFilters = () => { status = "all"; model = "all"; project = "all"; cache = "all"; };
```

`hasFilters` may keep including `search` for the bottom empty-state action; `clearFilters` stays as-is.

- [ ] **Step 4: Verify**

Run: `npm run check`
Expected: 0 errors, 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add src/components/Logs.svelte
git commit -m "feat: apply filter panel layout to logs"
```

---

### Task 3: Models page

**Files:**
- Modify: `src/components/Models.svelte`

**Interfaces:**
- Consumes: `SearchField`, `FilterPanel` from Task 1.

- [ ] **Step 1: Models table**

Replace the inline search with `SearchField`; move provider/mode/health selects into a `FilterPanel` after the toolbar, each with a `.filter-label`. Add:

```ts
const activeModelFilters = $derived([provider !== "all", mode !== "all", health !== "all"].filter(Boolean).length);
const clearModelFilters = () => { provider = "all"; mode = "all"; health = "all"; };
```

- [ ] **Step 2: Deployments table**

Replace `depSearch` markup with `SearchField`; move the status select into a second `FilterPanel` after that section's toolbar. Add:

```ts
const activeDeploymentFilters = $derived(depStatus !== "all" ? 1 : 0);
const clearDeploymentFilters = () => { depStatus = "all"; };
```

Keep the result-count span in the toolbar.

- [ ] **Step 3: Verify**

Run: `npm run check`
Expected: 0 errors, 0 warnings.

- [ ] **Step 4: Commit**

```bash
git add src/components/Models.svelte
git commit -m "feat: apply filter panel layout to models"
```

---

### Task 4: Keys and Users pages

**Files:**
- Modify: `src/components/Keys.svelte`
- Modify: `src/components/Users.svelte`

**Interfaces:**
- Consumes: `SearchField`, `FilterPanel` from Task 1.

- [ ] **Step 1: Keys**

Replace search with `SearchField`; move status/environment into a `FilterPanel`. Add `activeKeyFilters` and `clearKeyFilters` covering those two fields. Keep range and create button in the toolbar.

- [ ] **Step 2: Users**

Replace search with `SearchField`; move role into a `FilterPanel`. Add `activeUserFilters` and `clearUserFilters` for `role`. Keep the create button and tooltip in the toolbar.

- [ ] **Step 3: Verify**

Run: `npm run check`
Expected: 0 errors, 0 warnings.

- [ ] **Step 4: Commit**

```bash
git add src/components/Keys.svelte src/components/Users.svelte
git commit -m "feat: apply filter panel layout to keys and users"
```

---

### Task 5: Search-only pages

**Files:**
- Modify: `src/components/Teams.svelte`
- Modify: `src/components/Budgets.svelte`
- Modify: `src/components/Credentials.svelte`
- Modify: `src/components/PassThrough.svelte`

**Interfaces:**
- Consumes: `SearchField` from Task 1.

- [ ] **Step 1: Swap the four search blocks**

Replace each inline search/clear markup with `SearchField` using the existing placeholder and `bind:value={search}`. Remove unused `Search`/`X` imports. Do not add a filter panel; these pages have no additional fields.

- [ ] **Step 2: Verify**

Run: `npm run check`
Expected: 0 errors, 0 warnings.

- [ ] **Step 3: Commit**

```bash
git add src/components/Teams.svelte src/components/Budgets.svelte src/components/Credentials.svelte src/components/PassThrough.svelte
git commit -m "feat: use shared search field on remaining list pages"
```

---

### Task 6: Verification and visual smoke test

**Files:**
- No source changes expected.

- [ ] **Step 1: Static checks and build**

Run: `npm run check && npm run build`
Expected: check reports `0 errors and 0 warnings`; build exits 0.

- [ ] **Step 2: Playwright smoke test**

With the dev server on `http://127.0.0.1:7071/`, verify on Logs, Models, Keys, and Users:
- Panel starts collapsed with no active badge.
- Opening shows labeled fields; selecting a value shows `1 aktif`.
- Reset clears the select, badge disappears, and rows return.
- Search still filters and its `X` clears only search.
- 390px viewport has no horizontal overflow.

- [ ] **Step 3: Report**

Show the verified commands and results. Ask before deploying; do not deploy in this plan.

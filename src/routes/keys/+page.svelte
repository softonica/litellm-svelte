<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { app, createKey, notify, reload } from "#lib/app.svelte.ts";
  import { filterByPeriod } from "#lib/analytics.ts";
  import { navigateTo } from "#lib/nav.ts";
  import { keysPath, readKeysQuery, type KeyTab } from "#lib/keyUrl.ts";
  import Keys from "#components/Keys.svelte";
  import KeyDetail from "#components/keys/KeyDetail.svelte";

  const budgetLogs = $derived(filterByPeriod(app.recentLogs, app.range));
  const query = $derived(readKeysQuery(page.url.searchParams));

  /**
   * Rewrites the URL without a new history entry. `replaceState` only fills `page.shallow.url`
   * in SvelteKit 3, so `page.url` (the query source) would never change; `goto` with `replace`
   * and no scroll/focus reset updates the URL bar and re-renders in place.
   */
  const replaceUrl = (path: string) => {
    void goto(path, { replace: true, reset: false }).catch(() => undefined);
  };
  // Opening a key pushes history so Back returns to the list; tab and filter changes replace it.
  const openKey = (id: string) => {
    void goto(keysPath({ ...query, key: id, tab: "overview" }));
  };
  const back = () => {
    void goto(keysPath({ ...query, key: null, tab: "overview" }), { replace: true });
  };
  const changeTab = (tab: KeyTab) => {
    replaceUrl(keysPath({ ...query, tab }));
  };
  const changeToken = (token: string) => {
    replaceUrl(keysPath({ ...query, key: token }));
  };
  const changeFilters = (patch: Partial<{ q: string; status: string; env: string }>) => {
    replaceUrl(keysPath({ ...query, ...patch }));
  };
  /**
   * Components call `onNotify(message, tone)`; `notify` expects `(title, description, tone)`,
   * so without this adapter the tone would be rendered as the toast description.
   */
  const notifyAdapter = (message: string, tone?: "default" | "success" | "error") => notify(message, undefined, tone);
</script>

{#if query.key}
  <KeyDetail
    token={query.key}
    tab={query.tab}
    data={app.data}
    config={app.connectionConfig}
    canEdit={app.connected}
    canDelete={app.connected}
    onBack={back}
    onTabChange={changeTab}
    onTokenChange={changeToken}
    onNotify={notifyAdapter}
  />
{:else}
  <Keys
    data={app.data}
    logs={budgetLogs}
    range={app.range}
    onRangeChange={(next) => (app.range = next)}
    config={app.connectionConfig}
    filters={{ q: query.q, status: query.status, env: query.env }}
    onFiltersChange={changeFilters}
    onOpenKey={openKey}
    onCreateKey={createKey}
    onOpenBudgets={() => navigateTo("budgets")}
    onReload={reload}
    onNotify={notifyAdapter}
  />
{/if}

<script lang="ts">
  import { app, createKey, revokeKey, updateKey, reload, notify } from "#lib/app.svelte.ts";
  import { filterByPeriod } from "#lib/analytics.ts";
  import { navigateTo } from "#lib/nav.ts";
  import Keys from "#components/Keys.svelte";

  const logsReady = $derived(app.logsRange === app.range);
  const budgetLogs = $derived(logsReady ? filterByPeriod(app.data.logs, app.range) : []);
</script>

<Keys
  data={app.data}
  logs={budgetLogs}
  range={app.range}
  onRangeChange={(next) => (app.range = next)}
  config={app.connectionConfig}
  onCreateKey={createKey}
  onRevokeKey={revokeKey}
  onUpdateKey={updateKey}
  onOpenBudgets={() => navigateTo("budgets")}
  onReload={reload}
  onNotify={notify}
/>

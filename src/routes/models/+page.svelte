<script lang="ts">
  import { app, reload, runHealthCheck, notify, applyModelDeletion } from "#lib/app.svelte.ts";
  import { filterByPeriod } from "#lib/analytics.ts";
  import { navigateTo } from "#lib/nav.ts";
  import Models from "#components/Models.svelte";

  const logsReady = $derived(app.logsRange === app.range);
  const periodLogs = $derived(logsReady ? filterByPeriod(app.data.logs, app.range) : []);
</script>

<Models
  data={app.data}
  logs={periodLogs}
  range={app.range}
  onRangeChange={(next) => (app.range = next)}
  config={app.connectionConfig}
  onTestModel={(name) => { app.playgroundModel = name; navigateTo("playground"); }}
  onCheckHealth={runHealthCheck}
  onReload={reload}
  onDeleted={applyModelDeletion}
  onNotify={notify}
/>

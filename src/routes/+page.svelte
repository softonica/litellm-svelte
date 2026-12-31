<script lang="ts">
  import { app, refresh } from "#lib/app.svelte.ts";
  import { navigateTo } from "#lib/nav.ts";
  import Overview from "#components/Overview.svelte";

  const overviewLogs = $derived(app.recentLogs.filter((log) => app.model === "all" || log.model === app.model));
</script>

<Overview
  data={app.data}
  loading={app.loading}
  logs={overviewLogs}
  range={app.range}
  onRangeChange={(next) => (app.range = next)}
  model={app.model}
  onModelChange={(next) => (app.model = next)}
  onRetry={() => { refresh().catch(() => undefined); }}
  config={app.connectionConfig}
  logsRange={app.logsRange}
  onLogsRangeChange={(next) => (app.logsRange = next)}
  onSelectLog={(log) => (app.selectedLog = log)}
  onNavigate={(next) => navigateTo(next)}
/>

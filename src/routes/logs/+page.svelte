<script lang="ts">
  import { app, ensureRangeLogs } from "#lib/app.svelte.ts";
  import { filterByPeriod } from "#lib/analytics.ts";
  import Logs from "#components/Logs.svelte";

  const logsReady = $derived(app.logsRange === app.range);
  const periodLogs = $derived(logsReady ? filterByPeriod(app.data.logs, app.range) : []);
</script>

<Logs
  data={app.data}
  logs={periodLogs}
  logsLoading={app.logsLoading || (!logsReady && !app.logsError)}
  logsError={app.logsError}
  logsTruncated={app.logsTruncated}
  onRetryLogs={() => ensureRangeLogs(app.range, true)}
  range={app.range}
  onRangeChange={(next) => (app.range = next)}
  onSelectLog={(log) => (app.selectedLog = log)}
  statusPreset={app.logStatusPreset}
/>

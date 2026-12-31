<script lang="ts">
  import { app, ensureRangeLogs } from "#lib/app.svelte.ts";
  import { navigateTo } from "#lib/nav.ts";
  import { filterByPeriod } from "#lib/analytics.ts";
  import Overview from "#components/Overview.svelte";

  const logsReady = $derived(app.logsRange === app.range);
  const periodLogs = $derived(logsReady ? filterByPeriod(app.data.logs, app.range) : []);
  const previousPeriodLogs = $derived(logsReady ? filterByPeriod(app.data.logs, app.range, true) : []);
  const overviewLogs = $derived(periodLogs.filter((log) => (app.model === "all" || log.model === app.model) && (app.project === "all" || log.project === app.project)));
  const previousOverviewLogs = $derived(previousPeriodLogs.filter((log) => (app.model === "all" || log.model === app.model) && (app.project === "all" || log.project === app.project)));
  const overviewRecentLogs = $derived(app.recentLogs.filter((log) => (app.model === "all" || log.model === app.model) && (app.project === "all" || log.project === app.project)));
</script>

<Overview
  data={app.data}
  logs={overviewLogs}
  previousLogs={previousOverviewLogs}
  recentLogs={overviewRecentLogs}
  logsLoading={app.logsLoading || (!logsReady && !app.logsError)}
  recentLogsLoading={app.recentLogsLoading}
  logsError={app.logsError}
  logsTruncated={app.logsTruncated}
  onRetryLogs={() => ensureRangeLogs(app.range, true)}
  range={app.range}
  onRangeChange={(next) => (app.range = next)}
  model={app.model}
  onModelChange={(next) => (app.model = next)}
  project={app.project}
  onProjectChange={(next) => (app.project = next)}
  onSelectLog={(log) => (app.selectedLog = log)}
  onNavigate={(next) => navigateTo(next)}
/>

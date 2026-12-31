<script lang="ts">
  import { app } from "#lib/app.svelte.ts";
  import { navigateTo } from "#lib/nav.ts";
  import Overview from "#components/Overview.svelte";

  const overviewRecentLogs = $derived(app.recentLogs.filter((log) => (app.model === "all" || log.model === app.model) && (app.project === "all" || log.project === app.project)));
</script>

<Overview
  data={app.data}
  logs={overviewRecentLogs}
  previousLogs={[]}
  range={app.range}
  onRangeChange={(next) => (app.range = next)}
  model={app.model}
  onModelChange={(next) => (app.model = next)}
  project={app.project}
  onProjectChange={(next) => (app.project = next)}
  onSelectLog={(log) => (app.selectedLog = log)}
  onNavigate={(next) => navigateTo(next)}
/>

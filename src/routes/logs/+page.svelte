<script lang="ts">
  import { app } from "#lib/app.svelte.ts";
  import { filterByPeriod } from "#lib/analytics.ts";
  import Logs from "#components/Logs.svelte";

  const periodLogs = $derived(filterByPeriod(app.data.logs, app.range));
</script>

<Logs data={app.data} logs={periodLogs} range={app.range} onRangeChange={(next) => (app.range = next)} onSelectLog={(log) => (app.selectedLog = log)} statusPreset={app.logStatusPreset} />

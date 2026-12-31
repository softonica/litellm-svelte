<script lang="ts">
  import { app } from "#lib/app.svelte.ts";
  import Logs from "#components/Logs.svelte";
</script>

<Logs
  data={app.data}
  config={app.connectionConfig}
  range={app.logsRange}
  onRangeChange={(next) => (app.logsRange = next)}
  onSelectLog={(log) => (app.selectedLog = log)}
  statusPreset={app.logStatusPreset}
/>

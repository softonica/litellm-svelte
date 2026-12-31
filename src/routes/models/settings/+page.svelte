<script lang="ts">
  import { app, reload, notify } from "#lib/app.svelte.ts";
  import ModelSettings from "#components/ModelSettings.svelte";
</script>

<ModelSettings data={app.data} config={app.connectionConfig} onReload={reload} onNotify={(message, tone) => notify(message, undefined, tone)} />

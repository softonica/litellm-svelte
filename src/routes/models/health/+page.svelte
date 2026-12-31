<script lang="ts">
  import { app, reload, notify } from "#lib/app.svelte.ts";
  import ModelHealth from "#components/ModelHealth.svelte";
</script>

<ModelHealth data={app.data} config={app.connectionConfig} onReload={reload} onNotify={notify} />

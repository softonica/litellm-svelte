<script lang="ts">
  import { app, reload, reloadModels, notify } from "#lib/app.svelte.ts";
  import AutoRouters from "#components/AutoRouters.svelte";
</script>

<AutoRouters data={app.data} config={app.connectionConfig} onReload={reload} onReloadModels={reloadModels} onNotify={notify} />

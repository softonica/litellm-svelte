<script lang="ts">
  import { app, reload, notify } from "#lib/app.svelte.ts";
  import Teams from "#components/Teams.svelte";
</script>

<Teams data={app.data} config={app.connectionConfig} onReload={reload} onNotify={notify} />

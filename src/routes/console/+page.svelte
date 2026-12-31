<script lang="ts">
  import { app, reload, notify } from "#lib/app.svelte.ts";
  import Console from "#components/Console.svelte";
</script>

<Console config={app.connectionConfig} onReload={reload} onNotify={notify} />

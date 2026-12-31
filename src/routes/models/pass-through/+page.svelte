<script lang="ts">
  import { app, reload, notify } from "#lib/app.svelte.ts";
  import PassThrough from "#components/PassThrough.svelte";
</script>

<PassThrough data={app.data} config={app.connectionConfig} onReload={reload} onNotify={notify} />

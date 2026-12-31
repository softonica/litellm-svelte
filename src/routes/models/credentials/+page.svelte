<script lang="ts">
  import { app, reload, notify } from "#lib/app.svelte.ts";
  import Credentials from "#components/Credentials.svelte";
</script>

<Credentials data={app.data} config={app.connectionConfig} onReload={reload} onNotify={notify} />

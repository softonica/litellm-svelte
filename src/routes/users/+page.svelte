<script lang="ts">
  import { app, reload, notify } from "#lib/app.svelte.ts";
  import Users from "#components/Users.svelte";
</script>

<Users data={app.data} config={app.connectionConfig} onReload={reload} onNotify={notify} />

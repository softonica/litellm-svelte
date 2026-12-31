<script lang="ts">
  import { app, reload, notify } from "#lib/app.svelte.ts";
  import Budgets from "#components/Budgets.svelte";
</script>

<Budgets data={app.data} config={app.connectionConfig} onReload={reload} onNotify={notify} />

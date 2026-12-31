<script lang="ts">
  import { app, sendChat, notify } from "#lib/app.svelte.ts";
  import Playground from "#components/Playground.svelte";
</script>

<Playground
  data={app.data}
  model={app.playgroundModel}
  onModelChange={(name) => (app.playgroundModel = name)}
  baseUrl={app.connectionConfig.baseUrl}
  hasAuth={Boolean(app.connectionConfig.apiKey)}
  onSend={sendChat}
  onConnect={() => (app.settingsOpen = true)}
  onNotify={(message) => notify(message, undefined, "success")}
/>

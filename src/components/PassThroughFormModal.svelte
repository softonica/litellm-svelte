<script lang="ts">
  import { Plus, Save } from "@lucide/svelte";
  import type { PassThroughEndpoint } from "../types";
  import type { PassThroughInput } from "../lib/litellm";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";

  let {
    open,
    endpoint,
    onClose,
    onSave,
  }: {
    open: boolean;
    endpoint: PassThroughEndpoint | null;
    onClose: () => void;
    onSave: (input: PassThroughInput) => Promise<void>;
  } = $props();

  const methodOptions = ["GET", "POST", "PUT", "PATCH", "DELETE"];
  let form = $state<PassThroughInput>({ displayName: "", path: "", target: "", methods: ["GET"], headers: "{}", defaultQueryParams: "{}", includeSubpath: false, costPerRequest: 0, timeout: undefined, auth: true });
  let busy = $state(false);
  let error = $state("");

  $effect(() => {
    if (!open) return;
    error = "";
    if (endpoint) {
      form = {
        id: endpoint.id,
        displayName: endpoint.displayName,
        path: endpoint.path,
        target: endpoint.target,
        methods: endpoint.methods.length ? [...endpoint.methods] : ["GET"],
        headers: JSON.stringify(endpoint.headers, null, 2),
        defaultQueryParams: JSON.stringify(endpoint.defaultQueryParams, null, 2),
        includeSubpath: endpoint.includeSubpath,
        costPerRequest: endpoint.costPerRequest,
        timeout: endpoint.timeout ?? undefined,
        auth: endpoint.auth,
      };
    } else {
      form = { displayName: "", path: "", target: "", methods: ["GET"], headers: "{}", defaultQueryParams: "{}", includeSubpath: false, costPerRequest: 0, timeout: undefined, auth: true };
    }
  });

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!form.path.trim()) { error = "Path wajib diisi, contoh /vertex-ai."; return; }
    if (!form.target.trim()) { error = "Target URL wajib diisi."; return; }
    busy = true;
    error = "";
    try {
      await onSave({ ...form, timeout: form.timeout === undefined || Number.isNaN(form.timeout) ? undefined : Number(form.timeout) });
      onClose();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal menyimpan pass-through endpoint";
    } finally {
      busy = false;
    }
  };
</script>

<Modal
  {open}
  onClose={() => !busy && onClose()}
  title={endpoint ? `Edit pass-through · ${endpoint.displayName}` : "Create pass-through endpoint"}
  description={endpoint ? "Update endpoint dengan POST /config/pass_through_endpoint/{id}." : "Buat endpoint dengan POST /config/pass_through_endpoint."}
  width="max-w-2xl"
>
  <form onsubmit={submit}>
    <div class="space-y-3.5 p-4 sm:space-y-4 sm:p-5">
      <div class="grid grid-cols-2 gap-3">
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Display name<InfoTooltip text="Pass-through meneruskan request ke target URL eksternal." /></span>
          <input class="input text-px11" placeholder="e.g. Vertex AI" bind:value={form.displayName} />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">Path</span>
          <input class="input font-mono text-px11" placeholder="/vertex-ai" bind:value={form.path} />
        </label>
        <label class="col-span-2">
          <span class="field-label">Target URL</span>
          <input class="input font-mono text-px11" placeholder="https://us-central1-aiplatform.googleapis.com" bind:value={form.target} />
        </label>
      </div>

      <div>
        <span class="field-label">HTTP methods</span>
        <div class="flex flex-wrap gap-2">
          {#each methodOptions as method (method)}
            <label class="flex cursor-pointer items-center gap-1.5 rounded-md border divider px-2.5 py-1.5 text-px10 text-zinc-300">
              <input type="checkbox" class="accent-violet-500" value={method} bind:group={form.methods} />{method}
            </label>
          {/each}
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">Headers (JSON)</span>
          <textarea class="textarea font-mono text-px10" rows="4" bind:value={form.headers} spellcheck="false"></textarea>
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">Default query params (JSON)</span>
          <textarea class="textarea font-mono text-px10" rows="4" bind:value={form.defaultQueryParams} spellcheck="false"></textarea>
        </label>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <label><span class="field-label">Cost per request (USD)</span><input class="input text-px11" type="number" min="0" step="0.001" bind:value={form.costPerRequest} /></label>
        <label><span class="field-label">Timeout (seconds)</span><input class="input text-px11" type="number" min="0" placeholder="default" bind:value={form.timeout} /></label>
      </div>

      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label class="flex cursor-pointer items-center gap-2.5 rounded-md border divider p-3">
          <input type="checkbox" class="accent-violet-500" bind:checked={form.includeSubpath} />
          <span class="text-px10 text-zinc-300">Include subpath</span>
        </label>
        <label class="flex cursor-pointer items-center gap-2.5 rounded-md border divider p-3">
          <input type="checkbox" class="accent-violet-500" bind:checked={form.auth} />
          <span class="text-px10 text-zinc-300">Require authentication</span>
        </label>
      </div>

      {#if error}<p class="rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 text-red-300">{error}</p>{/if}
      <p class="text-px9 leading-relaxed text-zinc-600">Endpoint ID: <span class="font-mono">{endpoint?.id || "auto"}</span>.</p>
    </div>
    <footer class="flex flex-col-reverse gap-2 border-t divider px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
      <button type="button" class="btn" onclick={onClose} disabled={busy}>Cancel</button>
      <button class="btn btn-primary" type="submit" disabled={busy}>
        {#if busy}<span class="h-3 w-3 animate-spin rounded-full border border-black/30 border-t-black"></span>Saving…
        {:else if endpoint}<Save size={12} />Save endpoint
        {:else}<Plus size={12} />Create endpoint{/if}
      </button>
    </footer>
  </form>
</Modal>

<script lang="ts">
  import { Clipboard, Clock3, Play, RefreshCw, Terminal, Trash2, Zap } from "@lucide/svelte";
  import type { ConnectionConfig } from "../types";
  import { apiRequest, flushCache, getCacheSettings } from "../lib/litellm";
  import { copyText } from "../lib/format";
  import InfoTooltip from "./InfoTooltip.svelte";

  let {
    config,
    onReload,
    onNotify,
  }: {
    config: ConnectionConfig;
    onReload: () => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

  const presets: { label: string; method: Method; path: string; body?: string }[] = [
    { label: "Readiness", method: "GET", path: "/health/readiness" },
    { label: "Models", method: "GET", path: "/v1/models" },
    { label: "Model info", method: "GET", path: "/model/info" },
    { label: "Keys", method: "GET", path: "/key/list?page=1&size=20&return_full_object=true" },
    { label: "Teams", method: "GET", path: "/team/list" },
    { label: "Users", method: "GET", path: "/user/list?page=1&page_size=25" },
    { label: "Budgets", method: "GET", path: "/budget/list" },
    { label: "Spend logs", method: "GET", path: "/spend/logs/v2?page=1&page_size=10" },
    { label: "Cache settings", method: "GET", path: "/cache/settings" },
    { label: "Add model", method: "POST", path: "/model/new", body: '{\n  "model_name": "my-model",\n  "litellm_params": {\n    "model": "openai/gpt-4o-mini",\n    "api_key": "sk-..."\n  },\n  "model_info": {}\n}' },
    { label: "Generate key", method: "POST", path: "/key/generate", body: '{\n  "key_alias": "my-key",\n  "models": [],\n  "max_budget": 100\n}' },
  ];

  let method = $state<Method>("GET");
  let path = $state("/health/readiness");
  let body = $state("");
  let response = $state<unknown>(null);
  let responseText = $state("");
  let elapsed = $state(0);
  let busy = $state(false);
  let error = $state("");

  const applyPreset = (preset: (typeof presets)[number]) => {
    method = preset.method;
    path = preset.path;
    body = preset.body || "";
    response = null;
    responseText = "";
    error = "";
  };

  const send = async (event?: SubmitEvent) => {
    event?.preventDefault();
    if (!path.trim()) { error = "Path wajib diisi, contoh /v1/models."; return; }
    if (method !== "GET" && method !== "DELETE" && body.trim()) {
      try { JSON.parse(body); }
      catch { error = "Body bukan JSON yang valid."; return; }
    }
    busy = true;
    error = "";
    response = null;
    responseText = "";
    const started = performance.now();
    try {
      const init: RequestInit = { method };
      if (method !== "GET" && method !== "DELETE" && body.trim()) init.body = body;
      const result = await apiRequest(config, path.trim().startsWith("/") ? path.trim() : `/${path.trim()}`, init, 60000);
      response = result;
      responseText = typeof result === "string" ? result : JSON.stringify(result, null, 2);
      elapsed = performance.now() - started;
      if (method !== "GET") {
        try { await onReload(); } catch { /* response still visible */ }
      }
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Request failed";
      elapsed = performance.now() - started;
    } finally {
      busy = false;
    }
  };

  const copyResponse = async () => {
    if (!responseText) return;
    if (await copyText(responseText)) onNotify("Response copied", "success");
  };

  const runCacheFlush = async () => {
    busy = true;
    error = "";
    try {
      const result = await flushCache(config);
      response = result;
      responseText = JSON.stringify(result, null, 2);
      onNotify("Cache flushed", "success");
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal flush cache";
    } finally {
      busy = false;
    }
  };

  const loadCacheSettings = async () => {
    busy = true;
    error = "";
    try {
      const result = await getCacheSettings(config);
      response = result;
      responseText = JSON.stringify(result, null, 2);
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal mengambil cache settings";
    } finally {
      busy = false;
    }
  };
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <div class="grid items-start gap-2.5 sm:gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
    <form onsubmit={send} class="stagger-in panel overflow-hidden">
      <div class="flex items-center justify-between border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
        <div class="flex items-center gap-2"><Terminal size={13} class="text-violet-300" /><h2 class="text-px11 font-medium">Raw LiteLLM API request</h2><InfoTooltip text="Gunakan halaman ini untuk endpoint LiteLLM apa pun yang belum punya form khusus. Request dikirim langsung dari browser dengan header Authorization key yang tersimpan." /></div>
        <span class="hidden font-mono text-px8 text-zinc-600 sm:inline">{config.baseUrl}</span>
      </div>
      <div class="space-y-3.5 p-3 sm:space-y-4 sm:p-4">
        <div class="grid grid-cols-[110px_1fr] gap-2">
          <select class="select h-9 text-px11 font-semibold" bind:value={method} aria-label="HTTP method">
            <option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option><option>DELETE</option>
          </select>
          <input class="input h-9 font-mono text-px11" placeholder="/v1/models" bind:value={path} aria-label="API path" />
        </div>
        <label class="block">
          <span class="field-label">Request body (JSON) {#if method === "GET" || method === "DELETE"}<span class="text-zinc-700">— tidak dikirim untuk {method}</span>{/if}</span>
          <textarea class="textarea min-h-[180px] font-mono text-px10 leading-relaxed sm:min-h-[220px]" placeholder="JSON body…" bind:value={body} disabled={method === "GET" || method === "DELETE"} spellcheck="false"></textarea>
        </label>
        {#if error}<div class="rounded-lg border border-red-400/15 bg-red-400/[.04] p-3 text-px10 leading-relaxed text-red-300">{error}</div>{/if}
        <div class="flex flex-wrap items-center gap-2">
          <button class="btn btn-primary h-8 flex-1 text-px10" type="submit" disabled={busy}>
            {#if busy}<span class="h-3 w-3 animate-spin rounded-full border border-black/30 border-t-black"></span>Sending…
            {:else}<Play size={12} />Send request{/if}
          </button>
          <button type="button" class="btn h-8" onclick={copyResponse} disabled={!responseText}><Clipboard size={11} />Copy response</button>
        </div>
        <div class="flex flex-wrap gap-1.5">
          {#each presets as preset (preset.label)}
            <button type="button" class={`badge hover:border-white/20 hover:text-zinc-200 ${method === preset.method && path === preset.path ? "border-violet-400/40 text-violet-300" : ""}`} onclick={() => applyPreset(preset)}>{preset.label}</button>
          {/each}
        </div>
        <div class="rounded-lg border divider bg-white/[.012] p-3">
          <p class="mb-2 text-px9 font-medium text-zinc-400">Quick actions</p>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn btn-sm" onclick={loadCacheSettings} disabled={busy}><RefreshCw size={11} />Get cache settings</button>
            <button type="button" class="btn btn-sm btn-danger" onclick={runCacheFlush} disabled={busy}><Trash2 size={11} />Flush cache</button>
            <button type="button" class="btn btn-sm" onclick={() => onReload()}><Zap size={11} />Reload dashboard data</button>
          </div>
        </div>
      </div>
    </form>

    <section class="stagger-in panel overflow-hidden" style="--stagger:1">
      <div class="flex items-center justify-between border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
        <h2 class="text-px11 font-medium">Response</h2>
        <div class="flex items-center gap-3 text-px9 text-zinc-500">
          {#if responseText}<span class="flex items-center gap-1 text-emerald-300"><Clock3 size={10} />{elapsed.toFixed(0)} ms</span>{/if}
        </div>
      </div>
      <div class="min-h-[300px] p-3 sm:min-h-[520px] sm:p-4">
        {#if busy}
          <div class="space-y-3"><div class="skeleton h-3 w-2/5"></div><div class="skeleton h-3 w-full"></div><div class="skeleton h-3 w-11/12"></div><div class="skeleton h-20 w-full"></div></div>
        {:else if responseText}
          <pre class="max-h-[70vh] overflow-auto rounded-lg border divider bg-app p-3 font-mono text-px9 leading-relaxed text-zinc-300 sm:p-4">{responseText}</pre>
        {:else}
          <div class="grid h-full min-h-[260px] place-items-center text-center">
            <div>
              <Terminal size={18} class="mx-auto text-zinc-700" />
              <p class="mt-2 text-px10 text-zinc-500">Belum ada response</p>
              <p class="mt-1 text-px9 text-zinc-700">Pilih preset atau isi method + path lalu kirim request.</p>
            </div>
          </div>
        {/if}
      </div>
    </section>
  </div>
</div>

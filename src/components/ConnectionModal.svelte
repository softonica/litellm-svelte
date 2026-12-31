<script lang="ts">
  import {
    ArrowRight, Check, Eye, EyeOff, Link2, Loader2, LockKeyhole, Server, ShieldCheck,
    Trash2, Unplug, Zap,
  } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { ConnectionConfig, ModelInfo } from "../types";
  import type { ConnectionDiagnostics } from "../lib/litellm";
  import ConnectionReport from "./ConnectionReport.svelte";
  import IntegrationGuide from "./IntegrationGuide.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";
  import HealthDot from "./HealthDot.svelte";

  let {
    open,
    onClose,
    config,
    models,
    source,
    loading,
    autoRefresh,
    onAutoRefresh,
    onConnect,
    onTest,
    onDisconnect,
    onReset,
    onNotify,
  }: {
    open: boolean;
    onClose: () => void;
    config: ConnectionConfig;
    models: ModelInfo[];
    source: "demo" | "live";
    loading: boolean;
    autoRefresh: number;
    onAutoRefresh: (value: number) => void;
    onConnect: (config: ConnectionConfig) => Promise<void>;
    onTest: (config: ConnectionConfig) => Promise<ConnectionDiagnostics>;
    onDisconnect: () => void;
    onReset: () => void;
    onNotify: (message: string) => void;
  } = $props();

  type Tab = "connection" | "integration" | "preferences";
  const tabs: Tab[] = ["connection", "integration", "preferences"];

  let form = $state<ConnectionConfig>(untrack(() => ({ ...config })));
  let showKey = $state(false);
  let error = $state("");
  let testing = $state(false);
  let report = $state<ConnectionDiagnostics | null>(null);
  let tab = $state<Tab>("connection");

  $effect(() => {
    if (open) {
      form = { ...config };
      error = "";
      report = null;
    }
  });

  const updateConnection = (patch: Partial<ConnectionConfig>) => {
    form = { ...form, ...patch };
    report = null;
    error = "";
  };

  const test = async () => {
    if (!form.baseUrl.trim()) { error = "Proxy URL is required."; return; }
    testing = true;
    error = "";
    report = null;
    try {
      report = await onTest({ ...form, baseUrl: form.baseUrl.trim(), apiKey: form.apiKey.trim() });
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Connection test failed";
    } finally {
      testing = false;
    }
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!form.baseUrl.trim()) { error = "Proxy URL is required."; return; }
    error = "";
    try {
      await onConnect({ ...form, baseUrl: form.baseUrl.trim(), apiKey: form.apiKey.trim() });
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Connection failed";
    }
  };
</script>

<Modal {open} onClose={() => !loading && onClose()} title="Workspace settings" description="Connect a LiteLLM proxy or tune this dashboard. Connection loads daily activity, the latest 1,000 spend logs, model info, virtual keys, and readiness. Some endpoints require elevated permissions; partial failures are shown in the dashboard." width="max-w-xl">
  <div class="tabs-scroll gap-5 border-b divider px-4 sm:px-5">
    {#each tabs as item (item)}
      <button onclick={() => (tab = item)} class={`border-b-2 px-0 py-3 text-px10 capitalize ${tab === item ? "border-violet-400 text-zinc-100" : "border-transparent text-zinc-500"}`}>{item}</button>
    {/each}
  </div>

  {#if tab === "connection"}
    <form onsubmit={submit}>
      <div class="space-y-3.5 p-4 sm:space-y-4 sm:p-5">
        <div class="flex items-center gap-3 rounded-lg border border-emerald-400/15 bg-emerald-400/[.03] p-3">
          <span class="grid h-8 w-8 place-items-center rounded-md bg-emerald-400/10 text-emerald-300"><Link2 size={14} /></span>
          <div class="flex-1">
            <p class="text-px10 font-medium text-zinc-200">Live proxy connected</p>
            <p class="mt-0.5 text-px9 text-zinc-500">{form.baseUrl}</p>
          </div>
          <span class="badge"><HealthDot status="healthy" />live</span>
        </div>

        <label class="block">
          <span class="field-label flex items-center gap-1.5">LiteLLM proxy URL<InfoTooltip text="Without /v1. A trailing /v1 is normalized automatically." /></span>
          <div class="relative">
            <Server size={12} class="absolute left-3 top-2.5 text-zinc-600" />
            <input class="input pl-8 font-mono text-px10" placeholder="https://lane.gourl.my.id" value={form.baseUrl} oninput={(event) => updateConnection({ baseUrl: event.currentTarget.value })} />
          </div>
        </label>

        <label class="block">
          <span class="field-label flex items-center gap-1.5">Master key or virtual key <span class="text-zinc-700">optional for no-auth proxy</span><InfoTooltip text="Leave empty only when LiteLLM is intentionally configured without authentication, normally for local development." /></span>
          <div class="relative">
            <LockKeyhole size={12} class="absolute left-3 top-2.5 text-zinc-600" />
            <input class="input pl-8 pr-9 font-mono text-px10" type={showKey ? "text" : "password"} autocomplete="off" placeholder="sk-…" value={form.apiKey} oninput={(event) => updateConnection({ apiKey: event.currentTarget.value })} />
            <button type="button" class="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300" onclick={() => (showKey = !showKey)} aria-label={showKey ? "Hide API key" : "Show API key"}>
              {#if showKey}<EyeOff size={13} />{:else}<Eye size={13} />{/if}
            </button>
          </div>
        </label>

        <label class="flex cursor-pointer items-start gap-2.5 rounded-md border divider p-3">
          <input type="checkbox" class="mt-0.5 accent-violet-500" checked={form.rememberKey} onchange={(event) => updateConnection({ rememberKey: event.currentTarget.checked })} />
          <span>
            <span class="flex items-center gap-1.5 text-px10 text-zinc-300">Remember API key on this device<InfoTooltip text="Off: session storage only, cleared with the tab session. On: local storage persists after restart. URL and preferences are always stored locally." /></span>
          </span>
        </label>

        <div class="rounded-lg border border-amber-400/10 bg-amber-400/[.025] p-3">
          <p class="flex items-center gap-2 text-px9 font-medium text-amber-200"><ShieldCheck size={12} />Browser security</p>
          <p class="mt-1.5 text-px9 leading-relaxed text-zinc-500">Use a read-only <code>proxy_admin_viewer</code> key where possible. Your key is sent directly to the configured proxy, never to a third party. The proxy must allow this dashboard's origin through CORS and HTTPS is required on secure hosts.</p>
        </div>

        {#if report}<ConnectionReport {report} />{/if}
        {#if error}<div class="rounded-lg border border-red-400/15 bg-red-400/[.04] p-3 text-px10 leading-relaxed text-red-300">{error}</div>{/if}
      </div>
      <footer class="flex flex-col gap-2 border-t divider px-4 py-3 sm:flex-row sm:flex-wrap sm:justify-between sm:px-5">
        <div>
          <button type="button" class="btn btn-danger w-full sm:w-auto" onclick={onDisconnect} disabled={loading}><Unplug size={11} />Disconnect</button>
        </div>
        <div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <button type="button" class="btn" onclick={onClose} disabled={loading || testing}>Cancel</button>
          <button type="button" class="btn" onclick={test} disabled={loading || testing}>
            {#if testing}<Loader2 size={12} class="animate-spin" />{:else}<Zap size={12} />{/if}{testing ? "Testing endpoints…" : "Test connection"}
          </button>
          <button class="btn btn-primary col-span-2 sm:col-span-1" disabled={loading || testing}>
            {#if loading}<Loader2 size={12} class="animate-spin" />{:else}<Link2 size={12} />{/if}{loading ? "Loading proxy data…" : "Connect & load data"}
          </button>
        </div>
      </footer>
    </form>
  {:else if tab === "integration"}
    <IntegrationGuide config={form} {models} {onNotify} />
  {:else}
    <div class="space-y-4 p-4 sm:space-y-5 sm:p-5">
      <section>
        <h3 class="mb-3 flex items-center gap-1.5 text-px10 font-medium text-zinc-300">Automatic refresh<InfoTooltip text="Reload Live proxy data at a fixed interval. Pauses while the browser tab is hidden." /></h3>
        <div class="grid grid-cols-4 gap-2">
          {#each [[0, "Off"], [30, "30 sec"], [60, "1 min"], [300, "5 min"]] as [value, label] (value)}
            <button class={`btn ${autoRefresh === value ? "border-violet-400/40 bg-violet-400/[.08] text-violet-300" : ""}`} onclick={() => onAutoRefresh(Number(value))}>
              {#if autoRefresh === value}<Check size={10} />{/if} {label}
            </button>
          {/each}
        </div>
      </section>
      <section class="border-t divider pt-5">
        <h3 class="mb-1 flex items-center gap-1.5 text-px10 font-medium text-zinc-300">Local workspace data<InfoTooltip text="Preferences, playground history, dan optional credentials disimpan di browser ini. Reset removes dashboard preferences and history; it does not change your proxy." /></h3>
        <button class="btn btn-danger mt-3" onclick={onReset}><Trash2 size={11} />Reset local workspace</button>
      </section>
      <section class="border-t divider pt-5">
        <h3 class="mb-2 text-px10 font-medium text-zinc-300">Live endpoints used</h3>
        <div class="grid grid-cols-2 gap-2">
          {#each ["/health/readiness", "/v1/models", "/user/daily/activity", "/spend/logs/v2", "/v1/model/info", "/key/list", "/chat/completions"] as endpoint (endpoint)}
            <code class="rounded border divider bg-black/20 px-2 py-1.5 font-mono text-px8 text-zinc-500">{endpoint}</code>
          {/each}
        </div>
      </section>
    </div>
  {/if}
</Modal>

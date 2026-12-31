<script lang="ts">
  import { Boxes, Eye, EyeOff, Link2, Loader2, LockKeyhole, Server, Zap } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { ConnectionConfig } from "../types";
  import type { ConnectionDiagnostics } from "../lib/litellm";
  import ConnectionReport from "./ConnectionReport.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";

  let {
    config,
    loading,
    initialError = "",
    onConnect,
    onTest,
  }: {
    config: ConnectionConfig;
    loading: boolean;
    initialError?: string;
    onConnect: (config: ConnectionConfig) => Promise<void>;
    onTest: (config: ConnectionConfig) => Promise<ConnectionDiagnostics>;
  } = $props();

  let form = $state<ConnectionConfig>(untrack(() => ({ ...config })));
  let showKey = $state(false);
  let error = $state(untrack(() => initialError));
  let testing = $state(false);
  let report = $state<ConnectionDiagnostics | null>(null);

  $effect(() => {
    if (initialError) error = initialError;
  });

  const update = (patch: Partial<ConnectionConfig>) => {
    form = { ...form, ...patch };
    report = null;
    error = "";
  };

  const test = async () => {
    if (!form.baseUrl.trim()) { error = "Proxy URL wajib diisi."; return; }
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
    if (!form.baseUrl.trim()) { error = "Proxy URL wajib diisi."; return; }
    error = "";
    try {
      await onConnect({ ...form, baseUrl: form.baseUrl.trim(), apiKey: form.apiKey.trim() });
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Connection failed";
    }
  };
</script>

<div class="app-bg grid min-h-screen place-items-center p-3 sm:p-5">
  <div class="w-full max-w-lg">
    <div class="mb-4 flex items-center gap-2.5">
      <div class="logo-mark"><Boxes size={15} strokeWidth={2.2} /></div>
      <div>
        <p class="flex items-center gap-1.5 text-px13 font-semibold tracking-tight">LiteLLM Gateway Console<InfoTooltip text="Live management dashboard — no dummy data." label="About this dashboard" /></p>
      </div>
    </div>

    <form onsubmit={submit} class="panel overflow-hidden">
      <div class="border-b divider px-4 py-3 sm:px-5">
        <h1 class="flex items-center gap-1.5 text-px14 font-semibold text-zinc-100">Connect to your LiteLLM proxy<InfoTooltip text="Masukkan base URL proxy dan master key / virtual key admin. Semua data diambil langsung dari proxy. Key dikirim langsung dari browser ke proxy LiteLLM yang kamu tentukan, tidak ke pihak lain. Pastikan proxy mengizinkan CORS untuk origin dashboard ini." label="About connecting" size={12} /></h1>
      </div>

      <div class="space-y-3.5 p-4 sm:space-y-4 sm:p-5">
        <label class="block">
          <span class="field-label flex items-center gap-1.5">LiteLLM proxy base URL<InfoTooltip text="Tanpa /v1. Trailing /v1 akan dinormalisasi otomatis." /></span>
          <div class="relative">
            <Server size={12} class="absolute left-3 top-3 text-zinc-600" />
            <input class="input h-9 pl-8 font-mono text-px10" placeholder="https://lane.gourl.my.id" value={form.baseUrl} oninput={(event) => update({ baseUrl: event.currentTarget.value })} />
          </div>
        </label>

        <label class="block">
          <span class="field-label flex items-center gap-1.5">Master key / admin virtual key<InfoTooltip text="Gunakan key dengan role proxy_admin agar semua fitur manajemen (models, keys, teams, users, budgets) dapat diakses." /></span>
          <div class="relative">
            <LockKeyhole size={12} class="absolute left-3 top-3 text-zinc-600" />
            <input class="input h-9 pl-8 pr-9 font-mono text-px10" type={showKey ? "text" : "password"} autocomplete="off" placeholder="sk-…" value={form.apiKey} oninput={(event) => update({ apiKey: event.currentTarget.value })} />
            <button type="button" class="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300" onclick={() => (showKey = !showKey)} aria-label={showKey ? "Hide API key" : "Show API key"}>
              {#if showKey}<EyeOff size={13} />{:else}<Eye size={13} />{/if}
            </button>
          </div>
        </label>

        <label class="flex cursor-pointer items-start gap-2.5 rounded-md border divider p-3">
          <input type="checkbox" class="mt-0.5 accent-violet-500" checked={form.rememberKey} onchange={(event) => update({ rememberKey: event.currentTarget.checked })} />
          <span>
            <span class="flex items-center gap-1.5 text-px10 text-zinc-300">Remember API key on this device<InfoTooltip text="Off: session storage saja (hilang saat tab ditutup). On: localStorage bertahan setelah restart." /></span>
          </span>
        </label>

        {#if report}<ConnectionReport {report} />{/if}
        {#if error}<div class="rounded-lg border border-red-400/15 bg-red-400/[.04] p-3 text-px10 leading-relaxed text-red-300">{error}</div>{/if}

        <div class="grid grid-cols-2 gap-2">
          <button type="button" class="btn" onclick={test} disabled={loading || testing}>
            {#if testing}<Loader2 size={12} class="animate-spin" />{:else}<Zap size={12} />{/if}{testing ? "Testing…" : "Test connection"}
          </button>
          <button class="btn btn-primary" disabled={loading || testing}>
            {#if loading}<Loader2 size={12} class="animate-spin" />{:else}<Link2 size={12} />{/if}{loading ? "Connecting…" : "Connect"}
          </button>
        </div>

      </div>
    </form>
  </div>
</div>

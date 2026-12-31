<script lang="ts">
  import { Clipboard, FileJson } from "@lucide/svelte";
  import type { RequestLog } from "../types";
  import { compactNumber, copyText, downloadFile, duration, money, timeLabel } from "../lib/format";
  import Drawer from "./Drawer.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import HealthDot from "./HealthDot.svelte";

  let {
    log,
    onClose,
    onCopy,
  }: { log: RequestLog | null; onClose: () => void; onCopy: (message: string) => void } = $props();

  let tab = $state<"overview" | "metadata" | "raw">("overview");
  const tabs: [id: "overview" | "metadata" | "raw", label: string][] = [
    ["overview", "overview"], ["metadata", "metadata"], ["raw", "Raw JSON"],
  ];
  $effect(() => {
    if (log?.id) tab = "overview";
  });

  const raw = $derived(log ? JSON.stringify(log, null, 2) : "");
  const generationMs = $derived(log ? Math.max(0, log.latencyMs - log.ttftMs) : 0);
  const copy = async (text: string, label: string) => { if (await copyText(text)) onCopy(label); };
</script>

{#if log}
  <Drawer open onClose={onClose} title={log.requestId} subtitle={`${timeLabel(log.timestamp)} · ${log.sessionId}`}>
    <div class="border-b divider p-4 sm:p-5">
      <div class="flex flex-wrap items-center gap-2">
        <span class={`badge ${log.status === "error" ? "border-red-400/20 text-red-300" : "border-emerald-400/20 text-emerald-300"}`}>
          <HealthDot status={log.status === "error" ? "unhealthy" : "healthy"} />{log.httpStatus} · {log.status}
        </span>
        <span class="badge">{log.callType}</span>
        {#if log.cached}<span class="badge text-violet-300">Cache hit</span>{/if}
      </div>
      <div class="mt-3 grid grid-cols-2 gap-2 sm:mt-4 sm:grid-cols-4">
        {#each [["Spend", money(log.cost, true)], ["Latency", duration(log.latencyMs)], ["Tokens", compactNumber(log.totalTokens, 1)], ["TTFT", duration(log.ttftMs)]] as [label, value] (label)}
          <div class="inset-panel p-2.5">
            <p class="text-px8 text-zinc-600">{label}</p>
            <p class="tabular mt-1 truncate text-px12 font-medium text-zinc-200">{value}</p>
          </div>
        {/each}
      </div>
      <div class="mt-3 flex flex-wrap gap-2">
        <button class="btn btn-sm" onclick={() => copy(log.requestId, "Request ID copied")}><Clipboard size={11} />Copy ID</button>
        <button class="btn btn-sm" onclick={() => downloadFile(`${log.requestId}.json`, raw, "application/json")}><FileJson size={11} />Export JSON</button>
        <button class="btn btn-sm" onclick={() => copy(`${window.location.origin}${window.location.pathname}?request=${encodeURIComponent(log.requestId)}`, "Request link copied")}>Copy link</button>
      </div>
    </div>
    <div class="tabs-scroll gap-4 border-b divider px-4 sm:px-5">
      {#each tabs as [id, label] (id)}
        <button onclick={() => (tab = id)} class={`border-b-2 px-0 py-2.5 text-px10 capitalize ${tab === id ? "border-violet-400 text-zinc-100" : "border-transparent text-zinc-500 hover:text-zinc-300"}`}>{label}</button>
      {/each}
    </div>
    {#if tab === "overview"}
      <div class="space-y-4 p-4 sm:space-y-5 sm:p-5">
        {#if log.error}
          <div class="rounded-lg border border-red-400/15 bg-red-400/[.04] p-3">
            <p class="mb-1 text-px9 font-medium uppercase tracking-wider text-red-300">Upstream error</p>
            <p class="break-words font-mono text-px10 leading-relaxed text-red-200/80">{log.error}</p>
          </div>
        {/if}
        <section>
          <div class="mb-3 flex items-center gap-1.5">
            <h3 class="text-px10 font-medium text-zinc-300">Request attributes</h3>
            <InfoTooltip text="Prompt and completion content are not synthesized. They appear only when your LiteLLM proxy stores and returns them; normalized request metadata remains available above." label="About request content" />
          </div>
          <dl class="grid grid-cols-2 gap-x-5 gap-y-3">
            {#each [["Model group", log.model], ["Provider", log.provider], ["Project", log.project], ["Team", log.team], ["Virtual key", log.keyAlias], ["Environment", log.environment], ["End user", log.endUser], ["Session / trace", log.sessionId]] as [label, value] (label)}
              <div class="min-w-0">
                <dt class="text-px9 text-zinc-600">{label}</dt>
                <dd class="mt-1 truncate text-px10 text-zinc-300" title={value}>{value}</dd>
              </div>
            {/each}
          </dl>
        </section>
        <section>
          <h3 class="mb-3 text-px10 font-medium text-zinc-300">Token usage</h3>
          <div class="flex h-2 overflow-hidden rounded-full bg-zinc-800">
            <div class="bg-violet-500" style={`width:${log.totalTokens ? log.promptTokens / log.totalTokens * 100 : 0}%`}></div>
            <div class="bg-cyan-500" style={`width:${log.totalTokens ? log.completionTokens / log.totalTokens * 100 : 0}%`}></div>
          </div>
          <div class="mt-2 flex justify-between text-px9">
            <span class="text-violet-300">{log.promptTokens.toLocaleString()} prompt tokens</span>
            <span class="text-cyan-300">{log.completionTokens.toLocaleString()} completion tokens</span>
          </div>
        </section>
        <section>
          <h3 class="mb-3 text-px10 font-medium text-zinc-300">Response timeline</h3>
          <div class="space-y-2">
            <div class="flex items-center gap-3">
              <span class="w-20 text-px9 text-zinc-500">Time to first</span>
              <div class="h-2 flex-1 rounded-sm bg-zinc-800"><div class="h-full rounded-sm bg-violet-500" style={`width:${log.latencyMs ? Math.min(100, log.ttftMs / log.latencyMs * 100) : 0}%`}></div></div>
              <span class="w-14 text-right text-px9 text-zinc-400">{duration(log.ttftMs)}</span>
            </div>
            <div class="flex items-center gap-3">
              <span class="w-20 text-px9 text-zinc-500">Generation</span>
              <div class="h-2 flex-1 rounded-sm bg-zinc-800"><div class="h-full rounded-sm bg-cyan-600" style={`width:${log.latencyMs ? Math.min(100, generationMs / log.latencyMs * 100) : 0}%`}></div></div>
              <span class="w-14 text-right text-px9 text-zinc-400">{duration(generationMs)}</span>
            </div>
          </div>
        </section>
      </div>
    {:else if tab === "metadata"}
      <div class="p-4 sm:p-5">
        <div class="overflow-hidden rounded-lg border divider">
          {#if Object.entries(log.metadata).length}
            {#each Object.entries(log.metadata) as [key, value] (key)}
              <div class="grid grid-cols-[minmax(88px,.8fr)_1.4fr] border-b divider px-3 py-2.5 last:border-0 sm:grid-cols-[minmax(110px,.8fr)_1.4fr]">
                <span class="break-all font-mono text-px9 text-zinc-500">{key}</span>
                <span class="break-all font-mono text-px9 text-zinc-300">{String(value)}</span>
              </div>
            {/each}
          {:else}
            <p class="muted p-5 text-center text-px10">No metadata was returned for this request.</p>
          {/if}
        </div>
      </div>
    {:else if tab === "raw"}
      <div class="p-4 sm:p-5">
        <div class="relative rounded-lg border divider bg-app">
          <button class="btn btn-sm absolute right-2 top-2 z-10" onclick={() => copy(raw, "JSON copied")}><Clipboard size={10} />Copy</button>
          <pre class="max-h-[55vh] overflow-auto p-3 pr-16 font-mono text-px9 leading-relaxed text-zinc-400 sm:p-4 sm:pr-20">{raw}</pre>
        </div>
      </div>
    {/if}
  </Drawer>
{/if}

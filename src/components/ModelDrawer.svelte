<script lang="ts">
  import { Clipboard, Pencil, Play, RefreshCw } from "@lucide/svelte";
  import type { RequestLog } from "../types";
  import type { ModelStats } from "../lib/analytics";
  import { compactNumber, duration, money } from "../lib/format";
  import Drawer from "./Drawer.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import HealthDot from "./HealthDot.svelte";
  import ProviderMark from "./ProviderMark.svelte";
  import Sparkline from "./Sparkline.svelte";

  let {
    model,
    logs,
    source,
    checking,
    onClose,
    onTest,
    onCheck,
    onCopy,
    onEdit,
  }: {
    model: ModelStats | null;
    logs: RequestLog[];
    source: "demo" | "live";
    checking: string | null;
    onClose: () => void;
    onTest: (model: string) => void;
    onCheck: (model: string) => Promise<void>;
    onCopy: (model: string) => void;
    onEdit?: (model: string) => void;
  } = $props();

  const modelLogs = $derived(model ? logs.filter((log) => log.model === model.name) : []);
  const spark = $derived(
    [...modelLogs]
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
      .slice(-40)
      .map((log) => log.latencyMs),
  );
  const check = async () => { if (model) await onCheck(model.name); };
</script>

{#if model}
  <Drawer open onClose={onClose} title={model.name} subtitle={`${model.provider} · ${model.mode}`}>
    <div class="border-b divider p-4 sm:p-5">
      <div class="flex items-start gap-3">
        <ProviderMark provider={model.provider} />
        <div class="min-w-0 flex-1">
          <p class="break-all font-mono text-px10 text-zinc-400">{model.upstream}</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <span class="badge"><HealthDot status={model.status} />{model.status === "unknown" ? "Health not checked" : model.status}</span>
            <span class="badge">{model.deployments} deployment{model.deployments === 1 ? "" : "s"}</span>
            <span class="badge">{model.contextWindow ? `${compactNumber(model.contextWindow, 1)} context` : "Context not reported"}</span>
          </div>
        </div>
      </div>
      <div class="mt-4 flex flex-wrap gap-2">
        <button class="btn btn-sm" onclick={() => onCopy(model.name)}><Clipboard size={11} />Copy name</button>
        {#if onEdit}<button class="btn btn-sm" onclick={() => onEdit(model.name)}><Pencil size={11} />Edit deployment</button>{/if}
        <button class="btn btn-primary btn-sm" onclick={() => onTest(model.name)}><Play size={11} />Test in playground</button>
        <button class="btn btn-sm" disabled={checking === model.name} onclick={check}>
          <RefreshCw size={11} class={checking === model.name ? "animate-spin" : ""} />{checking === model.name ? "Probing…" : "Run health check"}
        </button>
        <InfoTooltip text="Health checks send a small real request to each accessible deployment and may incur provider cost." label="About health checks" class="self-center" />
      </div>
    </div>
    <div class="grid grid-cols-2 gap-px border-b divider bg-white/[.05] sm:grid-cols-4">
      {#each [["Requests", model.requests.toLocaleString()], ["Success", `${model.requests ? (100 - model.errorRate).toFixed(1) : "—"}%`], ["Spend", money(model.spend, true)], ["Avg. cost", money(model.averageCost, true)]] as [label, value] (label)}
        <div class="bg-modal p-3">
          <p class="text-px8 text-zinc-600">{label}</p>
          <p class="tabular mt-1 truncate text-px11 text-zinc-200">{value}</p>
        </div>
      {/each}
    </div>
    <div class="space-y-4 p-4 sm:space-y-5 sm:p-5">
      <section>
        <div class="mb-2 flex justify-between">
          <h3 class="text-px10 font-medium text-zinc-300">Recent request latency</h3>
          <span class="text-px9 text-zinc-500">P50 {duration(model.p50)}</span>
        </div>
        <div class="inset-panel h-20 p-3">
          {#if spark.length > 1}
            <Sparkline values={spark} fill />
          {:else}
            <p class="subtle grid h-full place-items-center text-px9">Not enough request data</p>
          {/if}
        </div>
      </section>
      <section>
        <div class="mb-3 flex items-center gap-1.5">
          <h3 class="text-px10 font-medium text-zinc-300">Deployment configuration</h3>
          <InfoTooltip text="Credentials and provider API keys are intentionally never exposed in this dashboard." label="About deployment configuration" />
        </div>
        <dl class="overflow-hidden rounded-lg border divider">
          {#each [["Upstream model", model.upstream], ["Provider", model.provider], ["Mode", model.mode], ["Region / API base", model.region || "default"], ["Context window", model.contextWindow ? `${model.contextWindow.toLocaleString()} tokens` : "Not reported"], ["RPM limit", model.rpmLimit ? model.rpmLimit.toLocaleString() : "Unlimited / not set"], ["TPM limit", model.tpmLimit ? model.tpmLimit.toLocaleString() : "Unlimited / not set"]] as [label, value] (label)}
            <div class="grid grid-cols-[100px_1fr] border-b divider px-3 py-2.5 last:border-0 sm:grid-cols-[125px_1fr]">
              <dt class="text-px9 text-zinc-600">{label}</dt>
              <dd class="break-all text-right font-mono text-px9 text-zinc-300">{value}</dd>
            </div>
          {/each}
        </dl>
      </section>
      <section>
        <h3 class="mb-3 text-px10 font-medium text-zinc-300">Pricing</h3>
        <div class="grid grid-cols-2 gap-2">
          <div class="inset-panel p-3">
            <p class="text-px9 text-zinc-600">Input / 1M tokens</p>
            <p class="mt-1 text-px13 text-zinc-200">{model.inputPrice ? money(model.inputPrice) : "Not reported"}</p>
          </div>
          <div class="inset-panel p-3">
            <p class="text-px9 text-zinc-600">Output / 1M tokens</p>
            <p class="mt-1 text-px13 text-zinc-200">{model.outputPrice ? money(model.outputPrice) : model.mode === "chat" ? "Not reported" : "$0"}</p>
          </div>
        </div>
      </section>
    </div>
  </Drawer>
{/if}

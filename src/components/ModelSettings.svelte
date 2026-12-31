<script lang="ts">
  import { ShieldCheck } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData } from "../types";
  import CacheSettingsPanel from "./CacheSettingsPanel.svelte";
  import DeploymentWarningsPanel from "./DeploymentWarningsPanel.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import RouterSettingsPanel from "./RouterSettingsPanel.svelte";

  let {
    data,
    config,
    onReload,
    onNotify,
  }: {
    data: DashboardData;
    config: ConnectionConfig;
    onReload: () => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  const deprecations = $derived((data.modelDeprecations || {}) as Record<string, unknown>);
  const deprecated = $derived(Array.isArray(deprecations.deprecated) ? deprecations.deprecated : []);
  const imminent = $derived(Array.isArray(deprecations.imminent) ? deprecations.imminent : []);
  const upcoming = $derived(Array.isArray(deprecations.upcoming) ? deprecations.upcoming : []);
  const modelNames = $derived(data.models.map((model) => model.name));
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <div class="grid items-start gap-2.5 sm:gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
    <div class="min-w-0 space-y-2.5 sm:space-y-3">
      <RouterSettingsPanel fields={data.routerSettings} {config} {onReload} {onNotify} />
      <DeploymentWarningsPanel warnings={data.deploymentWarnings} {config} {onReload} {onNotify} />
    </div>

    <div class="min-w-0 space-y-2.5 sm:space-y-3">
      <section class="stagger-in panel overflow-hidden">
        <div class="flex items-center gap-1.5 border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
          <h3 class="text-px11 font-medium">Model deprecations</h3>
          <InfoTooltip text="Dari /model/deprecations?warn_within_days=30" />
        </div>
        {#if !deprecated.length && !imminent.length && !upcoming.length}
          <div class="flex flex-wrap items-center gap-2 px-3 py-2.5 text-px10 text-zinc-500 sm:px-4">
            <ShieldCheck size={12} class="flex-none text-emerald-300" />
            <span>No model deprecations found.</span>
            {#if deprecations.checked_at}<span class="ml-auto text-px8 text-zinc-600">Checked at {String(deprecations.checked_at)}</span>{/if}
          </div>
        {:else}
          <div class="space-y-3 p-3 sm:p-4">
            {#each [["Deprecated", deprecated], ["Imminent", imminent], ["Upcoming", upcoming]] as [label, items] (label)}
              <div>
                <p class="mb-1.5 text-px10 font-medium text-zinc-300">{label} <span class="text-zinc-600">({items.length})</span></p>
                {#if items.length}
                  <pre class="max-h-40 overflow-auto rounded-lg border divider bg-app p-3 font-mono text-px9 leading-relaxed text-zinc-400">{JSON.stringify(items, null, 2)}</pre>
                {:else}
                  <p class="text-px9 text-zinc-600">None</p>
                {/if}
              </div>
            {/each}
            {#if deprecations.checked_at}<p class="text-px8 text-zinc-600">Checked at {String(deprecations.checked_at)}</p>{/if}
          </div>
        {/if}
      </section>

      <CacheSettingsPanel {config} {modelNames} {onReload} {onNotify} />
    </div>
  </div>
</div>

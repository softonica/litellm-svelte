<script lang="ts">
  import { AlertTriangle, Database, Gauge, RefreshCw, Trash2 } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData } from "../types";
  import { flushCache, getCacheSettings } from "../lib/litellm";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";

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

  let busy = $state(false);
  let cacheOutput = $state("");

  const deprecations = $derived((data.modelDeprecations || {}) as Record<string, unknown>);
  const deprecated = $derived(Array.isArray(deprecations.deprecated) ? deprecations.deprecated : []);
  const imminent = $derived(Array.isArray(deprecations.imminent) ? deprecations.imminent : []);
  const upcoming = $derived(Array.isArray(deprecations.upcoming) ? deprecations.upcoming : []);

  const formatValue = (value: unknown) => {
    if (value === null || value === undefined) return "—";
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
  };

  const loadCache = async () => {
    busy = true;
    try {
      const result = await getCacheSettings(config);
      cacheOutput = JSON.stringify(result, null, 2);
    } catch (reason) {
      onNotify(reason instanceof Error ? reason.message : "Failed to load cache settings", "error");
    } finally {
      busy = false;
    }
  };

  const doFlushCache = async () => {
    busy = true;
    try {
      const result = await flushCache(config);
      cacheOutput = JSON.stringify(result, null, 2);
      onNotify("Cache flushed", "success");
    } catch (reason) {
      onNotify(reason instanceof Error ? reason.message : "Failed to flush cache", "error");
    } finally {
      busy = false;
    }
  };
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <div class="grid items-start gap-2.5 sm:gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
    <div class="min-w-0 space-y-2.5 sm:space-y-3">
      <section class="stagger-in panel overflow-hidden">
        <div class="flex items-center justify-between border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
          <div class="flex items-center gap-1.5">
            <h3 class="text-px11 font-medium">Router settings</h3>
            <InfoTooltip text="Read-only dari /router/settings" />
          </div>
          <button class="btn btn-sm" onclick={() => onReload()}><RefreshCw size={11} />Refresh</button>
        </div>
        {#if data.routerSettings.length}
          <div class="divide-y divide-white/[.045]">
            {#each data.routerSettings as field (field.fieldName)}
              <div class="px-3 py-3 sm:px-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="flex items-center gap-1.5 text-px10 font-medium text-zinc-200">{field.uiFieldName}<InfoTooltip text={field.fieldDescription || "No description."} /></p>
                  <code class="break-all font-mono text-px8 text-zinc-600">{field.fieldName}</code>
                </div>
                <div class="mt-2 flex flex-wrap items-center gap-2 text-px9">
                  <span class="badge text-violet-300">value: {formatValue(field.fieldValue)}</span>
                  <span class="badge">default: {formatValue(field.fieldDefault)}</span>
                  {#if field.options?.length}<span class="break-words text-px8 text-zinc-600">options: {field.options.join(", ")}</span>{/if}
                </div>
              </div>
            {/each}
          </div>
        {:else}
          <EmptyState icon={Gauge} title="No router settings" description="Endpoint /router/settings tidak mengembalikan field atau belum tersedia untuk role ini." />
        {/if}
      </section>

      <section class="stagger-in panel overflow-hidden">
        <div class="flex items-center gap-1.5 border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
          <h3 class="text-px11 font-medium">Deployment warnings</h3>
          <InfoTooltip text="Dari /health/deployment_warnings" />
        </div>
        {#if data.deploymentWarnings.length}
          <div class="space-y-2 p-3 sm:p-4">
            {#each data.deploymentWarnings as warning (warning.id)}
              <div class="flex flex-wrap items-center gap-2 rounded-md border border-amber-400/10 bg-amber-400/[.025] px-3 py-2.5">
                <AlertTriangle size={12} class="text-amber-300" />
                <span class="badge text-amber-300">{warning.severity}</span>
                <span class="font-mono text-px9 text-zinc-300">{warning.id}</span>
                {#if warning.ignored}<span class="text-px9 text-zinc-500">ignored until {warning.ignoredUntil || "—"}</span>{/if}
              </div>
            {/each}
          </div>
        {:else}
          <EmptyState icon={AlertTriangle} title="No deployment warnings" description="Tidak ada warning deployment dari LiteLLM." />
        {/if}
      </section>
    </div>

    <div class="min-w-0 space-y-2.5 sm:space-y-3">
      <section class="stagger-in panel overflow-hidden">
        <div class="flex items-center gap-1.5 border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
          <h3 class="text-px11 font-medium">Model deprecations</h3>
          <InfoTooltip text="Dari /model/deprecations?warn_within_days=30" />
        </div>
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
      </section>

      <section class="stagger-in panel overflow-hidden">
        <div class="flex items-center gap-1.5 border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
          <h3 class="text-px11 font-medium">Response cache</h3>
          <InfoTooltip text="Quick actions: /cache/settings dan /cache/flushall. Klik Get cache settings untuk melihat konfigurasi cache, atau Flush cache untuk menghapus semua entry." />
        </div>
        <div class="space-y-3 p-3 sm:p-4">
          <div class="flex flex-wrap gap-2">
            <button class="btn btn-sm" onclick={loadCache} disabled={busy}><Database size={11} />Get cache settings</button>
            <button class="btn btn-sm btn-danger" onclick={doFlushCache} disabled={busy}><Trash2 size={11} />Flush cache</button>
          </div>
          {#if cacheOutput}
            <pre class="max-h-64 overflow-auto rounded-lg border divider bg-app p-3 font-mono text-px9 leading-relaxed text-zinc-400">{cacheOutput}</pre>
          {/if}
        </div>
      </section>
    </div>
  </div>
</div>

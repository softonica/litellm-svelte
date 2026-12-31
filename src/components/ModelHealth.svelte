<script lang="ts">
  import { Activity, AlertTriangle, CheckCircle2, Play, RefreshCw } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData } from "../types";
  import { checkModelHealth } from "../lib/litellm";
  import { duration, relativeTime } from "../lib/format";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import HealthDot from "./HealthDot.svelte";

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

  let busyModel = $state<string | null>(null);
  let checkModel = $state("");

  const checks = $derived([...data.healthChecks].sort((a, b) => b.checkedAt.localeCompare(a.checkedAt)));
  const healthyCount = $derived(checks.filter((check) => check.status === "healthy").length);
  const unhealthyCount = $derived(checks.filter((check) => check.status === "unhealthy" || check.status === "unhealthy").length);
  const deploymentNames = $derived([...new Set(data.deployments.map((deployment) => deployment.modelName))].sort());

  const runCheck = async (modelName: string) => {
    if (!modelName) { onNotify("Pilih model terlebih dahulu", "error"); return; }
    busyModel = modelName;
    try {
      const status = await checkModelHealth(config, modelName);
      onNotify(`Health check ${modelName}: ${status}`, status === "unhealthy" ? "error" : "success");
      await onReload();
    } catch (reason) {
      onNotify(reason instanceof Error ? reason.message : "Health check failed", "error");
    } finally {
      busyModel = null;
    }
  };
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 grid grid-cols-2 gap-2.5 sm:mb-3 sm:gap-3 lg:grid-cols-4">
    {#each [{ label: "Models checked", value: checks.length.toLocaleString(), hint: "Latest health checks" }, { label: "Healthy", value: healthyCount.toLocaleString(), hint: "Status healthy" }, { label: "Unhealthy", value: unhealthyCount.toLocaleString(), hint: "Needs attention" }, { label: "Deployment warnings", value: data.deploymentWarnings.length.toLocaleString(), hint: "From /health/deployment_warnings" }] as item, index (item.label)}
      <div class="panel p-3 sm:p-4" style={`--stagger:${index}`}>
        <p class="flex min-w-0 items-center gap-1.5 text-px9 text-zinc-500">
          <span class="truncate">{item.label}</span>
          <InfoTooltip text={item.hint} />
        </p>
        <p class="tabular mt-2 text-px15 font-medium tracking-tight text-zinc-100 sm:text-px17">{item.value}</p>
      </div>
    {/each}
  </section>

  {#if data.deploymentWarnings.length}
    <section class="stagger-in panel mb-2.5 border-amber-400/15 p-3 sm:mb-3 sm:p-4" style="--stagger:1">
      <div class="mb-2 flex items-center gap-2 text-px10 font-medium text-amber-200"><AlertTriangle size={12} />Deployment warnings</div>
      <div class="space-y-1.5">
        {#each data.deploymentWarnings as warning (warning.id)}
          <div class="flex flex-wrap items-center gap-2 rounded-md border border-amber-400/10 bg-amber-400/[.025] px-3 py-2 text-px9">
            <span class="badge text-amber-300">{warning.severity}</span>
            <span class="font-mono text-zinc-300">{warning.id}</span>
            {#if warning.ignored}<span class="text-zinc-500">ignored until {warning.ignoredUntil || "—"}</span>{/if}
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <section class="stagger-in panel mb-2.5 overflow-hidden sm:mb-3" style="--stagger:2">
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:flex-row sm:items-center sm:p-3">
      <div class="flex-1">
        <div class="flex items-center gap-1.5">
          <h3 class="text-px11 font-medium">Latest health checks</h3>
          <InfoTooltip text="Data dari /health/latest — jalankan pengecekan ulang per model lewat /health?model=..." />
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <select class="select h-8 w-full text-px10 sm:w-[220px]" bind:value={checkModel}>
          <option value="">Select model…</option>
          {#each deploymentNames as name (name)}<option value={name}>{name}</option>{/each}
        </select>
        <button class="btn btn-sm" onclick={() => runCheck(checkModel)} disabled={Boolean(busyModel)}><Play size={11} />{busyModel === checkModel && checkModel ? "Checking…" : "Run check"}</button>
        <button class="btn btn-sm" onclick={() => onReload()}><RefreshCw size={11} />Refresh</button>
      </div>
    </div>
    {#if checks.length}
      <div class="table-wrap">
        <table class="data-table min-w-[900px]">
          <thead>
            <tr><th>Model</th><th>Status</th><th>Healthy / unhealthy</th><th>Response time</th><th>Checked at</th><th>Error</th><th class="text-right">Action</th></tr>
          </thead>
          <tbody>
            {#each checks as check (check.modelName)}
              <tr>
                <td><p class="text-px105 font-medium text-zinc-200">{check.modelName}</p>{#if check.modelId}<p class="max-w-[200px] truncate font-mono text-px8 text-zinc-600">{check.modelId}</p>{/if}</td>
                <td><span class={`badge ${check.status === "healthy" ? "text-emerald-300" : check.status === "unhealthy" ? "text-red-300" : "text-amber-300"}`}><HealthDot status={check.status} />{check.status}</span></td>
                <td class="text-px10 text-zinc-300">{check.healthyCount} / {check.unhealthyCount}</td>
                <td class="text-px10 text-zinc-400">{check.responseTimeMs !== null ? duration(check.responseTimeMs) : "—"}</td>
                <td class="text-px10 text-zinc-400">{check.checkedAt ? relativeTime(check.checkedAt) : "—"}</td>
                <td><p class="max-w-[220px] truncate text-px9 text-red-300" title={check.errorMessage || ""}>{check.errorMessage || "—"}</p></td>
                <td class="text-right"><button class="btn btn-sm" onclick={() => runCheck(check.modelName)} disabled={Boolean(busyModel)}>{busyModel === check.modelName ? "Checking…" : "Check now"}</button></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={Activity} title="No health checks yet" description="Belum ada hasil /health/latest. Pilih model dan jalankan pengecekan pertama.">
        <button class="btn btn-primary btn-sm" onclick={() => runCheck(checkModel || deploymentNames[0] || "")} disabled={Boolean(busyModel) || !deploymentNames.length}><CheckCircle2 size={11} />Run health check</button>
      </EmptyState>
    {/if}
    <div class="border-t divider px-4 py-2.5 text-px9 text-zinc-600">{checks.length} latest health checks loaded from /health/latest</div>
  </section>
</div>

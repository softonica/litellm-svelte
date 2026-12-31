<script lang="ts">
  import { AlertTriangle, BellOff, RotateCcw } from "@lucide/svelte";
  import type { ConnectionConfig, DeploymentWarning } from "../types";
  import { updateDeploymentWarning } from "../lib/litellm";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";

  let {
    warnings,
    config,
    onReload,
    onNotify,
  }: {
    warnings: DeploymentWarning[];
    config: ConnectionConfig;
    onReload: () => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  let busyId = $state<string | null>(null);
  let error = $state("");

  const severityClass = (severity: string) => {
    const value = severity.toLowerCase();
    if (value === "critical") return "border-red-400/20 text-red-300";
    if (value === "warning") return "border-amber-400/20 text-amber-300";
    return "";
  };

  const ignoreSource = (warning: DeploymentWarning) => {
    const raw = warning.raw && typeof warning.raw === "object" ? warning.raw as Record<string, unknown> : {};
    const ignore = raw.ignore && typeof raw.ignore === "object" ? raw.ignore as Record<string, unknown> : {};
    return {
      source: typeof ignore.source === "string" ? ignore.source : "",
      envVar: typeof ignore.env_var === "string" ? ignore.env_var : "",
    };
  };

  const envIgnored = (warning: DeploymentWarning) => ignoreSource(warning).source === "env_var";
  const ignoredLabel = (warning: DeploymentWarning) => {
    const meta = ignoreSource(warning);
    if (meta.source === "env_var") return `ignored by env var${meta.envVar ? ` ${meta.envVar}` : ""}`;
    return `ignored${warning.ignoredUntil ? ` until ${warning.ignoredUntil}` : ""}`;
  };

  const act = async (warning: DeploymentWarning, update: { ignored: boolean; snooze_seconds?: number }) => {
    if (busyId) return;
    busyId = warning.id;
    error = "";
    try {
      await updateDeploymentWarning(config, warning.id, update);
      const message = !update.ignored
        ? "Deployment warning restored"
        : update.snooze_seconds
          ? "Deployment warning snoozed"
          : "Deployment warning ignored";
      onNotify(message, "success");
      await onReload();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Failed to update deployment warning";
      onNotify(error, "error");
    } finally {
      busyId = null;
    }
  };
</script>

<section class="stagger-in panel overflow-hidden">
  <div class="flex items-center gap-1.5 border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
    <h3 class="text-px11 font-medium">Deployment warnings</h3>
    <InfoTooltip text="Dari GET /health/deployment_warnings; aksi via PATCH /health/deployment_warnings/:id." />
  </div>

  {#if error}<div class="border-b border-red-400/10 bg-red-400/[.04] px-3 py-2 text-px10 text-red-300 sm:px-4">{error}</div>{/if}

  {#if warnings.length}
    <div class="space-y-2 p-3 sm:p-4">
      {#each warnings as warning (warning.id)}
        <div class="rounded-md border border-amber-400/10 bg-amber-400/[.025] px-3 py-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <AlertTriangle size={12} class="text-amber-300" />
            <span class={`badge ${severityClass(warning.severity)}`}>{warning.severity}</span>
            <span class="font-mono text-px9 text-zinc-300">{warning.id}</span>
            {#if warning.ignored}<span class="text-px9 text-zinc-500">{ignoredLabel(warning)}</span>{/if}
            <div class="ml-auto flex flex-wrap items-center gap-1.5">
              {#if envIgnored(warning)}
                <span class="text-px9 text-zinc-600">controlled by env</span>
              {:else if warning.ignored}
                <button class="btn btn-sm" onclick={() => act(warning, { ignored: false })} disabled={Boolean(busyId)} aria-label={`Restore ${warning.id}`}>
                  <RotateCcw size={10} />{busyId === warning.id ? "Working…" : "Restore"}
                </button>
              {:else}
                <button class="btn btn-sm" onclick={() => act(warning, { ignored: true })} disabled={Boolean(busyId)} aria-label={`Ignore ${warning.id}`}>
                  <BellOff size={10} />{busyId === warning.id ? "Working…" : "Ignore"}
                </button>
                <button class="btn btn-sm" onclick={() => act(warning, { ignored: true, snooze_seconds: 604800 })} disabled={Boolean(busyId)} aria-label={`Snooze ${warning.id} for 7 days`}>7d</button>
                <button class="btn btn-sm" onclick={() => act(warning, { ignored: true, snooze_seconds: 2592000 })} disabled={Boolean(busyId)} aria-label={`Snooze ${warning.id} for 30 days`}>30d</button>
              {/if}
            </div>
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <EmptyState icon={AlertTriangle} title="No deployment warnings" description="Tidak ada warning deployment dari LiteLLM." />
  {/if}
</section>

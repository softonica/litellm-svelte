<script lang="ts">
  import { dateLabel, money } from "../../lib/format";

  let {
    label,
    spend,
    limit = null,
    duration = null,
    resetAt = null,
    compact = false,
  }: {
    label: string;
    spend: number;
    limit: number | null;
    duration?: string | null;
    resetAt?: string | null;
    compact?: boolean;
  } = $props();

  const hasLimit = $derived(limit !== null && Number.isFinite(limit) && limit > 0);
  const percent = $derived(hasLimit ? (spend / (limit as number)) * 100 : 0);
  const width = $derived(Math.min(100, Math.max(0, percent)));
  const fill = $derived(width >= 90 ? "bg-red-400" : width >= 80 ? "bg-amber-400" : "");
  const limitLabel = $derived(hasLimit ? money(limit as number) : "No limit");
  const percentLabel = $derived(hasLimit ? `${Math.round(percent)}%` : "");
  const resetLabel = $derived(
    resetAt ? `Resets ${dateLabel(resetAt, true)}.` : duration ? `Resets every ${duration}.` : "Does not reset.",
  );
</script>

{#if compact}
  <div class="flex min-w-0 items-center gap-2 text-px9">
    {#if label}<span class="min-w-0 truncate text-zinc-500">{label}</span>{/if}
    <span class="tabular font-medium text-zinc-300">{money(spend, true)}</span>
    <span class="text-zinc-600">of</span>
    <span class="tabular text-zinc-500">{limitLabel}</span>
    {#if hasLimit}
      <div
        class="progress-track w-14 flex-none"
        role="progressbar"
        aria-label={`${label || "Budget"} used`}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round(width)}
      >
        <div class={`progress-fill ${fill}`} style={`width:${width}%`}></div>
      </div>
    {/if}
  </div>
{:else}
  <div class="min-w-0">
    <div class="flex items-baseline justify-between gap-2">
      {#if label}<span class="min-w-0 truncate text-px9 text-zinc-500">{label}</span>{/if}
      {#if percentLabel}<span class="tabular text-px9 text-zinc-500">{percentLabel}</span>{/if}
    </div>
    <p class="mt-0.5 flex flex-wrap items-baseline gap-x-1 text-px10">
      <span class="tabular font-medium text-zinc-200">{money(spend, true)}</span>
      <span class="text-zinc-600">of</span>
      <span class="tabular text-zinc-400">{limitLabel}</span>
    </p>
    {#if hasLimit}
      <div
        class="progress-track mt-1.5"
        role="progressbar"
        aria-label={`${label || "Budget"} used`}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round(width)}
      >
        <div class={`progress-fill ${fill}`} style={`width:${width}%`}></div>
      </div>
    {/if}
    <p class="mt-1 text-px9 text-zinc-600">{resetLabel}</p>
  </div>
{/if}

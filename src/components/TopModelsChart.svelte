<script lang="ts">
  import { compactNumber } from "../lib/format";
  import type { TopModelRow } from "../lib/overview";

  let { rows, onSelectModel }: {
    rows: TopModelRow[];
    onSelectModel?: (name: string) => void;
  } = $props();

  const sortedRows = $derived(
    [...rows].sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name)),
  );
  const maxRequests = $derived(Math.max(1, ...sortedRows.map((row) => row.requests)));
  const shareWidth = (row: TopModelRow) => (row.requests > 0 ? (row.requests / maxRequests) * 100 : 0);
  const successWidth = (row: TopModelRow) => (row.requests > 0 ? (row.successful / row.requests) * 100 : 0);
  const failedWidth = (row: TopModelRow) => (row.requests > 0 ? (row.failed / row.requests) * 100 : 0);
  const rowLabel = (row: TopModelRow) =>
    `${row.name}: ${row.requests.toLocaleString()} requests, ${row.share.toFixed(1)}% share`;
</script>

{#snippet rowContent(row: TopModelRow)}
  <div class="flex min-w-0 items-center justify-between gap-2">
    <span class="truncate text-px10 text-zinc-300">{row.name}</span>
    <span class="flex flex-none items-center gap-2 text-px9 text-zinc-500">
      <span class="tabular text-zinc-300">{compactNumber(row.requests)}</span>
      <span class="tabular w-10 text-right">{row.share.toFixed(1)}%</span>
    </span>
  </div>
  <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800/70">
    <div class="flex h-full overflow-hidden rounded-full" style={`width:${shareWidth(row)}%`}>
      <span style={`width:${successWidth(row)}%; background:var(--chart-success-rate)`}></span>
      <span style={`width:${failedWidth(row)}%; background:var(--chart-failed)`}></span>
    </div>
  </div>
{/snippet}

{#if sortedRows.length > 0}
  <section class="stagger-in panel mb-2.5 overflow-hidden sm:mb-3" aria-label="Top models by requests">
    <div class="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 sm:px-4">
      <h3 class="text-px10 font-medium text-zinc-300">Top models by requests</h3>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:var(--chart-success-rate)"></span>Success</span>
        <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:var(--chart-failed)"></span>Failed</span>
      </div>
    </div>
    <div class="px-2 pb-2 sm:px-3 sm:pb-3">
      {#each sortedRows as row (row.name)}
        {#if row.isOther || !onSelectModel}
          <div class="block w-full rounded-md px-2 py-2" aria-label={rowLabel(row)}>
            {@render rowContent(row)}
          </div>
        {:else}
          <button
            type="button"
            class="block w-full rounded-md px-2 py-2 text-left transition-colors hover:bg-white/[.04] focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/30"
            aria-label={rowLabel(row)}
            onclick={() => onSelectModel?.(row.name)}
          >
            {@render rowContent(row)}
          </button>
        {/if}
      {/each}
    </div>
  </section>
{/if}

<script lang="ts">
  import { ChevronDown, SlidersHorizontal } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  let {
    activeCount = 0,
    onReset,
    context = "",
    children,
  }: {
    activeCount?: number;
    onReset?: () => void;
    context?: string;
    children: Snippet;
  } = $props();
</script>

<details class="group filter-panel">
  <summary class="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-px10 font-semibold text-zinc-200 transition-colors hover:bg-white/[.02] sm:px-4">
    <SlidersHorizontal size={13} class="flex-none text-violet-400" />
    <span>Filter</span>{#if context}<span class="sr-only">{" "}{context}</span>{/if}
    {#if activeCount > 0}
      <span class="badge border-transparent bg-violet-400 text-zinc-950">{activeCount} aktif</span>
    {/if}
    <ChevronDown size={14} class="ml-auto flex-none text-zinc-500 transition-transform group-open:rotate-180" />
  </summary>
  <div class="space-y-3 border-t divider p-3 sm:p-4">
    <div class="filter-grid">{@render children()}</div>
    {#if activeCount > 0 && onReset}
      <button type="button" class="text-px9 text-zinc-500 transition-colors hover:text-red-300" aria-label={`Reset semua filter${context ? ` ${context}` : ""}`} onclick={onReset}>Reset semua filter</button>
    {/if}
  </div>
</details>

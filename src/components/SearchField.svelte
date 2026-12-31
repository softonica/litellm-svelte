<script lang="ts">
  import { Search, X } from "@lucide/svelte";

  let {
    value = $bindable(""),
    placeholder = "Search…",
    ariaLabel = "",
    class: className = "",
  }: {
    value?: string;
    placeholder?: string;
    ariaLabel?: string;
    class?: string;
  } = $props();
</script>

<div class={`relative ${className}`}>
  <Search size={12} class="pointer-events-none absolute left-3 top-2.5 text-zinc-600" />
  <input class="input h-8 pl-8 pr-8 text-px10" {placeholder} aria-label={ariaLabel || placeholder} bind:value />
  {#if value}
    <button type="button" class="absolute right-2.5 top-2.5 text-zinc-500 hover:text-zinc-300" onclick={() => (value = "")} aria-label="Clear search">
      <X size={12} />
    </button>
  {/if}
</div>

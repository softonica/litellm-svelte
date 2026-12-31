<script lang="ts">
  import type { PageKey } from "../types";
  import { navItems } from "../lib/pages";

  let { page, onNavigate }: { page: PageKey; onNavigate: (page: PageKey) => void } = $props();
</script>

<nav aria-label="Section tabs" class="tabs-scroll sticky top-0 z-30 gap-1 border-b divider bg-app/95 px-2 py-1.5 backdrop-blur-xl md:hidden">
  {#each navItems as item (item.id)}
    {const Icon = $derived(item.icon)}
    <button
      onclick={() => onNavigate(item.id)}
      class={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-px105 transition-colors ${page === item.id ? "bg-active text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`}
    >
      <Icon size={12} strokeWidth={1.8} />{item.label}
    </button>
  {/each}
</nav>

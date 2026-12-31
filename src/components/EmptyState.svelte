<script lang="ts">
  import type { Component, Snippet } from "svelte";
  let {
    icon,
    title,
    description,
    children,
  }: { icon: Component<any>; title: string; description: string; children?: Snippet } = $props();
  const Icon = $derived(icon);
</script>

<div class="flex min-h-56 flex-col items-center justify-center px-6 text-center">
  <div class="mb-3 grid h-9 w-9 place-items-center rounded-lg border divider bg-white/[.02] text-zinc-500">
    <Icon size={17} />
  </div>
  <h3 class="text-px12 font-medium text-zinc-200">{title}</h3>
  <p class="muted mt-1 max-w-sm text-px11 leading-relaxed">{description}</p>
  {#if children}
    <div class="mt-4">{@render children()}</div>
  {/if}
</div>

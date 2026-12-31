<script lang="ts">
  import {
    Activity, ChevronDown, Command, Search, Settings, X,
  } from "@lucide/svelte";
  import type { PageKey } from "../types";
  import { compactNumber } from "../lib/format";
  import { navItems } from "../lib/pages";

  let {
    page,
    onNavigate,
    source,
    logCount,
    open,
    onClose,
    onOpenSettings,
  }: {
    page: PageKey;
    onNavigate: (page: PageKey) => void;
    source: "demo" | "live";
    logCount: number;
    open: boolean;
    onClose: () => void;
    onOpenSettings: () => void;
  } = $props();
</script>

{#snippet content()}
  <div class="flex h-full min-h-0 flex-col overflow-hidden bg-sidebar">
    <div class="flex h-[52px] flex-none items-center gap-2 border-b divider px-4 sm:h-[58px]">
      <div class="logo-mark" aria-hidden="true"></div>
      <button class="flex min-w-0 flex-1 items-center gap-1.5 text-left" onclick={() => onNavigate("overview")}>
        <span class="truncate text-px12 font-semibold tracking-tight">LiteLLM</span><ChevronDown size={11} class="subtle" />
      </button>
      <span class="rounded border border-emerald-400/20 bg-emerald-400/[.06] px-1.5 py-0.5 text-px8 font-medium uppercase tracking-wider text-emerald-300">live</span>
      <button class="subtle ml-1 md:hidden" onclick={onClose} aria-label="Close navigation"><X size={16} /></button>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto px-3 py-4">
      <button
        onclick={() => document.dispatchEvent(new CustomEvent("open-command"))}
        class="mb-4 flex h-8 w-full items-center gap-2 rounded-md border divider bg-white/[.02] px-2.5 text-zinc-500 transition-colors hover:border-white/10 hover:text-zinc-300"
      >
        <Search size={13} /><span class="flex-1 text-left text-px11">Search anything</span><span class="flex items-center gap-0.5 text-px9 text-zinc-600"><Command size={9} />K</span>
      </button>
      <nav class="space-y-1" aria-label="Main navigation">
        {#each navItems as item (item.id)}
          {const Icon = $derived(item.icon)}
          <button class={`nav-item ${page === item.id ? "active" : ""}`} onclick={() => { onNavigate(item.id); onClose(); }}>
            <Icon size={14} strokeWidth={1.7} /><span class="text-px11">{item.label}</span>
            {#if item.id === "logs"}<span class="ml-auto rounded bg-white/[.04] px-1.5 text-px9 text-zinc-500">{compactNumber(logCount, 1)}</span>{/if}
          </button>
        {/each}
      </nav>
    </div>
    <div class="mt-auto flex-none p-3">
      <button onclick={onOpenSettings} class="panel-hover mb-3 block w-full rounded-lg border divider bg-card p-3 text-left">
        <div class="mb-2 flex items-center justify-between">
          <span class="flex items-center gap-2 text-px10 font-medium text-zinc-300"><Activity size={12} class="text-violet-300" />Proxy connection</span>
          <Settings size={11} class="subtle" />
        </div>
        <div class="mb-2 h-1 overflow-hidden rounded-full bg-zinc-800">
          <div class="h-full w-full rounded-full bg-emerald-500"></div>
        </div>
        <p class="text-px10 text-zinc-500">Connected · management API ready</p>
        <p class="mt-1 text-px9 text-violet-300/80">Manage connection</p>
      </button>
    </div>
  </div>
{/snippet}

<aside class="sticky top-0 z-30 hidden h-screen w-[208px] flex-none border-r divider md:block">{@render content()}</aside>
{#if open}
  <div class="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm md:hidden" role="presentation" onmousedown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside class="mobile-drawer h-full w-[248px] max-w-[82vw] border-r divider">{@render content()}</aside>
  </div>
{/if}

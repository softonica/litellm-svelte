<script lang="ts">
  import {
    Activity, BarChart3, Boxes, ChevronDown, CircleHelp, Command, FileText,
    Globe2, Mail, PenLine, Search, Settings, X,
  } from "@lucide/svelte";
  import type { PageKey } from "../types";
  import type { ProjectStats } from "../lib/analytics";
  import { compactNumber } from "../lib/format";
  import { navItems } from "../lib/pages";

  let {
    page,
    onNavigate,
    projects,
    onProject,
    source,
    logCount,
    open,
    onClose,
    onOpenSettings,
  }: {
    page: PageKey;
    onNavigate: (page: PageKey) => void;
    projects: ProjectStats[];
    onProject: (project: string) => void;
    source: "demo" | "live";
    logCount: number;
    open: boolean;
    onClose: () => void;
    onOpenSettings: () => void;
  } = $props();

  let projectsOpen = $state(true);

  const projectIcons: Record<string, any> = {
    "Support Copilot": Mail,
    "Web Scraper": Globe2,
    "Document AI": FileText,
    "Data Analyst": BarChart3,
    "Content Engine": PenLine,
    "Search API": Search,
  };
  const projectColors = [
    "text-violet-300 bg-violet-400/10",
    "text-cyan-300 bg-cyan-400/10",
    "text-orange-300 bg-orange-400/10",
    "text-emerald-300 bg-emerald-400/10",
    "text-amber-300 bg-amber-400/10",
    "text-rose-300 bg-rose-400/10",
  ];
</script>

{#snippet content()}
  <div class="flex h-full min-h-0 flex-col overflow-hidden bg-sidebar">
    <div class="flex h-[52px] flex-none items-center gap-2 border-b divider px-4 sm:h-[58px]">
      <div class="logo-mark"><Boxes size={15} strokeWidth={2.2} /></div>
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
      <div class="mb-2 mt-6 flex items-center justify-between px-2">
        <button class="flex items-center gap-1 text-px10 font-medium text-zinc-500" onclick={() => (projectsOpen = !projectsOpen)}>
          Projects <ChevronDown size={10} class={`transition-transform ${projectsOpen ? "" : "-rotate-90"}`} />
        </button>
        <span class="text-px9 text-zinc-600">{projects.length}</span>
      </div>
      {#if projectsOpen}
        <div class="space-y-0.5">
          {#each projects.slice(0, 6) as project, index (project.name)}
            {const Icon = $derived(projectIcons[project.name] || Boxes)}
            <button onclick={() => { onProject(project.name); onClose(); }} class="group flex h-[30px] w-full items-center gap-2.5 rounded-md px-2 text-left transition-colors hover:bg-white/[.025]">
              <span class={`grid h-[18px] w-[18px] flex-none place-items-center rounded ${projectColors[index % projectColors.length]}`}><Icon size={10} /></span>
              <span class="min-w-0 flex-1 truncate text-px105 text-zinc-400 group-hover:text-zinc-200">{project.name}</span>
              {#if project.errorRate > 5}<span class="status-dot red" title={`${project.errorRate.toFixed(1)}% errors`}></span>{/if}
            </button>
          {/each}
          {#if !projects.length}<p class="subtle px-2 py-2 text-px10">No project metadata found.</p>{/if}
        </div>
      {/if}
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

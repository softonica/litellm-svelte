<script lang="ts">
  import {
    ArrowRight, Boxes, FileText, FlaskConical, Gauge, KeyRound, Layers3,
    LayoutDashboard, RefreshCw, ScrollText, Search, Terminal, UserRound, Users,
  } from "@lucide/svelte";
  import type { Component } from "svelte";
  import type { DashboardData, PageKey, RequestLog } from "../types";
  import { compactNumber, duration, money, timeLabel } from "../lib/format";
  import Modal from "./Modal.svelte";

  const pageItems: { id: PageKey; label: string; description: string; icon: Component<any> }[] = [
    { id: "overview", label: "Overview", description: "Metrics, latency and project health", icon: LayoutDashboard },
    { id: "logs", label: "Request logs", description: "Search and inspect spend logs", icon: ScrollText },
    { id: "models", label: "Models", description: "Deployments and model pricing", icon: Layers3 },
    { id: "keys", label: "Virtual keys", description: "Create and revoke credentials", icon: KeyRound },
    { id: "teams", label: "Teams", description: "Members, budgets and model access", icon: Users },
    { id: "users", label: "Users", description: "Internal users, roles and limits", icon: UserRound },
    { id: "budgets", label: "Budgets", description: "Spend ceilings and rate limits", icon: Gauge },
    { id: "playground", label: "Playground", description: "Send a real chat completion", icon: FlaskConical },
    { id: "console", label: "API Console", description: "Call any LiteLLM endpoint", icon: Terminal },
  ];

  let {
    open,
    onClose,
    data,
    logs: recentLogs,
    onPage,
    onModel,
    onProject,
    onLog,
  }: {
    open: boolean;
    onClose: () => void;
    data: DashboardData;
    logs: RequestLog[];
    onPage: (page: PageKey) => void;
    onModel: (model: string) => void;
    onProject: (project: string) => void;
    onLog: (log: RequestLog) => void;
  } = $props();

  let query = $state("");
  let inputEl = $state<HTMLInputElement | null>(null);

  $effect(() => {
    if (!open) {
      query = "";
      return;
    }
    inputEl?.focus();
  });

  const normalized = $derived(query.trim().toLowerCase());
  const pages = $derived(pageItems.filter((item) => !normalized || `${item.label} ${item.description}`.toLowerCase().includes(normalized)));
  const models = $derived(normalized ? data.models.filter((model) => `${model.name} ${model.provider} ${model.upstream}`.toLowerCase().includes(normalized)).slice(0, 5) : []);
  const projects = $derived([...new Set(recentLogs.map((log) => log.project))]);
  const matchingProjects = $derived(normalized ? projects.filter((project) => project.toLowerCase().includes(normalized)).slice(0, 4) : []);
  const logs = $derived(normalized ? recentLogs.filter((log) => `${log.requestId} ${log.endUser} ${log.keyAlias} ${log.sessionId}`.toLowerCase().includes(normalized)).slice(0, 5) : []);
  const empty = $derived(!pages.length && !models.length && !matchingProjects.length && !logs.length);
</script>

{#snippet commandRow(icon: Component<any>, title: string, subtitle: string, meta: string, onClick: () => void)}
  {const Icon = $derived(icon)}
  <button class="group flex w-full items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-white/[.04]" onclick={onClick}>
    <span class="grid h-6 w-6 flex-none place-items-center rounded border divider text-zinc-500 group-hover:text-violet-300"><Icon size={13} /></span>
    <span class="min-w-0 flex-1">
      <span class="block truncate text-px10 text-zinc-300">{title}</span>
      <span class="block truncate text-px8 text-zinc-600">{subtitle}</span>
    </span>
    {#if meta}<span class="text-px8 text-zinc-700">{meta}</span>{/if}
    <ArrowRight size={10} class="text-zinc-700 group-hover:text-violet-300" />
  </button>
{/snippet}

<Modal {open} onClose={onClose} title="Search LiteLLM" description="Navigate, filter or open a request." width="max-w-xl">
  <div class="relative border-b divider">
    <Search size={15} class="absolute left-4 top-4 text-zinc-500 sm:left-5" />
    <input bind:this={inputEl} class="h-12 w-full bg-transparent pl-10 pr-4 text-px12 text-zinc-100 outline-none placeholder:text-zinc-600 sm:pl-11" placeholder="Type a page, model, project or request ID…" bind:value={query} />
  </div>
  <div class="max-h-[55vh] overflow-y-auto p-2">
    {#if empty}
      <div class="py-10 text-center">
        <Search size={18} class="mx-auto text-zinc-700" />
        <p class="mt-2 text-px10 text-zinc-500">No matching results</p>
        <p class="mt-1 text-px9 text-zinc-700">Live search covers the currently loaded request page.</p>
      </div>
    {/if}
    {#if pages.length > 0}
      <section class="mb-2">
        <p class="px-3 pb-1 pt-2 text-px8 font-medium uppercase tracking-[.14em] text-zinc-600">Navigate</p>
        {#each pages as item (item.id)}
          {@render commandRow(item.icon, item.label, item.description, "", () => { onPage(item.id); onClose(); })}
        {/each}
      </section>
    {/if}
    {#if models.length > 0}
      <section class="mb-2">
        <p class="px-3 pb-1 pt-2 text-px8 font-medium uppercase tracking-[.14em] text-zinc-600">Models</p>
        {#each models as model (model.id)}
          {@render commandRow(Layers3, model.name, `${model.provider} · ${model.mode}`, "", () => { onModel(model.name); onClose(); })}
        {/each}
      </section>
    {/if}
    {#if matchingProjects.length > 0}
      <section class="mb-2">
        <p class="px-3 pb-1 pt-2 text-px8 font-medium uppercase tracking-[.14em] text-zinc-600">Projects</p>
        {#each matchingProjects as project (project)}
          {@render commandRow(Boxes, project, "Filter overview to this project", "", () => { onProject(project); onClose(); })}
        {/each}
      </section>
    {/if}
    {#if logs.length > 0}
      <section class="mb-2">
        <p class="px-3 pb-1 pt-2 text-px8 font-medium uppercase tracking-[.14em] text-zinc-600">Requests</p>
        {#each logs as log (log.id)}
          {@render commandRow(FileText, log.requestId, `${log.model} · ${log.project} · ${money(log.cost, true)} · ${duration(log.latencyMs)}`, timeLabel(log.timestamp), () => { onLog(log); onClose(); })}
        {/each}
      </section>
    {/if}
    {#if !normalized}
      <div class="px-3 py-4">
        <p class="mb-2 text-px9 font-medium uppercase tracking-wider text-zinc-600">Loaded workspace</p>
        <div class="grid grid-cols-3 gap-2">
          {#each [[compactNumber(recentLogs.length), "requests"], [data.models.length, "models"], [data.keys.length, "virtual keys"]] as [value, label] (label)}
            <div class="inset-panel p-2.5 text-center">
              <p class="text-px13 text-zinc-200">{value}</p>
              <p class="mt-0.5 text-px8 text-zinc-600">{label}</p>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>
  <div class="flex items-center justify-between border-t divider px-4 py-2 text-px8 text-zinc-600">
    <span class="flex items-center gap-1"><RefreshCw size={9} />Results reflect loaded data</span><span>ESC to close</span>
  </div>
</Modal>

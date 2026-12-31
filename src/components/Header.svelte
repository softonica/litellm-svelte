<script lang="ts">
  import { Bell, BookOpen, Menu, RefreshCw } from "@lucide/svelte";
  import type { DashboardData, PageKey, RequestLog } from "../types";
  import { pageTitles } from "../lib/pages";
  import { relativeTime } from "../lib/format";
  import HealthDot from "./HealthDot.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";

  let {
    page,
    data,
    logs,
    loading,
    onRefresh,
    onMenu,
    onOpenSettings,
    onOpenErrors,
  }: {
    page: PageKey;
    data: DashboardData;
    logs: RequestLog[];
    loading: boolean;
    onRefresh: () => void;
    onMenu: () => void;
    onOpenSettings: () => void;
    onOpenErrors: () => void;
  } = $props();

  let notifications = $state(false);
  const failed = $derived(logs.filter((log) => log.status === "error").length);
</script>

<header class="relative z-20 flex h-[52px] items-center gap-2 border-b divider bg-app/90 px-2.5 backdrop-blur-xl sm:h-[58px] sm:px-5">
  <button class="btn btn-icon border-transparent bg-transparent md:hidden" onclick={onMenu} aria-label="Open navigation"><Menu size={17} /></button>
  <div class="min-w-0 flex-1">
    <div class="flex items-center gap-2">
      <h1 class="truncate text-px12 font-semibold tracking-tight">{pageTitles[page].title}</h1>
      <InfoTooltip text={pageTitles[page].eyebrow} label={`About ${pageTitles[page].title}`} size={12} />
    </div>
  </div>
  <button onclick={onOpenSettings} class="hidden h-7 items-center gap-2 rounded-full border divider bg-white/[.02] px-2.5 text-px9 text-zinc-400 transition-colors hover:border-white/10 sm:flex">
    <HealthDot status={data.health?.status || "unknown"} /><span>Proxy live</span>
    {#if data.health?.db}<span class="text-zinc-700">·</span><span class="text-zinc-600">DB {data.health.db}</span>{/if}
  </button>
  <div class="relative">
    <button class="btn btn-icon border-transparent bg-transparent" onclick={() => (notifications = !notifications)} aria-label="Notifications">
      <Bell size={14} />
      {#if failed > 0}<span class="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-red-400"></span>{/if}
    </button>
    {#if notifications}
      <button class="fixed inset-0 z-99 cursor-default" onclick={() => (notifications = false)} aria-label="Close notifications"></button>
      <div class="modal-card absolute right-0 top-9 z-20 w-[min(18rem,calc(100vw-1.25rem))] rounded-lg p-3">
        <div class="mb-2 flex items-center justify-between">
          <p class="text-px11 font-medium">Gateway activity</p>
          <span class="badge">{failed} errors loaded</span>
        </div>
        <button class="w-full rounded-md bg-red-400/[.045] p-2.5 text-left hover:bg-red-400/[.08]" onclick={() => { notifications = false; onOpenErrors(); }}>
          <p class="text-px10 text-red-300">Review failed requests</p>
          <p class="muted mt-1 text-px9">Open the logs filtered to errors and inspect upstream responses.</p>
        </button>
        <a href="https://docs.litellm.ai/docs/proxy/health" target="_blank" rel="noreferrer" class="mt-2 flex items-center gap-2 rounded-md p-2 text-px10 text-zinc-400 hover:bg-white/[.03]"><BookOpen size={12} />Health check documentation</a>
      </div>
    {/if}
  </div>
  <button class="btn btn-icon" onclick={onRefresh} disabled={loading} title={`Updated ${relativeTime(data.generatedAt)} ago`} aria-label="Refresh data">
    <RefreshCw size={13} class={loading ? "animate-spin" : ""} />
  </button>
</header>

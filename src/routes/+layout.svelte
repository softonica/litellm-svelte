<script lang="ts">
  import { onMount } from "svelte";
  import { afterNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { AlertTriangle, Loader2, X } from "@lucide/svelte";
  import "../app.css";
  import type { PageKey } from "../types";
  import { filterByPeriod, projectStatistics } from "../lib/analytics";
  import { diagnoseLiteLLM } from "../lib/litellm";
  import {
    app, notify, refreshLive, refresh, connect, disconnect, reload, createKey, revokeKey,
    updateKey, runHealthCheck, sendChat, resetWorkspace, dismissToast, writeStorage, readStorage,
    ensureRangeLogs, ensureRecentLogs,
  } from "../lib/app.svelte";
  import { pageFromPath, pagePaths, navigateTo, navigateToPath } from "../lib/nav";
  import Sidebar from "../components/Sidebar.svelte";
  import Header from "../components/Header.svelte";
  import MobileTabs from "../components/MobileTabs.svelte";
  import LogDrawer from "../components/LogDrawer.svelte";
  import ConnectionModal from "../components/ConnectionModal.svelte";
  import ConnectScreen from "../components/ConnectScreen.svelte";
  import CommandPalette from "../components/CommandPalette.svelte";
  import PwaStatus from "../components/PwaStatus.svelte";
  import Toasts from "../components/Toasts.svelte";
  import { checkForPwaUpdate, initPwa } from "../lib/pwa.svelte";

  let { children } = $props();

  const pageKey = $derived(pageFromPath(page.url.pathname));
  const projectLogs = $derived(app.logsRange === app.range ? app.data.logs : app.recentLogs);
  const projects = $derived(projectStatistics(filterByPeriod(projectLogs, app.range)));
  let deepLinkHandled = false;

  const navigate = (next: PageKey) => {
    if (next === "logs") app.logStatusPreset = "all";
    app.sidebarOpen = false;
    navigateTo(next);
  };
  const openProject = (name: string) => {
    app.project = name;
    app.model = "all";
    navigate("overview");
  };
  const openErrors = () => {
    app.logStatusPreset = "error";
    navigate("logs");
  };

  afterNavigate(() => { void checkForPwaUpdate(); });
  onMount(() => initPwa());

  onMount(() => {
    const onCommand = () => (app.commandOpen = true);
    const onKeyboard = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        app.commandOpen = !app.commandOpen;
      }
    };
    document.addEventListener("open-command", onCommand);
    document.addEventListener("keydown", onKeyboard);

    const legacyHash = window.location.hash.replace("#", "") as PageKey;
    if (legacyHash && Object.prototype.hasOwnProperty.call(pagePaths, legacyHash)) {
      const target = `${pagePaths[legacyHash]}${window.location.search}`;
      window.history.replaceState(null, "", target);
      goto(target, { replaceState: true });
    }

    const shouldReconnect = readStorage<boolean>("litellm-was-live", false);
    if (shouldReconnect && app.connectionConfig.baseUrl) {
      connect(app.connectionConfig).catch(() => undefined);
    }

    return () => {
      document.removeEventListener("open-command", onCommand);
      document.removeEventListener("keydown", onKeyboard);
    };
  });

  $effect(() => { writeStorage("litellm-range", app.range); });
  $effect(() => { writeStorage("litellm-auto-refresh", app.autoRefresh); });
  $effect(() => {
    app.data.generatedAt;
    app.data.partialErrors;
    app.errorsVisible = true;
  });
  $effect(() => {
    if (!app.data.models.some((item) => item.name === app.playgroundModel)) app.playgroundModel = app.data.models[0]?.name || "";
  });
  $effect(() => {
    if (!app.connected) return;
    const range = app.range;
    void ensureRangeLogs(range).catch(() => undefined);
    if (!app.recentLogs.length && !app.recentLogsLoading) void ensureRecentLogs().catch(() => undefined);
  });
  $effect(() => {
    const searchLogs = app.logsRange === app.range ? app.data.logs : app.recentLogs;
    if (deepLinkHandled || !searchLogs.length) return;
    const id = new URLSearchParams(window.location.search).get("request");
    if (!id) { deepLinkHandled = true; return; }
    const match = searchLogs.find((log) => log.requestId === id || log.sessionId === id);
    if (match) {
      app.selectedLog = match;
      deepLinkHandled = true;
      notify("Request opened from link", match.requestId);
      navigateTo("logs");
    }
  });
  $effect(() => {
    if (!app.connected || !app.autoRefresh) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !app.loading) refreshLive(false).catch(() => undefined);
    }, app.autoRefresh * 1000);
    return () => window.clearInterval(timer);
  });
</script>

{#if !app.connected}
  <ConnectScreen config={app.connectionConfig} loading={app.loading} initialError={app.connectError} onConnect={connect} onTest={diagnoseLiteLLM} />
{:else}
  <div class="app-bg flex min-h-screen">
    <Sidebar page={pageKey} onNavigate={navigate} {projects} onProject={openProject} source={app.data.source} logCount={app.data.logs.length || app.recentLogs.length} open={app.sidebarOpen} onClose={() => (app.sidebarOpen = false)} onOpenSettings={() => (app.settingsOpen = true)} />
    <div class="min-w-0 flex-1">
      <Header page={pageKey} data={app.data} loading={app.loading} onRefresh={() => { refresh().catch(() => undefined); }} onMenu={() => (app.sidebarOpen = true)} onOpenSettings={() => (app.settingsOpen = true)} onOpenErrors={openErrors} />
      <MobileTabs page={pageKey} onNavigate={navigate} />
      {#if app.loading || app.logsLoading}
        <div class="fixed left-0 right-0 top-0 z-[80] h-[2px] overflow-hidden bg-violet-400/10">
          <div class="h-full w-1/3 animate-[shimmer_1.2s_infinite] bg-violet-400"></div>
        </div>
      {/if}
      {#if app.logsLoading}
        <div class="flex items-center gap-2 border-b divider bg-elevated px-4 py-1.5 text-px9 text-zinc-500">
          <Loader2 size={11} class="animate-spin" />Loading request logs for {app.range}…
        </div>
      {/if}
      {#if app.logsError && !app.logsLoading}
        <div class="flex items-center gap-2 border-b border-amber-400/10 bg-amber-400/[.035] px-4 py-1.5 text-px9 text-amber-200/80">
          <AlertTriangle size={11} />Request logs: {app.logsError}
          <button class="ml-auto underline" onclick={() => ensureRangeLogs(app.range, true)}>Retry</button>
        </div>
      {/if}
      {#if app.data.partialErrors.length > 0 && app.errorsVisible}
        <div class="flex items-start gap-2 border-b border-amber-400/10 bg-amber-400/[.035] px-4 py-2 text-px9 text-amber-200/80">
          <AlertTriangle size={12} class="mt-0.5 flex-none" />
          <div class="flex-1"><span class="font-medium">Partial Live data.</span> {app.data.partialErrors.join(" · ")}</div>
          <button onclick={() => (app.errorsVisible = false)} aria-label="Dismiss warning"><X size={12} /></button>
        </div>
      {/if}
      <main>{@render children()}</main>
      <footer class="mx-auto flex max-w-[1500px] flex-col gap-1 px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2 text-px8 text-zinc-700 sm:flex-row sm:items-center sm:justify-between">
        <span>LiteLLM gateway console · {app.connectionConfig.baseUrl}</span>
        <span>Updated {new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit" }).format(new Date(app.data.generatedAt))} · {(app.data.logs.length || app.recentLogs.length).toLocaleString()} request rows loaded</span>
      </footer>
    </div>
    <LogDrawer log={app.selectedLog} onClose={() => (app.selectedLog = null)} onCopy={(message) => notify(message, undefined, "success")} />
    <ConnectionModal
      open={app.settingsOpen}
      onClose={() => (app.settingsOpen = false)}
      config={app.connectionConfig}
      models={app.data.models}
      source={app.data.source}
      loading={app.loading}
      autoRefresh={app.autoRefresh}
      onAutoRefresh={(value) => (app.autoRefresh = value)}
      onConnect={connect}
      onTest={diagnoseLiteLLM}
      onDisconnect={disconnect}
      onReset={resetWorkspace}
      onNotify={(message) => notify(message, undefined, "success")}
    />
    <CommandPalette
      open={app.commandOpen}
      onClose={() => (app.commandOpen = false)}
      data={app.data}
      onPage={navigate}
      onModel={(name) => { app.model = name; app.project = "all"; navigate("overview"); }}
      onProject={openProject}
      onLog={(log) => (app.selectedLog = log)}
    />
    <Toasts items={app.toasts} dismiss={dismissToast} />
  </div>
{/if}
<PwaStatus connected={app.connected} />

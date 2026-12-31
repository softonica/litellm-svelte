<script lang="ts">
  import {
    ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, Download, Filter,
    Loader2, ScrollText,
  } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { DashboardData, RangeKey, RequestLog } from "../types";
  import { compactNumber, downloadFile, duration, money, timeLabel } from "../lib/format";
  import EmptyState from "./EmptyState.svelte";
  import FilterPanel from "./FilterPanel.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import LogStatusBadge from "./LogStatusBadge.svelte";
  import ProviderMark from "./ProviderMark.svelte";
  import RangeSelect from "./RangeSelect.svelte";
  import SearchField from "./SearchField.svelte";

  let {
    data,
    logs,
    logsLoading,
    logsError,
    logsTruncated,
    onRetryLogs,
    range,
    onRangeChange,
    onSelectLog,
    statusPreset,
  }: {
    data: DashboardData;
    logs: RequestLog[];
    logsLoading: boolean;
    logsError: string;
    logsTruncated: boolean;
    onRetryLogs: () => void;
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    onSelectLog: (log: RequestLog) => void;
    statusPreset: "all" | "error";
  } = $props();

  type SortKey = "timestamp" | "cost" | "latencyMs" | "totalTokens";
  type StatusFilter = "all" | "success" | "error";

  let search = $state("");
  let status = $state<StatusFilter>(untrack(() => statusPreset));
  let model = $state("all");
  let project = $state("all");
  let cache = $state("all");
  let sort = $state<SortKey>("timestamp");
  let descending = $state(true);
  let page = $state(1);
  let pageSize = $state(25);
  let selected = $state<Set<string>>(new Set());

  const projects = $derived([...new Set(data.logs.map((log) => log.project))].sort());

  const filtered = $derived.by(() => {
    const query = search.trim().toLowerCase();
    return logs
      .filter((log) => {
        if (status !== "all" && log.status !== status) return false;
        if (model !== "all" && log.model !== model) return false;
        if (project !== "all" && log.project !== project) return false;
        if (cache === "hit" && !log.cached) return false;
        if (cache === "miss" && log.cached) return false;
        if (query && ![log.requestId, log.model, log.project, log.keyAlias, log.endUser, log.sessionId, log.error || ""].some((value) => value.toLowerCase().includes(query))) return false;
        return true;
      })
      .sort((a, b) => {
        const left = sort === "timestamp" ? new Date(a.timestamp).getTime() : a[sort];
        const right = sort === "timestamp" ? new Date(b.timestamp).getTime() : b[sort];
        return (left - right) * (descending ? -1 : 1);
      });
  });

  const totalPages = $derived(Math.max(1, Math.ceil(filtered.length / pageSize)));
  const visible = $derived(filtered.slice((page - 1) * pageSize, page * pageSize));
  const failed = $derived(filtered.filter((log) => log.status === "error").length);
  const cached = $derived(filtered.filter((log) => log.cached).length);
  const spend = $derived(filtered.reduce((sum, log) => sum + log.cost, 0));
  const hasFilters = $derived(Boolean(search || status !== "all" || model !== "all" || project !== "all" || cache !== "all"));
  const activeFilters = $derived([status !== "all", model !== "all", project !== "all", cache !== "all"].filter(Boolean).length);
  const pageSelected = $derived(visible.length > 0 && visible.every((log) => selected.has(log.id)));

  $effect(() => {
    status = statusPreset;
  });

  $effect(() => {
    search; status; model; project; cache; sort; descending; pageSize;
    page = 1;
    selected = new Set();
  });

  $effect(() => {
    if (page > totalPages) page = totalPages;
  });

  const toggleSort = (key: SortKey) => {
    if (sort === key) descending = !descending;
    else { sort = key; descending = true; }
  };
  const toggleRow = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    selected = next;
  };
  const togglePage = () => {
    const next = new Set(selected);
    if (pageSelected) visible.forEach((log) => next.delete(log.id));
    else visible.forEach((log) => next.add(log.id));
    selected = next;
  };
  const clearFilters = () => { search = ""; status = "all"; model = "all"; project = "all"; cache = "all"; };
  const clearPanelFilters = () => { status = "all"; model = "all"; project = "all"; cache = "all"; };

  function csvCell(value: unknown): string {
    const raw = String(value ?? "");
    const safe = typeof value === "string" && /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  const exportLogs = () => {
    const rows = selected.size ? filtered.filter((log) => selected.has(log.id)) : filtered;
    const name = selected.size ? "litellm-selected-requests" : "litellm-filtered-requests";
    const header = ["request_id", "timestamp", "status", "http_status", "model", "provider", "project", "team", "key_alias", "prompt_tokens", "completion_tokens", "total_tokens", "spend_usd", "latency_ms", "ttft_ms", "cache_hit", "end_user", "call_type", "session_id", "error"];
    const lines = rows.map((log) =>
      [log.requestId, log.timestamp, log.status, log.httpStatus, log.model, log.provider, log.project, log.team, log.keyAlias, log.promptTokens, log.completionTokens, log.totalTokens, log.cost, log.latencyMs, log.ttftMs, log.cached, log.endUser, log.callType, log.sessionId, log.error || ""].map(csvCell).join(","),
    );
    downloadFile(`${name}-${new Date().toISOString().slice(0, 10)}.csv`, [header.join(","), ...lines].join("\n"), "text/csv;charset=utf-8");
  };
</script>

{#snippet sortHeader(label: string, field: SortKey)}
  <th>
    <button class={`flex items-center gap-1 ${sort === field ? "text-zinc-300" : ""}`} onclick={() => toggleSort(field)}>
      {label}
      {#if sort === field}{#if descending}<ArrowDown size={9} />{:else}<ArrowUp size={9} />{/if}{/if}
    </button>
  </th>
{/snippet}

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border divider bg-white/[.06] sm:mb-3 sm:grid-cols-4">
    {#each [["Matching requests", filtered.length.toLocaleString(), "text-zinc-100"], ["Failed requests", failed.toLocaleString(), failed ? "text-red-300" : "text-zinc-100"], ["Cache hits", `${filtered.length ? (cached / filtered.length * 100).toFixed(1) : "0.0"}%`, "text-violet-300"], ["Visible spend", money(spend, true), "text-zinc-100"]] as [label, value, color] (label)}
      <div class="bg-panel px-3 py-2.5 sm:px-4 sm:py-3">
        <p class="text-px9 text-zinc-500">{label}</p>
        <p class={`tabular mt-1 text-px15 font-medium tracking-tight sm:text-px16 ${color}`}>{value}</p>
      </div>
    {/each}
  </section>

  <section class="stagger-in panel overflow-hidden" style="--stagger:1">
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:p-3 xl:flex-row xl:items-center">
      <SearchField bind:value={search} placeholder="Search request ID, user, key, trace…" class="min-w-0 flex-1 xl:max-w-sm" />
      <div class="flex flex-wrap items-center gap-2 xl:ml-auto">
        <RangeSelect {range} {onRangeChange} widthClass="w-[140px]" />
        <button class="btn btn-sm flex-1 xl:flex-none" onclick={exportLogs}><Download size={11} />{selected.size ? `Export ${selected.size}` : "Export CSV"}</button>
      </div>
    </div>
    <FilterPanel activeCount={activeFilters} onReset={clearPanelFilters}>
      <label class="block">
        <span class="filter-label">Status</span>
        <select class="select h-8 text-px10" bind:value={status} aria-label="Status filter">
          <option value="all">All statuses</option><option value="success">Success</option><option value="error">Failed</option>
        </select>
      </label>
      <label class="block">
        <span class="filter-label">Model</span>
        <select class="select h-8 text-px10" bind:value={model} aria-label="Model filter">
          <option value="all">All models</option>
          {#each data.models as item (item.id)}<option value={item.name}>{item.name}</option>{/each}
        </select>
      </label>
      <label class="block">
        <span class="filter-label">Project</span>
        <select class="select h-8 text-px10" bind:value={project} aria-label="Project filter">
          <option value="all">All projects</option>
          {#each projects as item (item)}<option value={item}>{item}</option>{/each}
        </select>
      </label>
      <label class="block">
        <span class="filter-label">Cache</span>
        <select class="select h-8 text-px10" bind:value={cache} aria-label="Cache filter">
          <option value="all">Cache: all</option><option value="hit">Cache hit</option><option value="miss">Cache miss</option>
        </select>
      </label>
    </FilterPanel>
    <div class="flex items-center justify-between border-b divider px-3 py-2 text-px9 text-zinc-500">
      <span class="flex items-center gap-1.5"><Filter size={10} />{range} window · {logsLoading ? "loading…" : `${filtered.length.toLocaleString()} rows`}</span>
      <span class="flex items-center gap-1.5">{logsTruncated ? "latest 10,000 loaded" : `${data.logs.length.toLocaleString()} loaded`}<InfoTooltip text="Local pagination over the latest loaded page. Live search only covers this loaded page." label="About pagination" /></span>
    </div>
    {#if logsLoading}
      <div class="flex h-48 items-center justify-center gap-2 text-px10 text-zinc-500"><Loader2 size={12} class="animate-spin" />Loading request logs…</div>
    {:else if logsError}
      <div class="flex h-48 flex-col items-center justify-center gap-2 text-px10 text-zinc-500"><p>Could not load request logs: {logsError}</p><button class="btn btn-sm" onclick={onRetryLogs}>Retry</button></div>
    {:else if visible.length}
      <div class="table-wrap">
        <table class="data-table min-w-[1120px]">
          <thead>
            <tr>
              <th class="w-8">
                <button onclick={togglePage} class={`grid h-3.5 w-3.5 place-items-center rounded border ${pageSelected ? "border-violet-400 bg-violet-500 text-black" : "border-white/15"}`} aria-label="Select page">
                  {#if pageSelected}<Check size={10} />{/if}
                </button>
              </th>
              {@render sortHeader("Time", "timestamp")}
              <th>Status</th><th>Model</th><th>Project / key</th>
              {@render sortHeader("Tokens", "totalTokens")}
              {@render sortHeader("Latency", "latencyMs")}
              {@render sortHeader("Spend", "cost")}
              <th>Request ID</th>
            </tr>
          </thead>
          <tbody>
            {#each visible as log (log.id)}
              <tr class="cursor-pointer" onclick={() => onSelectLog(log)}>
                <td onclick={(event) => event.stopPropagation()}>
                  <button onclick={() => toggleRow(log.id)} class={`grid h-3.5 w-3.5 place-items-center rounded border ${selected.has(log.id) ? "border-violet-400 bg-violet-500 text-black" : "border-white/15"}`} aria-label={`Select ${log.requestId}`}>
                    {#if selected.has(log.id)}<Check size={10} />{/if}
                  </button>
                </td>
                <td class="text-px9 text-zinc-500">{timeLabel(log.timestamp)}</td>
                <td>
                  <LogStatusBadge {log} />
                  {#if log.cached}<span class="ml-1 text-px8 text-violet-400">CACHE</span>{/if}
                </td>
                <td>
                  <div class="flex items-center gap-2">
                    <ProviderMark provider={log.provider} size="sm" />
                    <div><p class="text-px10 text-zinc-300">{log.model}</p><p class="text-px8 text-zinc-600">{log.callType}</p></div>
                  </div>
                </td>
                <td><p class="text-px10 text-zinc-300">{log.project}</p><p class="text-px8 text-zinc-600">{log.keyAlias}</p></td>
                <td><p class="text-px10 text-zinc-300">{compactNumber(log.totalTokens, 1)}</p><p class="text-px8 text-zinc-600">{compactNumber(log.promptTokens, 1)} in · {compactNumber(log.completionTokens, 1)} out</p></td>
                <td><p class="text-px10 text-zinc-300">{duration(log.latencyMs)}</p><p class="text-px8 text-zinc-600">TTFT {duration(log.ttftMs)}</p></td>
                <td class="text-px10 text-zinc-300">{money(log.cost, true)}</td>
                <td class="max-w-[160px] truncate font-mono text-px9 text-zinc-500">{log.requestId}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={ScrollText} title="No requests found" description="Adjust the filters or date range. Live mode only searches the latest page retrieved from /spend/logs/v2.">
        {#if hasFilters}<button class="btn btn-sm" onclick={clearFilters}>Clear all filters</button>{/if}
      </EmptyState>
    {/if}
    <div class="flex flex-col gap-2 border-t divider px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-center gap-2 text-px9 text-zinc-500">
        <span>Rows per page</span>
        <select class="select h-7 w-[64px] pl-2 pr-6 text-px9" bind:value={pageSize}>
          <option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
        </select>
        <span class="ml-2">{filtered.length ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, filtered.length)} of {filtered.length}</span>
      </div>
      <div class="flex items-center gap-1">
        <button class="btn btn-icon btn-sm" disabled={page <= 1} onclick={() => (page = page - 1)} aria-label="Previous page"><ChevronLeft size={12} /></button>
        <span class="min-w-20 text-center text-px9 text-zinc-500">Page {page} / {totalPages}</span>
        <button class="btn btn-icon btn-sm" disabled={page >= totalPages} onclick={() => (page = page + 1)} aria-label="Next page"><ChevronRight size={12} /></button>
      </div>
    </div>
  </section>
</div>

<script lang="ts">
  import {
    ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Filter,
    Loader2, ScrollText,
  } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { ConnectionConfig, DashboardData, RangeKey, RequestLog } from "../types";
  import { fetchLogsPage } from "../lib/litellm";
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
    config,
    range,
    onRangeChange,
    onSelectLog,
    statusPreset,
  }: {
    data: DashboardData;
    config: ConnectionConfig;
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    onSelectLog: (log: RequestLog) => void;
    statusPreset: "all" | "error";
  } = $props();

  type SortKey = "timestamp" | "cost" | "latencyMs" | "totalTokens";
  type StatusFilter = "all" | "success" | "error";
  type CacheFilter = "all" | "hit" | "miss";

  let search = $state("");
  let status = $state<StatusFilter>(untrack(() => (statusPreset === "error" ? "error" : "all")));
  let model = $state("all");
  let cache = $state<CacheFilter>("all");
  let sort = $state<SortKey>("timestamp");
  let descending = $state(true);
  let page = $state(1);
  let pageSize = $state(25);
  let rows = $state<RequestLog[]>([]);
  let total = $state(0);
  let totalPages = $state(1);
  let capped = $state(false);
  let loading = $state(false);
  let error = $state("");
  let retryToken = $state(0);
  let requestSeq = 0;

  const sortField: Record<SortKey, "startTime" | "spend" | "request_duration_ms" | "total_tokens"> = {
    timestamp: "startTime",
    cost: "spend",
    latencyMs: "request_duration_ms",
    totalTokens: "total_tokens",
  };

  const filterSignature = $derived(`${range}|${pageSize}|${status}|${model}|${cache}|${search}|${sort}|${descending}`);
  let lastFilterSignature = "";
  $effect(() => {
    const signature = filterSignature;
    if (signature === lastFilterSignature) return;
    lastFilterSignature = signature;
    if (page !== 1) page = 1;
  });

  $effect(() => {
    retryToken;
    const queryPage = page;
    const query = {
      page: queryPage,
      pageSize,
      status,
      model,
      cache,
      search,
      sortBy: sortField[sort],
      sortOrder: (descending ? "desc" : "asc") as "asc" | "desc",
    };
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const seq = ++requestSeq;
      loading = true;
      error = "";
      fetchLogsPage(config, range, query)
        .then((result) => {
          if (seq !== requestSeq) return;
          rows = result.logs;
          total = result.total;
          totalPages = result.totalPages;
          capped = result.capped;
          if (queryPage !== result.page) page = result.page;
        })
        .catch((reason) => {
          if (seq === requestSeq) error = reason instanceof Error ? reason.message : "Unable to load request logs";
        })
        .finally(() => {
          if (seq === requestSeq) loading = false;
        });
    }, search.trim() ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  });

  const failed = $derived(rows.filter((log) => log.status === "error").length);
  const cached = $derived(rows.filter((log) => log.cached).length);
  const spend = $derived(rows.reduce((sum, log) => sum + log.cost, 0));
  const hasFilters = $derived(Boolean(search || status !== "all" || model !== "all" || cache !== "all"));
  const activeFilters = $derived([status !== "all", model !== "all", cache !== "all"].filter(Boolean).length);

  const toggleSort = (key: SortKey) => {
    if (sort === key) descending = !descending;
    else { sort = key; descending = true; }
  };
  const clearFilters = () => { search = ""; status = "all"; model = "all"; cache = "all"; };

  function csvCell(value: unknown): string {
    const raw = String(value ?? "");
    const safe = typeof value === "string" && /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  const exportLogs = () => {
    const header = ["request_id", "timestamp", "status", "http_status", "model", "provider", "team", "key_alias", "prompt_tokens", "completion_tokens", "total_tokens", "spend_usd", "latency_ms", "ttft_ms", "cache_hit", "end_user", "call_type", "session_id", "error"];
    const lines = rows.map((log) =>
      [log.requestId, log.timestamp, log.status, log.httpStatus, log.model, log.provider, log.team, log.keyAlias, log.promptTokens, log.completionTokens, log.totalTokens, log.cost, log.latencyMs, log.ttftMs, log.cached, log.endUser, log.callType, log.sessionId, log.error || ""].map(csvCell).join(","),
    );
    downloadFile(`litellm-logs-${range}-${new Date().toISOString().slice(0, 10)}.csv`, [header.join(","), ...lines].join("\n"), "text/csv;charset=utf-8");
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
    {#each [["Requests (this page)", rows.length.toLocaleString(), "text-zinc-100"], ["Failed (this page)", failed.toLocaleString(), failed ? "text-red-300" : "text-zinc-100"], ["Cache hits (this page)", `${rows.length ? (cached / rows.length * 100).toFixed(1) : "0.0"}%`, "text-violet-300"], ["Spend (this page)", money(spend, true), "text-zinc-100"]] as [label, value, color] (label)}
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
        <button class="btn btn-sm flex-1 xl:flex-none" onclick={exportLogs}><Download size={11} />Export page</button>
      </div>
    </div>
    <FilterPanel activeCount={activeFilters} onReset={clearFilters}>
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
        <span class="filter-label">Cache</span>
        <select class="select h-8 text-px10" bind:value={cache} aria-label="Cache filter">
          <option value="all">Cache: all</option><option value="hit">Cache hit</option><option value="miss">Cache miss</option>
        </select>
      </label>
    </FilterPanel>
    <div class="flex items-center justify-between border-b divider px-3 py-2 text-px9 text-zinc-500">
      <span class="flex items-center gap-1.5"><Filter size={10} />{range} window · {loading ? "loading…" : `${total.toLocaleString()} rows`}</span>
      <span class="flex items-center gap-1.5">{capped ? "server cap reached" : `${rows.length.toLocaleString()} on this page`}<InfoTooltip text="Pagination, search, filters, and sorting are handled by the LiteLLM API. Each request loads only one page." label="About pagination" /></span>
    </div>
    {#if loading}
      <div class="flex h-48 items-center justify-center gap-2 text-px10 text-zinc-500"><Loader2 size={12} class="animate-spin" />Loading request logs…</div>
    {:else if error}
      <div class="flex h-48 flex-col items-center justify-center gap-2 text-px10 text-zinc-500"><p>Could not load request logs: {error}</p><button class="btn btn-sm" onclick={() => (retryToken += 1)}>Retry</button></div>
    {:else if rows.length}
      <div class="table-wrap">
        <table class="data-table min-w-[1080px]">
          <thead>
            <tr>
              {@render sortHeader("Time", "timestamp")}
              <th>Status</th><th>Model</th><th>Project / key</th>
              {@render sortHeader("Tokens", "totalTokens")}
              {@render sortHeader("Latency", "latencyMs")}
              {@render sortHeader("Spend", "cost")}
              <th>Request ID</th>
            </tr>
          </thead>
          <tbody>
            {#each rows as log (log.id)}
              <tr class="cursor-pointer" onclick={() => onSelectLog(log)}>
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
      <EmptyState icon={ScrollText} title="No requests found" description="Adjust the filters or date range. Search and filters are applied server-side.">
        {#if hasFilters}<button class="btn btn-sm" onclick={clearFilters}>Clear all filters</button>{/if}
      </EmptyState>
    {/if}
    <div class="flex flex-col gap-2 border-t divider px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-center gap-2 text-px9 text-zinc-500">
        <span>Rows per page</span>
        <select class="select h-7 w-[64px] pl-2 pr-6 text-px9" bind:value={pageSize}>
          <option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
        </select>
        <span class="ml-2">{total ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, total)} of {total.toLocaleString()}</span>
      </div>
      <div class="flex items-center gap-1">
        <button class="btn btn-icon btn-sm" disabled={page <= 1 || loading} onclick={() => (page = page - 1)} aria-label="Previous page"><ChevronLeft size={12} /></button>
        <span class="min-w-20 text-center text-px9 text-zinc-500">Page {page} / {totalPages}</span>
        <button class="btn btn-icon btn-sm" disabled={page >= totalPages || loading} onclick={() => (page = page + 1)} aria-label="Next page"><ChevronRight size={12} /></button>
      </div>
    </div>
  </section>
</div>

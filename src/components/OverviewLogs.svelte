<script lang="ts">
  import {
    ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download,
    Loader2, RefreshCw, ScrollText,
  } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData, RangeKey, RequestLog } from "../types";
  import { fetchLogsPage } from "../lib/litellm";
  import { compactNumber, downloadFile, duration, money, timeLabel } from "../lib/format";
  import { hasLogsFilters, logsPanelState, logsQueryKey, maskKeyId, resolveLogsPage } from "../lib/overview";
  import EmptyState from "./EmptyState.svelte";
  import FilterPanel from "./FilterPanel.svelte";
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
    onViewAll,
  }: {
    data: DashboardData;
    config: ConnectionConfig;
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    onSelectLog: (log: RequestLog) => void;
    onViewAll: () => void;
  } = $props();

  type SortKey = "timestamp" | "cost" | "latencyMs" | "totalTokens";
  type StatusFilter = "all" | "success" | "error";
  type CacheFilter = "all" | "hit" | "miss";

  let search = $state("");
  let status = $state<StatusFilter>("all");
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
  let loading = $state(true);
  let error = $state("");
  let retryToken = $state(0);
  let requestSeq = 0;

  const sortField: Record<SortKey, "startTime" | "spend" | "request_duration_ms" | "total_tokens"> = {
    timestamp: "startTime",
    cost: "spend",
    latencyMs: "request_duration_ms",
    totalTokens: "total_tokens",
  };

  const filterSignature = $derived(logsQueryKey({
    range,
    page: 1,
    pageSize,
    status,
    model,
    cache,
    search,
    sortBy: sortField[sort],
    sortOrder: descending ? "desc" : "asc",
  }));
  let lastFilterSignature = "";
  $effect(() => {
    const signature = filterSignature;
    if (signature === lastFilterSignature) return;
    lastFilterSignature = signature;
    if (page !== 1) page = 1;
  });

  $effect(() => {
    retryToken;
    const queryRange = range;
    const queryConfig = config;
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
    const seq = ++requestSeq;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled || seq !== requestSeq) return;
      loading = true;
      error = "";
      fetchLogsPage(queryConfig, queryRange, query)
        .then((result) => {
          if (seq !== requestSeq) return;
          rows = result.logs;
          total = result.total;
          totalPages = result.totalPages;
          capped = result.capped;
          const nextPage = resolveLogsPage({
            requestedPage: queryPage,
            resultPage: result.page,
            rowCount: result.logs.length,
            total: result.total,
            totalPages: result.totalPages,
            pageSize: result.pageSize,
          });
          if (nextPage !== queryPage) page = nextPage;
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

  const hasFilters = $derived(hasLogsFilters({ search, status, model, cache, range }));
  const activeFilters = $derived([status !== "all", model !== "all", cache !== "all", range !== "24h"].filter(Boolean).length);
  const panelState = $derived(logsPanelState({ loading, error: Boolean(error), rowCount: rows.length, hasFilters }));

  const toggleSort = (key: SortKey) => {
    if (sort === key) descending = !descending;
    else { sort = key; descending = true; }
  };
  const clearFilters = () => { search = ""; status = "all"; model = "all"; cache = "all"; onRangeChange("24h"); };
  const keyLabel = (log: RequestLog) => {
    const alias = log.keyAlias && log.keyAlias !== "unattributed" ? log.keyAlias : "";
    return alias || (log.keyId ? maskKeyId(log.keyId) : "—");
  };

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
    downloadFile(`litellm-overview-logs-${range}-${new Date().toISOString().slice(0, 10)}.csv`, [header.join(","), ...lines].join("\n"), "text/csv;charset=utf-8");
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

{#if panelState !== "hidden"}
  <section class="stagger-in panel mt-2.5 overflow-hidden sm:mt-3" aria-label="Request logs">
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:p-3 xl:flex-row xl:items-center">
      <h3 class="text-px11 font-medium text-zinc-200">Request logs</h3>
      <div class="flex flex-wrap items-center gap-2 xl:ml-auto">
        <RangeSelect {range} {onRangeChange} widthClass="w-[140px]" />
        <button type="button" class="btn btn-sm" onclick={() => (retryToken += 1)}><RefreshCw size={11} />Refresh</button>
        <button type="button" class="btn btn-sm" onclick={exportLogs} disabled={rows.length === 0 || loading || Boolean(error)}><Download size={11} />Export page</button>
        <button type="button" class="btn btn-sm" onclick={onViewAll}>View all</button>
      </div>
    </div>
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:p-3 xl:flex-row xl:items-center">
      <SearchField bind:value={search} placeholder="Search request ID, user, key, trace…" class="min-w-0 flex-1 xl:max-w-sm" />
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

    {#if panelState === "loading"}
      <div class="flex flex-col gap-2 p-3" aria-label="Loading request logs">
        <div class="flex items-center gap-2 text-px10 text-zinc-500"><Loader2 size={12} class="animate-spin" />Loading request logs…</div>
        {#each [0, 1, 2, 3, 4] as index (index)}
          <div class="skeleton h-8 w-full"></div>
        {/each}
      </div>
    {:else if panelState === "error"}
      <div class="flex min-h-36 flex-col items-center justify-center gap-2 px-3 py-6 text-center text-px10 text-zinc-500">
        <p>Could not load request logs: {error}</p>
        <button type="button" class="btn btn-sm" onclick={() => (retryToken += 1)}><RefreshCw size={11} />Retry</button>
      </div>
    {:else if panelState === "empty-filtered"}
      <EmptyState icon={ScrollText} title="No logs match these filters" description="Adjust or clear the active search and filters to see more requests.">
        <button type="button" class="btn btn-sm" onclick={clearFilters}>Clear filters</button>
      </EmptyState>
    {:else}
      <div class="table-wrap">
        <table class="data-table min-w-[980px]">
          <thead>
            <tr>
              {@render sortHeader("Time", "timestamp")}
              <th>Status</th>
              <th>Model</th>
              <th>Request ID</th>
              {@render sortHeader("Tokens", "totalTokens")}
              {@render sortHeader("Latency", "latencyMs")}
              {@render sortHeader("Spend", "cost")}
              <th>Key alias</th>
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
                    <p class="text-px10 text-zinc-300">{log.model}</p>
                  </div>
                </td>
                <td class="max-w-[160px] truncate font-mono text-px9 text-zinc-500">{log.requestId}</td>
                <td class="text-px10 text-zinc-300">{compactNumber(log.totalTokens, 1)}</td>
                <td class="text-px10 text-zinc-300">{duration(log.latencyMs)}</td>
                <td class="text-px10 text-zinc-300">{money(log.cost, true)}</td>
                <td class="max-w-[160px] truncate text-px10 text-zinc-300">{keyLabel(log)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div class="flex flex-col gap-2 border-t divider px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-wrap items-center gap-2 text-px9 text-zinc-500">
          <span>Rows per page</span>
          <select class="select h-7 w-[64px] pl-2 pr-6 text-px9" bind:value={pageSize} aria-label="Rows per page">
            <option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
          </select>
          <span class="ml-2">{total ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, total)} of {total.toLocaleString()}</span>
          {#if capped}<span class="text-amber-300/80">server cap reached</span>{/if}
        </div>
        <div class="flex items-center gap-1">
          <button type="button" class="btn btn-icon btn-sm" disabled={page <= 1 || loading} onclick={() => (page = page - 1)} aria-label="Previous page"><ChevronLeft size={12} /></button>
          <span class="min-w-20 text-center text-px9 text-zinc-500">Page {page} / {totalPages}</span>
          <button type="button" class="btn btn-icon btn-sm" disabled={page >= totalPages || loading} onclick={() => (page = page + 1)} aria-label="Next page"><ChevronRight size={12} /></button>
        </div>
      </div>
    {/if}
  </section>
{/if}

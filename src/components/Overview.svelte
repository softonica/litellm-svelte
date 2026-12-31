<script lang="ts">
  import { AlertTriangle, Layers3, Loader2, RefreshCw } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData, PageKey, RangeKey, RequestLog } from "../types";
  import { filterDailyRange, rollupBreakdown, summarizeDailyMetrics } from "../lib/analytics";
  import { compactNumber, duration, money } from "../lib/format";
  import { maskKeyId, overviewUsageState } from "../lib/overview";
  import EmptyState from "./EmptyState.svelte";
  import OverviewLogs from "./OverviewLogs.svelte";
  import RangeSelect from "./RangeSelect.svelte";
  import Sparkline from "./Sparkline.svelte";
  import UsageBreakdownChart from "./UsageBreakdownChart.svelte";

  let {
    data,
    loading = false,
    range,
    onRangeChange,
    model,
    onModelChange,
    onRetry,
    config,
    logsRange,
    onLogsRangeChange,
    onSelectLog,
    onNavigate,
  }: {
    data: DashboardData;
    loading?: boolean;
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    model: string;
    onModelChange: (model: string) => void;
    onRetry: () => void;
    config: ConnectionConfig;
    logsRange: RangeKey;
    onLogsRangeChange: (range: RangeKey) => void;
    onSelectLog: (log: RequestLog) => void;
    onNavigate: (page: PageKey) => void;
  } = $props();

  let showUnknown = $state(false);
  let showZeroSpend = $state(false);

  const activeRange = $derived(range === "12h" ? "24h" : range);
  const sortedModels = $derived([...data.models].sort((a, b) => a.name.localeCompare(b.name)));
  const allDaily = $derived(data.daily ?? []);
  const aggregateDaily = $derived(filterDailyRange(allDaily, activeRange));
  const modelDaily = $derived(filterDailyRange(data.dailyByModel?.[model] ?? [], activeRange));
  const daily = $derived(model === "all" ? aggregateDaily : modelDaily);
  const chartData = $derived.by(() => {
    if (model === "all") return aggregateDaily;
    return modelDaily.map((point) => ({
      date: point.date,
      metrics: point.metrics,
      breakdown: {
        models: {},
        modelGroups: { [model]: { metrics: point.metrics } },
        providers: {},
        apiKeys: {},
      },
    }));
  });
  const totals = $derived(summarizeDailyMetrics(daily));
  const dailyFailed = $derived(data.partialErrors.some((item) => item.startsWith("Daily activity:")));
  const usageState = $derived(overviewUsageState({ loading, dailyFailed, dayCount: daily.length }));

  const allProviders = $derived(rollupBreakdown(aggregateDaily, "providers"));
  const providerRows = $derived(
    allProviders
      .filter((row) => (showUnknown || row.name.toLowerCase() !== "unknown") && (showZeroSpend || row.metrics.spend > 0))
      .sort((a, b) => b.metrics.spend - a.metrics.spend),
  );
  const visibleProviderSpend = $derived(providerRows.reduce((sum, row) => sum + row.metrics.spend, 0));
  const showProviderPanel = $derived(
    model === "all" && allProviders.some((row) => row.name.toLowerCase() !== "unknown" && row.metrics.spend > 0),
  );

  const allKeys = $derived(rollupBreakdown(aggregateDaily, "apiKeys"));
  const topKeyRows = $derived(
    allKeys
      .filter((row) => row.metrics.requests > 0)
      .sort((a, b) => b.metrics.spend - a.metrics.spend)
      .slice(0, 5),
  );
  const showKeysPanel = $derived(model === "all" && topKeyRows.length > 0);

  const rangeDescription = $derived(
    activeRange === "24h" ? "Today" : activeRange === "7d" ? "the last 7 days" : "the last 30 days",
  );
  const modelDescription = $derived(model === "all" ? "all models" : model);
  const avgCost = $derived(money(totals.spend / Math.max(totals.requests, 1), true));
  const avgLatency = $derived(duration(totals.timedRequests > 0 ? totals.responseTimeMs / totals.timedRequests : 0));
  const successRateHint = $derived.by(() => {
    const completed = totals.successful + totals.failed;
    return completed > 0 ? `success rate ${((totals.successful / completed) * 100).toFixed(2)}%` : "";
  });

  const handleModelChange = (event: Event) => onModelChange((event.currentTarget as HTMLSelectElement).value);
</script>

{#snippet statCard(index: number, label: string, value: string, subline: string, values: number[], color: string, fill: boolean)}
  <div class="stagger-in relative min-w-0 overflow-hidden px-3 py-2.5 sm:px-4 sm:py-3" style={`--stagger:${index}`}>
    <p class="text-px10 font-medium text-zinc-400">{label}</p>
    <div class="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span class="tabular text-px19 font-semibold leading-none tracking-[-.04em] text-zinc-100 sm:text-px21">{value}</span>
    </div>
    {#if subline}<p class="mt-1 text-px9 text-zinc-500">{subline}</p>{/if}
    {#if values.length > 1}
      <div class="mt-2 h-[22px] opacity-90 sm:h-[27px]"><Sparkline {values} {color} {fill} /></div>
    {/if}
  </div>
{/snippet}

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 flex flex-col gap-2.5 rounded-lg border divider bg-elevated px-2.5 py-2 sm:mb-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-3 sm:py-2.5">
    <div class="flex min-w-0 items-center gap-2">
      <h2 class="text-px11 font-medium text-zinc-200">Usage overview</h2>
      {#if loading && usageState === "ready"}<span class="text-px9 text-zinc-500">Refreshing…</span>{/if}
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative">
        <Layers3 size={11} class="pointer-events-none absolute left-2.5 top-[9px] z-10 text-zinc-500" />
        <select aria-label="Filter model" class="select h-[30px] w-[150px] pl-7 text-px10" value={model} onchange={handleModelChange}>
          <option value="all">All models</option>
          {#each sortedModels as item (item.id)}<option value={item.name}>{item.name}</option>{/each}
        </select>
      </div>
      <RangeSelect
        range={activeRange}
        {onRangeChange}
        options={["24h", "7d", "30d"]}
        labels={{ "24h": "Today" }}
      />
    </div>
  </section>

  {#if usageState === "loading"}
    <section class="stagger-in panel mb-2.5 grid grid-cols-2 overflow-hidden sm:mb-3 lg:grid-cols-4" aria-label="Loading usage summary">
      {#each [0, 1, 2, 3] as index (index)}
        <div class={`px-3 py-2.5 sm:px-4 sm:py-3 ${index === 0 ? "border-b border-r divider lg:border-b-0" : index === 1 ? "border-b divider lg:border-b-0 lg:border-r" : index === 2 ? "border-r divider" : ""}`}>
          <div class="skeleton h-2.5 w-20"></div>
          <div class="skeleton mt-3 h-5 w-28"></div>
          <div class="skeleton mt-3 h-[22px] w-full sm:h-[27px]"></div>
        </div>
      {/each}
    </section>
    <section class="stagger-in panel overflow-hidden" style="--stagger:2" aria-label="Loading usage chart">
      <div class="flex min-h-10 items-center justify-between gap-2 px-3 py-2 sm:px-4">
        <div class="skeleton h-3 w-28"></div>
        <div class="skeleton h-7 w-48"></div>
      </div>
      <div class="p-3 sm:p-4"><div class="skeleton h-[232px] w-full"></div></div>
    </section>
  {:else if usageState === "error"}
    <section class="stagger-in panel">
      <div class="flex min-h-56 flex-col items-center justify-center gap-3 px-6 text-center">
        <div class="grid h-9 w-9 place-items-center rounded-lg border divider bg-white/[.02] text-zinc-500">
          <AlertTriangle size={17} />
        </div>
        <div>
          <h3 class="text-px12 font-medium text-zinc-200">Could not load usage data</h3>
          <p class="muted mt-1 max-w-sm text-px11 leading-relaxed">The daily activity request failed. Check the connection and try again.</p>
        </div>
        <button type="button" class="btn btn-sm" onclick={onRetry} disabled={loading}>
          {#if loading}<Loader2 size={11} class="animate-spin" />Retrying…{:else}<RefreshCw size={11} />Retry{/if}
        </button>
      </div>
    </section>
  {:else if usageState === "empty"}
    <section class="stagger-in panel">
      <EmptyState
        icon={Layers3}
        title="No usage in this range"
        description={`No usage recorded for ${modelDescription} in ${rangeDescription}. Try another model or date range.`}
      />
    </section>
  {:else}
    <section class="stagger-in panel mb-2.5 grid grid-cols-2 overflow-hidden sm:mb-3 lg:grid-cols-4" style="--stagger:1">
      <div class="border-b border-r divider lg:border-b-0">
        {@render statCard(0, "Spend", money(totals.spend), "", daily.map((day) => day.metrics.spend), "var(--chart-spark)", true)}
      </div>
      <div class="border-b divider lg:border-b-0 lg:border-r">
        {@render statCard(1, "Total requests", compactNumber(totals.requests), `${compactNumber(totals.successful)} ok · ${compactNumber(totals.failed)} failed`, daily.map((day) => day.metrics.requests), "var(--chart-spark)", false)}
      </div>
      <div class="border-r divider">
        {@render statCard(2, "Total tokens", compactNumber(totals.tokens), `${compactNumber(totals.cacheReadTokens)} cache read`, daily.map((day) => day.metrics.tokens), "var(--chart-muted)", false)}
      </div>
      <div class="stagger-in relative min-w-0 overflow-hidden px-3 py-2.5 sm:px-4 sm:py-3" style="--stagger:3">
        <p class="text-px10 font-medium text-zinc-400">Avg cost / request</p>
        <div class="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span class="tabular text-px19 font-semibold leading-none tracking-[-.04em] text-zinc-100 sm:text-px21">{avgCost}</span>
        </div>
        <p class="mt-1 text-px9 text-zinc-500">Avg latency <span class="tabular text-zinc-300">{avgLatency}</span></p>
        {#if successRateHint}<p class="mt-1 text-px9 text-zinc-500">{successRateHint}</p>{/if}
      </div>
    </section>

    <div class="mb-2.5 sm:mb-3">
      <UsageBreakdownChart data={chartData} />
    </div>

    {#if showProviderPanel || showKeysPanel}
      <section class={`grid gap-2.5 sm:gap-3 ${showProviderPanel && showKeysPanel ? "lg:grid-cols-[1.2fr_1fr]" : ""}`}>
        {#if showProviderPanel}
          <div class="stagger-in panel min-w-0 overflow-hidden" style="--stagger:3">
            <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
              <h3 class="text-px10 font-medium text-zinc-300">Spend by provider</h3>
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <label class="flex items-center gap-1.5 text-px9 text-zinc-500">
                  <input type="checkbox" class="accent-violet-500" bind:checked={showUnknown} />
                  Show unknown
                </label>
                <label class="flex items-center gap-1.5 text-px9 text-zinc-500">
                  <input type="checkbox" class="accent-violet-500" bind:checked={showZeroSpend} />
                  Show zero spend
                </label>
              </div>
            </div>
            {#if providerRows.length}
              <div class="table-wrap">
                <table class="data-table min-w-[620px]">
                  <thead>
                    <tr><th>Provider</th><th>Spend</th><th>Requests</th><th>Successful</th><th>Failed</th><th>Tokens</th></tr>
                  </thead>
                  <tbody>
                    {#each providerRows as row (row.name)}
                      <tr>
                        <td>
                          <div class="min-w-[120px]">
                            <p class="text-px10 text-zinc-300">{row.name}</p>
                            {#if visibleProviderSpend > 0}
                              <div class="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800/70">
                                <div class="h-full rounded-full bg-violet-500/75" style={`width:${Math.max(0, Math.min(100, (row.metrics.spend / visibleProviderSpend) * 100))}%`}></div>
                              </div>
                            {/if}
                          </div>
                        </td>
                        <td class="text-px10 text-zinc-300">{money(row.metrics.spend, true)}</td>
                        <td class="text-px10 text-zinc-300">{row.metrics.requests.toLocaleString()}</td>
                        <td class="text-px10 text-zinc-300">{row.metrics.successful.toLocaleString()}</td>
                        <td class="text-px10 text-zinc-300">{row.metrics.failed.toLocaleString()}</td>
                        <td class="text-px10 text-zinc-400">{compactNumber(row.metrics.tokens, 1)}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {:else}
              <p class="muted border-t divider px-3 py-4 text-px10 sm:px-4">No provider usage data</p>
            {/if}
          </div>
        {/if}

        {#if showKeysPanel}
          <div class="stagger-in panel min-w-0 overflow-hidden" style="--stagger:4">
            <div class="flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
              <h3 class="text-px10 font-medium text-zinc-300">Top virtual keys</h3>
              <span class="text-px9 text-zinc-500">Top {topKeyRows.length}</span>
            </div>
            <div class="table-wrap">
              <table class="data-table min-w-[480px]">
                <thead>
                  <tr><th>Key</th><th>Spend</th><th>Requests</th><th>Successful</th><th>Failed</th></tr>
                </thead>
                <tbody>
                  {#each topKeyRows as row (row.name)}
                    <tr>
                      <td class="max-w-[220px] truncate text-px10 text-zinc-300">{row.keyAlias || maskKeyId(row.name)}</td>
                      <td class="text-px10 text-zinc-300">{money(row.metrics.spend, true)}</td>
                      <td class="text-px10 text-zinc-300">{row.metrics.requests.toLocaleString()}</td>
                      <td class="text-px10 text-zinc-300">{row.metrics.successful.toLocaleString()}</td>
                      <td class="text-px10 text-zinc-300">{row.metrics.failed.toLocaleString()}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </div>
        {/if}
      </section>
    {/if}
  {/if}

  <OverviewLogs
    data={data}
    config={config}
    range={logsRange}
    onRangeChange={onLogsRangeChange}
    onSelectLog={onSelectLog}
    onViewAll={() => onNavigate("logs")}
  />
</div>

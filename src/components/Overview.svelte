<script lang="ts">
  import {
    AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Layers3, Loader2, RefreshCw,
  } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData, PageKey, RangeKey, RequestLog } from "../types";
  import {
    filterDailyRange, filterPreviousDailyRange, rollupBreakdown, summarize, summarizeDailyMetrics,
  } from "../lib/analytics";
  import { compactNumber, duration, money, percentChange } from "../lib/format";
  import { fetchUsageBuckets } from "../lib/litellm";
  import {
    bucketQueryKey, bucketSpecForRange, bucketStateFromResponse, overviewUsageState, resolveOverviewSeries,
    selectBucketState, toDailyPoints, topModelsByRequests, type BucketSeriesState,
  } from "../lib/overview";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import OverviewLogs from "./OverviewLogs.svelte";
  import RangeSelect from "./RangeSelect.svelte";
  import Sparkline from "./Sparkline.svelte";
  import SuccessRateChart from "./SuccessRateChart.svelte";
  import TopModelsChart from "./TopModelsChart.svelte";
  import TrafficChart from "./TrafficChart.svelte";

  let {
    data,
    loading = false,
    logs,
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
    logs: RequestLog[];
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

  let bucketState = $state<BucketSeriesState | null>(null);
  let bucketTruncated = $state(false);
  let bucketRequestFailed = $state(false);
  let bucketRetryToken = $state(0);
  let lastConsumedBucketRetry = 0;
  let bucketRequestSeq = 0;

  const activeRange = $derived(range === "12h" ? "24h" : range);
  const bucketSpec = $derived(bucketSpecForRange(activeRange));
  const bucketQuery = $derived(
    bucketSpec ? bucketQueryKey({ ...bucketSpec, model: model === "all" ? undefined : model }) : "",
  );
  const activeBucket = $derived(selectBucketState(bucketState, bucketQuery));
  const sortedModels = $derived([...data.models].sort((a, b) => a.name.localeCompare(b.name)));
  const allDaily = $derived(data.daily ?? []);
  const modelPoints = $derived(data.dailyByModel?.[model] ?? []);
  const aggregateDaily = $derived(filterDailyRange(allDaily, activeRange));
  const modelDaily = $derived(filterDailyRange(modelPoints, activeRange));
  const daily = $derived(model === "all" ? aggregateDaily : modelDaily);
  const previousDaily = $derived(
    model === "all" ? filterPreviousDailyRange(allDaily, activeRange) : filterPreviousDailyRange(modelPoints, activeRange),
  );
  const series = $derived(toDailyPoints(daily));
  const previousSeries = $derived(toDailyPoints(previousDaily));
  const current = $derived(summarizeDailyMetrics(daily));
  const previous = $derived(summarizeDailyMetrics(previousDaily));
  const errorRate = $derived(current.requests ? (current.failed / current.requests) * 100 : 0);
  const previousErrorRate = $derived(previous.requests ? (previous.failed / previous.requests) * 100 : 0);
  const dailyFailed = $derived(data.partialErrors.some((item) => item.startsWith("Daily activity:")));
  const usageState = $derived(overviewUsageState({ loading, dailyFailed, dayCount: daily.length }));
  const chartSeries = $derived(resolveOverviewSeries({
    daily: series,
    buckets: activeBucket.points,
    bucketComplete: activeBucket.complete,
  }));
  const usingBuckets = $derived(chartSeries !== series);
  const chartPreviousSeries = $derived(usingBuckets ? [] : previousSeries);
  const bucketModeLabel = $derived(bucketSpec?.bucketMinutes === 60 ? "Hourly (UTC)" : "6-hour (UTC)");
  const bucketUnavailableLabel = $derived(bucketSpec?.bucketMinutes === 60 ? "Hourly unavailable" : "6-hour unavailable");
  const errorSpark = $derived(chartSeries.map((point) => (point.requests ? (point.failed / point.requests) * 100 : 0)));
  const topModels = $derived(topModelsByRequests({ daily: aggregateDaily, model, totals: current, limit: 6 }));
  const modelDescription = $derived(model === "all" ? "all models" : model);
  const rangeDescription = $derived(
    activeRange === "24h" ? "Today" : activeRange === "7d" ? "the last 7 days" : "the last 30 days",
  );

  const providerCosts = $derived.by(() => {
    if (model !== "all") return [];
    return rollupBreakdown(aggregateDaily, "providers")
      .filter((row) => row.name.toLowerCase() !== "unknown" && row.metrics.spend > 0)
      .sort((a, b) => b.metrics.spend - a.metrics.spend)
      .slice(0, 5)
      .map((row) => ({ name: row.name, cost: row.metrics.spend }));
  });
  const maxProviderCost = $derived(Math.max(...providerCosts.map((item) => item.cost), 1));
  const logStats = $derived(summarize(logs));
  const showProviderPanel = $derived(providerCosts.length > 0);
  const showLatencyPanel = $derived(logs.length > 0);

  $effect(() => {
    const spec = bucketSpec;
    const queryModel = model === "all" ? undefined : model;
    const queryKey = spec ? bucketQueryKey({ ...spec, model: queryModel }) : "";
    const generatedAt = data.generatedAt;
    const state = usageState;
    const retry = bucketRetryToken;
    const manualRetry = retry > lastConsumedBucketRetry;
    if (manualRetry) lastConsumedBucketRetry = retry;
    const seq = ++bucketRequestSeq;
    if (!spec || state !== "ready") {
      bucketState = null;
      bucketTruncated = false;
      bucketRequestFailed = false;
      return;
    }
    bucketState = null;
    bucketRequestFailed = false;
    fetchUsageBuckets(config, {
      start: spec.start,
      end: spec.end,
      bucketMinutes: spec.bucketMinutes,
      model: queryModel,
      refresh: manualRetry,
    })
      .then((response) => {
        if (seq !== bucketRequestSeq) return;
        bucketState = bucketStateFromResponse(queryKey, response);
        bucketTruncated = response.truncated;
      })
      .catch(() => {
        if (seq !== bucketRequestSeq) return;
        bucketState = { key: queryKey, points: [], complete: false };
        bucketTruncated = false;
        bucketRequestFailed = true;
      });
  });

  const handleModelChange = (event: Event) => onModelChange((event.currentTarget as HTMLSelectElement).value);
</script>

{#snippet kpiCard(index: number, label: string, value: string, delta: number, values: number[], color: string, inverse: boolean)}
  {const positive = $derived(inverse ? delta <= 0 : delta >= 0)}
  <div class="stagger-in relative min-w-0 overflow-hidden px-3 py-2.5 sm:px-4 sm:py-3" style={`--stagger:${index}`}>
    <p class="text-px10 font-medium text-zinc-400">{label}</p>
    <div class="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span class="tabular text-px19 font-semibold leading-none tracking-[-.04em] text-zinc-100 sm:text-px21">{value}</span>
      <span class={`flex items-center gap-0.5 text-px9 ${positive ? "text-emerald-400" : "text-red-400"}`}>
        {#if delta >= 0}<ArrowUpRight size={9} />{:else}<ArrowDownRight size={9} />{/if}{Math.abs(delta).toFixed(1)}%
      </span>
    </div>
    {#if values.length > 1}
      <div class="mt-2 h-[22px] opacity-90 sm:h-[27px]"><Sparkline {values} {color} fill={index === 0} /></div>
    {/if}
  </div>
{/snippet}

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 flex flex-col gap-2.5 rounded-lg border divider bg-elevated px-2.5 py-2 sm:mb-3 sm:flex-row sm:items-center sm:gap-3 sm:px-3 sm:py-2.5">
    <div class="flex min-w-0 flex-1 items-center gap-2">
      {#if usageState === "ready"}
        {#if errorRate > 2.5}
          <AlertTriangle size={13} class="flex-none text-red-400" />
          <p class="truncate text-px10 text-zinc-400">
            <span class="font-medium text-zinc-200">{errorRate.toFixed(2)}%</span> of requests failed in this period
          </p>
        {:else}
          <CheckCircle2 size={13} class="flex-none text-emerald-400" />
          <p class="truncate text-px10 text-zinc-400">
            <span class="font-medium text-zinc-200">Gateway is stable</span> · error rate is within threshold
          </p>
        {/if}
      {:else}
        <Layers3 size={13} class="flex-none text-zinc-500" />
        <p class="truncate text-px10 text-zinc-400">
          {usageState === "loading" ? "Loading usage…" : usageState === "error" ? "Usage unavailable" : "No usage recorded in this range"}
        </p>
      {/if}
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
    <section class="stagger-in panel mt-2.5 overflow-hidden sm:mt-3" style="--stagger:3" aria-label="Loading top models">
      <div class="flex min-h-10 items-center justify-between gap-2 px-3 py-2 sm:px-4">
        <div class="skeleton h-3 w-36"></div>
        <div class="skeleton h-3 w-28"></div>
      </div>
      <div class="space-y-2 px-3 pb-3 sm:px-4 sm:pb-4">
        {#each [0, 1, 2, 3, 4] as index (index)}
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <div class="skeleton h-2.5 w-32"></div>
              <div class="skeleton h-2.5 w-16"></div>
            </div>
            <div class="skeleton h-1.5 w-full"></div>
          </div>
        {/each}
      </div>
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
      <div class="border-b border-r divider lg:border-b-0">{@render kpiCard(0, "Requests", compactNumber(current.requests), percentChange(current.requests, previous.requests), series.map((point) => point.requests), "var(--chart-spark)", false)}</div>
      <div class="border-b divider lg:border-b-0 lg:border-r">{@render kpiCard(1, "Error rate", `${errorRate.toFixed(2)}%`, percentChange(errorRate, previousErrorRate), errorSpark, "var(--chart-muted)", true)}</div>
      <div class="border-r divider">{@render kpiCard(2, "Spend", money(current.spend), percentChange(current.spend, previous.spend), series.map((point) => point.spend), "var(--chart-muted)", true)}</div>
      <div>{@render kpiCard(3, "Tokens", compactNumber(current.tokens), percentChange(current.tokens, previous.tokens), series.map((point) => point.totalTokens), "var(--chart-muted)", false)}</div>
    </section>

    <section class="mb-2.5 grid gap-2.5 sm:mb-3 sm:gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(290px,.9fr)]">
      <div class="stagger-in panel min-w-0 overflow-hidden" style="--stagger:2">
        <div class="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 sm:px-4">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-px10 font-medium text-zinc-300">Request volume</h3>
            {#if usingBuckets}
              <span class="rounded border divider px-1.5 py-0.5 text-px9 text-zinc-500">{bucketModeLabel}</span>
            {:else if bucketRequestFailed}
              <span class="flex items-center gap-1 text-px9 text-zinc-500">
                {bucketUnavailableLabel}
                <button type="button" class="underline decoration-dotted underline-offset-2 hover:text-zinc-300" onclick={() => (bucketRetryToken += 1)}>Retry</button>
              </span>
            {/if}
          </div>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:linear-gradient(to top, var(--chart-hit-low), var(--chart-hit-high))"></span>Success</span>
            <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:var(--chart-failed)"></span>Failed</span>
            {#if !usingBuckets}
              <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:var(--chart-volume-prev)"></span>Period before</span>
            {/if}
          </div>
        </div>
        <div class="px-1 pb-1"><TrafficChart data={chartSeries} previous={chartPreviousSeries} mode="status" /></div>
      </div>
      <div class="stagger-in panel min-w-0 overflow-hidden" style="--stagger:3">
        <div class="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 sm:px-4">
          <div class="flex items-center gap-1.5">
            <h3 class="text-px10 font-medium text-zinc-300">Success rate</h3>
            <InfoTooltip text="Share of requests that completed successfully in each period." />
          </div>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:var(--chart-success-rate)"></span>Success rate</span>
            <span class="tabular text-px10 text-zinc-300">{(100 - errorRate).toFixed(2)}%</span>
          </div>
        </div>
        <div class="px-1 pb-1"><SuccessRateChart data={chartSeries} /></div>
      </div>
    </section>

    {#if topModels.length > 0}
      <TopModelsChart rows={topModels} onSelectModel={onModelChange} />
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

  {#if usageState === "ready" && (showProviderPanel || showLatencyPanel)}
    <section class={`grid gap-2.5 sm:gap-3 ${showProviderPanel && showLatencyPanel ? "lg:grid-cols-[1.2fr_1fr]" : ""}`}>
      {#if showProviderPanel}
        <div class="stagger-in panel p-3 sm:p-4" style="--stagger:6">
          <div class="mb-3 flex items-center justify-between sm:mb-4">
            <div class="flex items-center gap-1.5"><h3 class="text-px11 font-medium">Spend by provider</h3><InfoTooltip text="Calculated from the daily provider breakdown." /></div>
            <span class="text-px10 text-zinc-400">{money(current.spend, true)}</span>
          </div>
          <div class="space-y-2.5 sm:space-y-3">
            {#each providerCosts as item (item.name)}
              <div class="grid grid-cols-[80px_1fr_54px] items-center gap-2.5 sm:grid-cols-[90px_1fr_60px] sm:gap-3">
                <span class="truncate text-px10 text-zinc-400">{item.name}</span>
                <div class="h-1.5 overflow-hidden rounded-full bg-zinc-800/70"><div class="h-full rounded-full bg-violet-500/75" style={`width:${item.cost / maxProviderCost * 100}%`}></div></div>
                <span class="tabular text-right text-px9 text-zinc-400">{money(item.cost, true)}</span>
              </div>
            {/each}
          </div>
        </div>
      {/if}
      {#if showLatencyPanel}
        <div class="stagger-in panel grid grid-cols-3 p-3 sm:p-4" style="--stagger:7">
          {#each [["P50 latency", duration(logStats.p50), "Median recent loaded request"], ["P99 latency", duration(logStats.p99), "Tail recent loaded request"], ["Cache hit rate", `${logStats.cacheRate.toFixed(1)}%`, "Of recent loaded requests"]] as [label, value, hint], index (label)}
            <div class={`min-w-0 px-2 sm:px-3 ${index ? "border-l divider" : ""}`}>
              <p class="flex min-w-0 items-center gap-1.5 text-px9 text-zinc-500">
                <span class="truncate">{label}</span>
                <InfoTooltip text={hint} />
              </p>
              <p class="tabular mt-2 truncate text-px14 font-medium tracking-tight text-zinc-200 sm:text-px16">{value}</p>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
</div>

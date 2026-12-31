<script lang="ts">
  import {
    AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight,
    CheckCircle2, Download, Layers3, Loader2,
  } from "@lucide/svelte";
  import type { DashboardData, PageKey, RangeKey, RequestLog } from "../types";
  import {
    dailyFromLogs, hourlyFromLogs, modelStatistics, needsRangeLogs, pointsForRange,
    projectStatistics, rangeDays, summarize, summarizePoints,
  } from "../lib/analytics";
  import { compactNumber, downloadFile, duration, money, percentChange, relativeTime, timeLabel } from "../lib/format";
  import RangeSelect from "./RangeSelect.svelte";
  import LatencyChart from "./LatencyChart.svelte";
  import SuccessRateChart from "./SuccessRateChart.svelte";
  import MiniBars from "./MiniBars.svelte";
  import Sparkline from "./Sparkline.svelte";
  import TrafficChart from "./TrafficChart.svelte";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import LogStatusBadge from "./LogStatusBadge.svelte";
  import ProviderMark from "./ProviderMark.svelte";

  let {
    data,
    logs,
    previousLogs,
    recentLogs,
    logsLoading,
    recentLogsLoading,
    logsError,
    logsTruncated,
    onRetryLogs,
    range,
    onRangeChange,
    model,
    onModelChange,
    project,
    onProjectChange,
    onSelectLog,
    onNavigate,
  }: {
    data: DashboardData;
    logs: RequestLog[];
    previousLogs: RequestLog[];
    recentLogs: RequestLog[];
    logsLoading: boolean;
    recentLogsLoading: boolean;
    logsError: string;
    logsTruncated: boolean;
    onRetryLogs: () => void;
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    model: string;
    onModelChange: (model: string) => void;
    project: string;
    onProjectChange: (project: string) => void;
    onSelectLog: (log: RequestLog) => void;
    onNavigate: (page: PageKey) => void;
  } = $props();

  let tab = $state<"projects" | "errors" | "expensive" | "models">("projects");
  const tableTabs: [id: "projects" | "errors" | "expensive" | "models", label: string][] = [
    ["projects", "Projects"], ["errors", "Recent errors"], ["expensive", "Most expensive"], ["models", "Top models"],
  ];

  const days = $derived(rangeDays(range));
  const filtered = $derived(model !== "all" || project !== "all");
  const modelDaily = $derived(model !== "all" && project === "all" ? data.dailyByModel?.[model] : undefined);
  const hasAggregateSeries = $derived(range !== "12h" && range !== "24h" && ((!filtered && Boolean(data.daily)) || Boolean(modelDaily)));
  const rangeLogsRequired = $derived(needsRangeLogs("overview", range, project) || (model !== "all" && !modelDaily));
  const tableLogs = $derived(rangeLogsRequired ? logs : recentLogs);
  const tableLoading = $derived(rangeLogsRequired ? logsLoading : recentLogsLoading);
  const tableError = $derived(rangeLogsRequired ? logsError : "");
  const chartLoading = $derived(logsLoading && rangeLogsRequired);
  const chartError = $derived(rangeLogsRequired ? logsError : "");
  const sortedModels = $derived([...data.models].sort((a, b) => a.name.localeCompare(b.name)));

  const series = $derived.by(() => {
    if (range === "12h") return hourlyFromLogs(logs, Date.now(), 12);
    if (range === "24h") return hourlyFromLogs(logs);
    if (!filtered && data.daily && data.daily.length >= days) return pointsForRange(data.daily, range);
    if (modelDaily && modelDaily.length >= days) return pointsForRange(modelDaily, range);
    return dailyFromLogs(logs, days);
  });

  const previousSeries = $derived.by(() => {
    if (range === "12h") return hourlyFromLogs(previousLogs, Date.now() - 12 * 3600000, 12);
    if (range === "24h") return hourlyFromLogs(previousLogs, Date.now() - 86400000);
    if (!filtered && data.daily && data.daily.length >= days * 2) return pointsForRange(data.daily, range, true);
    if (modelDaily && modelDaily.length >= days * 2) return pointsForRange(modelDaily, range, true);
    return dailyFromLogs(previousLogs, days, Date.now() - days * 86400000);
  });

  const logStats = $derived(summarize(tableLogs));
  const current = $derived(hasAggregateSeries ? summarizePoints(series) : logStats);
  const previous = $derived(hasAggregateSeries ? summarizePoints(previousSeries) : summarize(previousLogs));
  const projects = $derived(projectStatistics(tableLogs));
  const previousProjects = $derived(projectStatistics(rangeLogsRequired ? previousLogs : []));
  const models = $derived(modelStatistics(data.models, tableLogs));
  const errors = $derived(tableLogs.filter((log) => log.status === "error").sort((a, b) => b.timestamp.localeCompare(a.timestamp)));
  const expensive = $derived([...tableLogs].sort((a, b) => b.cost - a.cost));

  const incident = $derived([...projects].sort((a, b) => b.errorRate - a.errorRate)[0]);
  const oldIncident = $derived(incident ? previousProjects.find((item) => item.name === incident.name) : undefined);
  const incidentDelta = $derived(incident && oldIncident ? incident.errorRate - oldIncident.errorRate : incident?.errorRate || 0);

  const providerCosts = $derived.by(() => {
    const map = new Map<string, number>();
    tableLogs.forEach((log) => map.set(log.provider, (map.get(log.provider) || 0) + log.cost));
    return [...map.entries()].map(([name, cost]) => ({ name, cost })).sort((a, b) => b.cost - a.cost).slice(0, 5);
  });
  const maxProviderCost = $derived(Math.max(...providerCosts.map((item) => item.cost), 1));
  const errorSpark = $derived(series.map((point) => (point.requests ? (point.failed / point.requests) * 100 : 0)));

  const handleModelChange = (event: Event) => onModelChange((event.currentTarget as HTMLSelectElement).value);

  const exportCsv = () => {
    const header = ["request_id", "timestamp", "model", "project", "status", "http_status", "prompt_tokens", "completion_tokens", "total_tokens", "spend_usd", "latency_ms", "key_alias"];
    const escape = (value: string | number) => {
      const raw = String(value);
      const safe = typeof value === "string" && /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = tableLogs.map((log) =>
      [log.requestId, log.timestamp, log.model, log.project, log.status, log.httpStatus, log.promptTokens, log.completionTokens, log.totalTokens, log.cost, log.latencyMs, log.keyAlias]
        .map(escape)
        .join(","),
    );
    downloadFile(`litellm-${range}-${new Date().toISOString().slice(0, 10)}.csv`, [header.join(","), ...rows].join("\n"), "text/csv;charset=utf-8");
  };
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
    <div class="mt-2 h-[22px] opacity-90 sm:h-[27px]"><Sparkline {values} {color} fill={index === 0} /></div>

  </div>
{/snippet}

{#snippet logTable(rows: RequestLog[], empty: string)}
  {#if !rows.length}
    <EmptyState icon={CheckCircle2} title="Nothing to inspect" description={empty} />
  {:else}
    <div class="table-wrap">
      <table class="data-table min-w-[850px]">
        <thead>
          <tr><th>Time</th><th>Request ID</th><th>Model</th><th>Project</th><th>Status</th><th>Tokens</th><th>Latency</th><th class="text-right">Spend</th></tr>
        </thead>
        <tbody>
          {#each rows as log (log.id)}
            <tr class="cursor-pointer" onclick={() => onSelectLog(log)}>
              <td class="text-px10 text-zinc-500">{timeLabel(log.timestamp)}</td>
              <td class="max-w-[150px] truncate font-mono text-px9 text-zinc-400">{log.requestId}</td>
              <td class="text-px10 text-zinc-300">{log.model}</td>
              <td class="text-px10 text-zinc-400">{log.project}</td>
              <td>
                <LogStatusBadge {log} />
              </td>
              <td class="text-px10 text-zinc-400">{compactNumber(log.totalTokens, 1)}</td>
              <td class="text-px10 text-zinc-400">{duration(log.latencyMs)}</td>
              <td class="text-right text-px10 text-zinc-300">{money(log.cost, true)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
{/snippet}

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 flex flex-col gap-2.5 rounded-lg border divider bg-elevated px-2.5 py-2 sm:mb-3 sm:flex-row sm:items-center sm:gap-3 sm:px-3 sm:py-2.5">
    <button onclick={() => (tab = "errors")} class="flex min-w-0 flex-1 items-center gap-2 text-left">
      {#if incident && incidentDelta > 1}
        <AlertTriangle size={13} class="flex-none text-red-400" />
      {:else}
        <CheckCircle2 size={13} class="flex-none text-emerald-400" />
      {/if}
      <p class="truncate text-px10 text-zinc-400">
        {#if incident && incidentDelta > 1}
          <span class="font-medium text-zinc-200">{incident.name}</span> pushed errors to <span class="text-red-300">{incident.errorRate.toFixed(2)}%</span> in this period
        {:else}
          <span class="font-medium text-zinc-200">Gateway is stable</span> · no project crossed the error anomaly threshold
        {/if}
      </p>
    </button>
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative">
        <Layers3 size={11} class="pointer-events-none absolute left-2.5 top-[9px] z-10 text-zinc-500" />
        <select aria-label="Filter model" class="select h-[30px] w-[150px] pl-7 text-px10" value={model} onchange={handleModelChange}>
          <option value="all">All models</option>
          {#each sortedModels as item (item.id)}<option value={item.name}>{item.name}</option>{/each}
        </select>
      </div>
      <RangeSelect {range} {onRangeChange} />
      {#if project !== "all"}
        <button class="badge text-violet-300" onclick={() => onProjectChange("all")}>{project}<span>×</span></button>
      {/if}
      <button class="btn btn-icon btn-sm" onclick={exportCsv} title="Export current logs as CSV" aria-label="Export CSV"><Download size={12} /></button>
    </div>
  </section>

  <section class="stagger-in panel mb-2.5 grid grid-cols-2 overflow-hidden sm:mb-3 lg:grid-cols-4" style="--stagger:1">
    <div class="border-b border-r divider lg:border-b-0">{@render kpiCard(0, "Requests", compactNumber(current.requests), percentChange(current.requests, previous.requests), series.map((point) => point.requests), "var(--chart-spark)", false)}</div>
    <div class="border-b divider lg:border-b-0 lg:border-r">{@render kpiCard(1, "Error rate", `${current.errorRate.toFixed(2)}%`, percentChange(current.errorRate, previous.errorRate), errorSpark, "var(--chart-muted)", true)}</div>
    <div class="border-r divider">{@render kpiCard(2, "Spend", money(current.spend), percentChange(current.spend, previous.spend), series.map((point) => point.spend), "var(--chart-muted)", true)}</div>
    <div>{@render kpiCard(3, "Tokens", compactNumber(current.tokens), percentChange(current.tokens, previous.tokens), series.map((point) => point.totalTokens), "var(--chart-muted)", false)}</div>
  </section>

  <section class="mb-2.5 grid gap-2.5 sm:mb-3 sm:gap-3 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.9fr)_minmax(250px,.85fr)_minmax(250px,.85fr)]">
    <div class="stagger-in panel min-w-0 overflow-hidden lg:col-span-2 xl:col-span-1" style="--stagger:2">
      <div class="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 sm:px-4">
        <h3 class="text-px10 font-medium text-zinc-300">Request volume</h3>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:linear-gradient(to top, var(--chart-hit-low), var(--chart-hit-high))"></span>Cache hit</span>
          <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:linear-gradient(to top, var(--chart-miss-low), var(--chart-miss-high))"></span>Cache miss</span>
          <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:var(--chart-volume-prev)"></span>Period before</span>
        </div>
      </div>
      {#if chartLoading}
        <div class="flex h-[232px] items-center justify-center gap-2 text-px10 text-zinc-500"><Loader2 size={12} class="animate-spin" />Loading request logs…</div>
      {:else if chartError}
        <div class="flex h-[232px] flex-col items-center justify-center gap-2 text-px10 text-zinc-500"><p>Could not load request logs: {chartError}</p><button class="btn btn-sm" onclick={onRetryLogs}>Retry</button></div>
      {:else}
        <div class="px-1 pb-1"><TrafficChart data={series} previous={previousSeries} /></div>
      {/if}
    </div>
    <div class="stagger-in panel min-w-0 overflow-hidden" style="--stagger:3">
      <div class="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 sm:px-4">
        <div class="flex items-center gap-1.5">
          <h3 class="text-px10 font-medium text-zinc-300">Success rate</h3>
          <InfoTooltip text="Share of requests that completed successfully in each period." />
        </div>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:var(--chart-success-rate)"></span>Success rate</span>
          <span class="tabular text-px10 text-zinc-300">{(100 - current.errorRate).toFixed(2)}%</span>
        </div>
      </div>
      {#if chartLoading}
        <div class="flex h-[232px] items-center justify-center gap-2 text-px10 text-zinc-500"><Loader2 size={12} class="animate-spin" />Loading request logs…</div>
      {:else if chartError}
        <div class="flex h-[232px] flex-col items-center justify-center gap-2 text-px10 text-zinc-500"><p>Could not load request logs: {chartError}</p><button class="btn btn-sm" onclick={onRetryLogs}>Retry</button></div>
      {:else}
        <div class="px-1 pb-1"><SuccessRateChart data={series} /></div>
      {/if}
    </div>
    <div class="stagger-in panel min-w-0 overflow-hidden" style="--stagger:4">
      <div class="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 sm:px-4">
        <h3 class="text-px10 font-medium text-zinc-300">Latency</h3>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:var(--chart-latency-low)"></span>P50</span>
          <span class="flex items-center gap-1.5 text-px9 text-zinc-500"><span class="h-[7px] w-[7px] rounded-[2px]" style="background:linear-gradient(to top, var(--chart-latency-low), var(--chart-latency-mid), var(--chart-latency-high))"></span>P99 (low → high latency)</span>
        </div>
      </div>
      {#if chartLoading}
        <div class="flex h-[232px] items-center justify-center gap-2 text-px10 text-zinc-500"><Loader2 size={12} class="animate-spin" />Loading request logs…</div>
      {:else if chartError}
        <div class="flex h-[232px] flex-col items-center justify-center gap-2 text-px10 text-zinc-500"><p>Could not load request logs: {chartError}</p><button class="btn btn-sm" onclick={onRetryLogs}>Retry</button></div>
      {:else}
        <div class="px-1 pb-1"><LatencyChart data={series} /></div>
      {/if}
    </div>
  </section>

  <section class="stagger-in panel mb-2.5 overflow-hidden sm:mb-3" style="--stagger:5">
    <div class="flex min-w-0 items-center justify-between gap-2 border-b divider px-2.5 py-2 sm:px-3">
      <div class="segmented min-w-0 flex-1">
        {#each tableTabs as [id, label] (id)}
          <button class={`segment text-px10 ${tab === id ? "active" : ""}`} onclick={() => (tab = id)}>
            {label}
            {#if id === "errors" && errors.length > 0}<span class="rounded-full bg-red-400/10 px-1.5 text-px8 text-red-300">{errors.length}</span>{/if}
          </button>
        {/each}
      </div>
      <span class="hidden text-px9 text-zinc-600 sm:inline">{tab === "projects" ? `${projects.length} active projects` : tab === "models" ? `${models.length} model groups` : `${tableLogs.length} loaded requests`}</span>
    </div>
    {#if tableLoading}
      <div class="flex h-40 items-center justify-center gap-2 text-px10 text-zinc-500"><Loader2 size={12} class="animate-spin" />Loading request logs…</div>
    {:else if tableError}
      <div class="flex h-40 flex-col items-center justify-center gap-2 text-px10 text-zinc-500"><p>Could not load request logs: {tableError}</p><button class="btn btn-sm" onclick={onRetryLogs}>Retry</button></div>
    {:else if tab === "projects"}
      {#if projects.length}
        <div class="table-wrap">
          <table class="data-table min-w-[900px]">
            <thead>
              <tr><th>Project</th><th>Environment</th><th>Requests</th><th>Error rate</th><th>P50 / P99</th><th>Spend</th><th>Volume</th><th class="text-right">Last run</th></tr>
            </thead>
            <tbody>
              {#each projects.slice(0, 7) as item (item.name)}
                <tr class="cursor-pointer" onclick={() => onProjectChange(item.name)}>
                  <td>
                    <div class="flex items-center gap-2.5">
                      <span class="grid h-6 w-6 place-items-center rounded-md bg-violet-400/[.08] text-px8 font-semibold text-violet-300">{item.name.split(" ").map((word) => word[0]).join("").slice(0, 2)}</span>
                      <div><p class="text-px105 font-medium text-zinc-200">{item.name}</p><p class="text-px9 text-zinc-600">{item.description}</p></div>
                    </div>
                  </td>
                  <td><span class="badge"><span class={`status-dot ${item.environment === "Production" ? "green" : "amber"}`}></span>{item.environment}</span></td>
                  <td class="text-px105 text-zinc-300">{item.requests.toLocaleString()}</td>
                  <td><span class={`rounded px-1.5 py-0.5 text-px10 ${item.errorRate > 5 ? "bg-red-400/[.07] text-red-300" : item.errorRate > 2.5 ? "bg-amber-400/[.06] text-amber-300" : "text-zinc-300"}`}>{item.errorRate.toFixed(2)}%</span></td>
                  <td class="text-px10 text-zinc-400">{duration(item.p50)} <span class="text-zinc-700">/</span> {duration(item.p99)}</td>
                  <td class="text-px10 text-zinc-300">{money(item.spend, true)}</td>
                  <td><MiniBars values={item.daily} /></td>
                  <td class="text-right text-px10 text-zinc-500">{relativeTime(item.lastRun)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else}
        <EmptyState icon={Layers3} title="No project activity" description="No requests match the current filters. Try another model or date range." />
      {/if}
    {:else if tab === "errors"}
      {@render logTable(errors.slice(0, 8), "No failed requests in this period.")}
    {:else if tab === "expensive"}
      {@render logTable(expensive.slice(0, 8), "No requests match these filters.")}
    {:else if tab === "models"}
      <div class="table-wrap">
        <table class="data-table min-w-[760px]">
          <thead>
            <tr><th>Model</th><th>Provider</th><th>Requests</th><th>Success rate</th><th>Tokens</th><th>Avg. cost</th><th class="text-right">Spend</th></tr>
          </thead>
          <tbody>
            {#each models.slice(0, 8) as item (item.id)}
              <tr>
                <td><div class="flex items-center gap-2"><ProviderMark provider={item.provider} size="sm" /><span class="text-px10 font-medium text-zinc-200">{item.name}</span></div></td>
                <td class="text-px10 text-zinc-500">{item.provider}</td>
                <td class="text-px10 text-zinc-300">{item.requests.toLocaleString()}</td>
                <td class="text-px10 text-emerald-300">{(100 - item.errorRate).toFixed(2)}%</td>
                <td class="text-px10 text-zinc-400">{compactNumber(item.tokens, 1)}</td>
                <td class="text-px10 text-zinc-400">{money(item.averageCost, true)}</td>
                <td class="text-right text-px10 text-zinc-300">{money(item.spend, true)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    <div class="flex h-9 items-center justify-between border-t divider px-4 text-px9 text-zinc-600">
      <span>{logsTruncated ? "latest 10,000 requests loaded" : `${data.logTotal?.toLocaleString() || tableLogs.length.toLocaleString()} logs available · latest page loaded`}</span>
      <button class="flex items-center gap-1 text-zinc-400 hover:text-violet-300" onclick={() => onNavigate(tab === "models" ? "models" : "logs")}>View all <ArrowRight size={10} /></button>
    </div>
  </section>

  <section class="grid gap-2.5 sm:gap-3 lg:grid-cols-[1.2fr_1fr]">
    <div class="stagger-in panel p-3 sm:p-4" style="--stagger:6">
      <div class="mb-3 flex items-center justify-between sm:mb-4">
        <div class="flex items-center gap-1.5"><h3 class="text-px11 font-medium">Spend by provider</h3><InfoTooltip text="Calculated from request-level spend." /></div>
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
    <div class="stagger-in panel grid grid-cols-3 p-3 sm:p-4" style="--stagger:7">
      {#each [["P50 latency", duration(logStats.p50), "Median loaded request"], ["P99 latency", duration(logStats.p99), "Tail loaded request"], ["Cache hit rate", `${logStats.cacheRate.toFixed(1)}%`, "Of loaded requests"]] as [label, value, hint], index (label)}
        <div class={`min-w-0 px-2 sm:px-3 ${index ? "border-l divider" : ""}`}>
          <p class="flex min-w-0 items-center gap-1.5 text-px9 text-zinc-500">
            <span class="truncate">{label}</span>
            <InfoTooltip text={hint} />
          </p>
          <p class="tabular mt-2 truncate text-px14 font-medium tracking-tight text-zinc-200 sm:text-px16">{value}</p>
        </div>
      {/each}
    </div>
  </section>
</div>

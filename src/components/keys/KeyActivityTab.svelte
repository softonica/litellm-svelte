<script lang="ts">
  import type { Component } from "svelte";
  import { ChartColumn, CircleX, Info, Layers, RefreshCw, TrendingUp } from "@lucide/svelte";
  import type { ConnectionConfig, DailyAggregate, DailyTotals, RangeKey } from "../../types";
  import { rollupBreakdown, summarizeDailyMetrics } from "../../lib/analytics";
  import { compactNumber, dateLabel, duration, money } from "../../lib/format";
  import { activityErrorKind, activityWindow, type ActivityErrorKind } from "../../lib/keyActivity";
  import { fetchKeyActivity, LiteLLMError } from "../../lib/litellm";
  import EmptyState from "../EmptyState.svelte";
  import MiniBars from "../MiniBars.svelte";
  import RangeSelect from "../RangeSelect.svelte";
  import Sparkline from "../Sparkline.svelte";

  let {
    config,
    token,
    onNotify,
  }: {
    config: ConnectionConfig;
    token: string;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  interface LoadFailure {
    kind: ActivityErrorKind;
    message: string;
  }

  let range = $state<RangeKey>("7d");
  let daily = $state<DailyAggregate[]>([]);
  let loading = $state(true);
  let failure = $state<LoadFailure | null>(null);
  /** Monotonic request id; a slow response for an older range or token never overwrites a newer one. */
  let requestSeq = 0;

  const dateWindow = $derived(activityWindow(range));
  /** Cards, table and charts all read the same daily rows, so the numbers always agree. */
  const summary = $derived<DailyTotals>(summarizeDailyMetrics(daily));
  const allModelRows = $derived(rollupBreakdown(daily, "modelGroups"));
  const modelRows = $derived(allModelRows.slice(0, 10));
  const spendSeries = $derived(daily.map((day) => day.metrics.spend));
  const requestSeries = $derived(daily.map((day) => day.metrics.requests));
  /** `MiniBars` is a fixed 72px strip, so it only fits a short window; longer ranges use the sparkline. */
  const showBars = $derived(requestSeries.length > 0 && requestSeries.length <= 12);
  const peakSpend = $derived(spendSeries.length ? Math.max(...spendSeries) : 0);
  const peakRequests = $derived(requestSeries.length ? Math.max(...requestSeries) : 0);
  const successRate = $derived(summary.requests > 0 ? (summary.successful / summary.requests) * 100 : null);
  const averageResponseMs = $derived(summary.timedRequests > 0 ? summary.responseTimeMs / summary.timedRequests : null);
  const showSkeleton = $derived(loading && daily.length === 0 && failure === null);
  const empty = $derived(!loading && failure === null && daily.length === 0);

  /** `dateLabel` parses in local time; noon UTC keeps a bare date on its own calendar day. */
  function dayLabel(value: string, withYear = false): string {
    return dateLabel(`${value}T12:00:00Z`, withYear);
  }

  const windowLabel = $derived(
    dateWindow.startDate === dateWindow.endDate
      ? dayLabel(dateWindow.startDate, true)
      : `${dayLabel(dateWindow.startDate)} – ${dayLabel(dateWindow.endDate, true)}`,
  );

  const tiles = $derived([
    { label: "Total spend", value: money(summary.spend, true), hint: "" },
    {
      label: "Requests",
      value: summary.requests.toLocaleString("en-US"),
      hint: summary.failed > 0 ? `${summary.failed.toLocaleString("en-US")} failed` : "",
    },
    { label: "Success rate", value: successRate === null ? "—" : `${successRate.toFixed(1)}%`, hint: "" },
    {
      label: "Total tokens",
      value: compactNumber(summary.tokens),
      hint: `${compactNumber(summary.promptTokens)} prompt, ${compactNumber(summary.completionTokens)} completion`,
    },
    { label: "Cache read tokens", value: compactNumber(summary.cacheReadTokens), hint: "" },
    { label: "Cache creation tokens", value: compactNumber(summary.cacheCreationTokens), hint: "" },
    {
      label: "Average response time",
      value: averageResponseMs === null ? "—" : duration(averageResponseMs),
      hint: summary.timedRequests > 0 ? `${compactNumber(summary.timedRequests)} timed requests` : "",
    },
  ]);

  const failureReason = $derived(
    failure === null
      ? ""
      : failure.kind === "forbidden"
        ? "This dashboard's key is not allowed to read activity for this key. Connect with an admin key to see it."
        : failure.kind === "not-found"
          ? "LiteLLM returned no activity for this key. It may have been deleted or regenerated since this page was opened."
          : "The activity endpoint could not be reached.",
  );

  async function load(currentRange: RangeKey, currentToken: string): Promise<void> {
    const seq = ++requestSeq;
    loading = true;
    failure = null;
    try {
      // The dashboard connects with an admin key, so no `userId` scope is sent (spec §10).
      const result = await fetchKeyActivity(config, currentToken, activityWindow(currentRange));
      if (seq !== requestSeq) return;
      daily = result.daily;
      loading = false;
    } catch (error) {
      if (seq !== requestSeq) return;
      const status = error instanceof LiteLLMError ? error.status : undefined;
      const kind = activityErrorKind(status);
      const message = error instanceof Error ? error.message : "Unable to load activity";
      daily = [];
      failure = { kind, message };
      loading = false;
      // A key that cannot read its own activity is informational (panel), never a toast.
      if (kind === "other") onNotify(message, "error");
    }
  }

  // Reload when the range or the token changes; the sequence guard drops stale responses.
  $effect(() => {
    const currentRange = range;
    const currentToken = token;
    void load(currentRange, currentToken);
  });

  const retry = (): void => { void load(range, token); };
</script>

{#snippet heading(Icon: Component<any>, title: string)}
  <h2 class="flex items-center gap-2 text-px11 font-semibold tracking-tight text-zinc-200">
    <span class="text-zinc-500"><Icon size={13} /></span>{title}
  </h2>
{/snippet}

<div class="grid gap-3" data-testid="key-activity">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex flex-wrap items-center gap-2">
      <span class="badge tabular text-zinc-300">{windowLabel}</span>
      {#if loading && daily.length}<span class="text-px9 text-zinc-500">Refreshing…</span>{/if}
    </div>
    <RangeSelect range={range} onRangeChange={(next) => (range = next)} options={["24h", "7d", "30d"]} />
  </div>

  {#if failure}
    <section class="panel p-3 sm:p-4" data-testid="key-activity-unavailable">
      <div class="mb-3">
        {@render heading(failure.kind === "other" ? CircleX : Info, "Activity unavailable")}
      </div>
      <p class="m-0 text-px11 text-zinc-300">{failureReason}</p>
      {#if failure.message}<p class="muted mt-1 text-px9">{failure.message}</p>{/if}
      {#if failure.kind === "other"}
        <div class="mt-3">
          <button type="button" class="btn btn-sm" onclick={retry}><RefreshCw size={11} />Retry</button>
        </div>
      {/if}
    </section>
  {:else if showSkeleton}
    <section class="panel p-3 sm:p-4" aria-label="Loading activity">
      <div class="skeleton h-3 w-28"></div>
      <div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {#each [0, 1, 2, 3] as index (index)}
          <div class="inset-panel px-3 py-2"><div class="skeleton h-2.5 w-16"></div><div class="skeleton mt-2 h-4 w-20"></div></div>
        {/each}
      </div>
      <div class="skeleton mt-3 h-24 w-full"></div>
    </section>
  {:else if empty}
    <div class="panel">
      <EmptyState
        icon={ChartColumn}
        title="No activity in this range"
        description={`LiteLLM recorded no requests for this key between ${dayLabel(dateWindow.startDate)} and ${dayLabel(dateWindow.endDate, true)}.`}
      />
    </div>
  {:else}
    <section class="panel p-3 sm:p-4">
      <div class="mb-3">{@render heading(ChartColumn, "Summary")}</div>
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {#each tiles as tile (tile.label)}
          <div class="inset-panel px-3 py-2">
            <p class="m-0 text-px9 text-zinc-500">{tile.label}</p>
            <p class="mt-0.5 text-px12 font-semibold tabular text-zinc-200">{tile.value}</p>
            {#if tile.hint}<p class="m-0 text-px9 text-zinc-600">{tile.hint}</p>{/if}
          </div>
        {/each}
      </div>
    </section>

    <section class="panel p-3 sm:p-4">
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {@render heading(TrendingUp, "Daily activity")}
        <p class="m-0 text-px9 text-zinc-600">{daily.length} {daily.length === 1 ? "day" : "days"} with usage</p>
      </div>
      <div class="grid gap-3 lg:grid-cols-2">
        <div class="inset-panel px-3 py-2.5">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <p class="m-0 text-px9 text-zinc-500">Spend per day</p>
            <p class="m-0 text-px10 font-medium tabular text-zinc-300">peak {money(peakSpend, true)}</p>
          </div>
          <div class="mt-2 h-9"><Sparkline values={spendSeries} fill /></div>
        </div>
        <div class="inset-panel px-3 py-2.5">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <p class="m-0 text-px9 text-zinc-500">Requests per day</p>
            <p class="m-0 text-px10 font-medium tabular text-zinc-300">peak {peakRequests.toLocaleString("en-US")}</p>
          </div>
          {#if showBars}
            <div class="mt-2"><MiniBars values={requestSeries} /></div>
          {:else}
            <div class="mt-2 h-9"><Sparkline values={requestSeries} color="var(--chart-muted)" /></div>
          {/if}
        </div>
      </div>
    </section>

    {#if modelRows.length}
      <section class="panel p-3 sm:p-4">
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          {@render heading(Layers, "Top models")}
          <p class="m-0 text-px9 text-zinc-600">
            {allModelRows.length > modelRows.length ? `Top ${modelRows.length} of ${allModelRows.length} models` : `${allModelRows.length} ${allModelRows.length === 1 ? "model" : "models"}`}
          </p>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Model</th><th>Requests</th><th>Tokens</th><th>Spend</th></tr>
            </thead>
            <tbody>
              {#each modelRows as row (row.name)}
                <tr>
                  <td class="max-w-[280px] truncate font-medium text-zinc-300" title={row.name}>{row.name}</td>
                  <td class="tabular text-zinc-300">{row.metrics.requests.toLocaleString("en-US")}</td>
                  <td class="tabular text-zinc-400">{compactNumber(row.metrics.tokens)}</td>
                  <td class="tabular text-zinc-300">{money(row.metrics.spend, true)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>
    {/if}
  {/if}
</div>

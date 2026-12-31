<script lang="ts">
  import type { DailyAggregate } from "../types";
  import { metricValue, rollupBreakdown, type UsageMetric } from "../lib/analytics";
  import { compactNumber, dateLabel, money } from "../lib/format";

  let { data }: { data: DailyAggregate[] } = $props();

  const SERIES_COLORS = [
    "var(--chart-primary)",
    "var(--chart-muted)",
    "var(--chart-latency-mid)",
    "var(--chart-miss-high)",
    "var(--chart-failed)",
    "#a78bfa",
    "#60a5fa",
    "#f472b6",
  ];
  const OTHER_COLOR = "var(--chart-track)";
  const TOP_MODEL_COUNT = 8;
  const LEADERBOARD_LIMIT = 10;
  const METRIC_OPTIONS: { value: UsageMetric; label: string }[] = [
    { value: "spend", label: "Spend" },
    { value: "tokens", label: "Tokens" },
    { value: "requests", label: "Requests" },
  ];

  const BASE_WIDTH = 760;
  const height = 240;
  const left = 48;
  const right = 12;
  const top = 16;
  const bottom = 28;
  const chartHeight = height - top - bottom;

  let metric = $state<UsageMetric>("spend");
  let hover = $state<number | null>(null);
  let wrapper = $state<HTMLDivElement | null>(null);
  let measured = $state(0);

  $effect(() => {
    const el = wrapper;
    if (!el || typeof ResizeObserver === "undefined") return;
    const sync = () => {
      measured = el.clientWidth;
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  });

  $effect(() => {
    data;
    metric;
    hover = null;
  });

  function niceMax(value: number): number {
    if (!Number.isFinite(value) || value <= 0) return 1;
    const exponent = Math.floor(Math.log10(value));
    const magnitude = 10 ** exponent;
    const normalized = value / magnitude;
    const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
    return step * magnitude;
  }

  const formatValue = (value: number) => (metric === "spend" ? money(value, true) : compactNumber(value, 1));

  const width = $derived(measured >= left + right + 1 ? measured : BASE_WIDTH);
  const chartWidth = $derived(Math.max(1, width - left - right));
  const days = $derived([...data].sort((a, b) => a.date.localeCompare(b.date)));
  const rolled = $derived(rollupBreakdown(days, "modelGroups"));
  const topModels = $derived(
    [...rolled]
      .sort((a, b) => metricValue(b.metrics, metric) - metricValue(a.metrics, metric) || a.name.localeCompare(b.name))
      .slice(0, TOP_MODEL_COUNT),
  );
  const topNames = $derived(new Set(topModels.map((row) => row.name)));

  const chartModel = $derived.by(() => {
    const colors = new Map<string, string>();
    topModels.forEach((row, index) => colors.set(row.name, SERIES_COLORS[index % SERIES_COLORS.length]));

    const daysData = days.map((day) => {
      const topValues = new Map<string, number>();
      let other = 0;
      let total = 0;
      Object.entries(day.breakdown.modelGroups).forEach(([name, entry]) => {
        const value = metricValue(entry.metrics, metric);
        total += value;
        if (topNames.has(name)) topValues.set(name, value);
        else other += value;
      });
      const segments: { name: string; value: number; color: string }[] = [];
      topModels.forEach((row) => {
        const value = topValues.get(row.name) ?? 0;
        if (value > 0) segments.push({ name: row.name, value, color: colors.get(row.name) ?? SERIES_COLORS[0] });
      });
      if (other > 1e-6) segments.push({ name: "Other", value: other, color: OTHER_COLOR });
      return { date: day.date, total, segments };
    });

    const yMax = niceMax(Math.max(0, ...daysData.map((day) => day.total)));
    const slot = chartWidth / Math.max(1, daysData.length);
    const barWidth = Math.max(6, Math.min(48, slot * 0.56));
    const bars = daysData.map((day, index) => {
      let cursor = 0;
      const segments = day.segments.map((segment) => {
        const segmentHeight = (segment.value / yMax) * chartHeight;
        const y = top + chartHeight - cursor - segmentHeight;
        cursor += segmentHeight;
        return { ...segment, y, height: Math.max(0, segmentHeight) };
      });
      return {
        ...day,
        index,
        x: left + index * slot + (slot - barWidth) / 2,
        segments,
      };
    });
    const ticks = [0, 1, 2, 3, 4].map((step) => ({
      value: yMax * (1 - step / 4),
      y: top + (step / 4) * chartHeight,
    }));
    const lastIndex = daysData.length - 1;
    const tickIndexes = daysData.length <= 7
      ? daysData.map((_, index) => index)
      : [...new Set([0, Math.round(lastIndex / 4), Math.round(lastIndex / 2), Math.round((lastIndex * 3) / 4), lastIndex])];
    return { bars, slot, barWidth, ticks, tickIndexes };
  });

  const activeDay = $derived(hover === null ? null : chartModel.bars[hover] ?? null);
  const tooltipLeft = $derived(
    hover === null
      ? "8%"
      : `${Math.min(72, Math.max(4, ((left + hover * chartModel.slot + chartModel.slot / 2) / width) * 100))}%`,
  );

  const leaderboard = $derived.by(() => {
    const rows = rolled
      .map((row) => ({ name: row.name, value: metricValue(row.metrics, metric) }))
      .filter((row) => row.value > 0)
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
    const total = rows.reduce((sum, row) => sum + row.value, 0);
    return rows.slice(0, LEADERBOARD_LIMIT).map((row) => ({
      ...row,
      share: total > 0 ? (row.value / total) * 100 : 0,
    }));
  });
</script>

{#if days.length > 0}
  <section class="stagger-in panel overflow-hidden" style="--stagger:2">
    <div class="flex min-h-10 flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
      <h3 class="text-px10 font-medium text-zinc-300">Usage by model</h3>
      <div class="segmented" role="group" aria-label="Usage metric">
        {#each METRIC_OPTIONS as option (option.value)}
          <button
            type="button"
            class={`segment text-px10 ${metric === option.value ? "active" : ""}`}
            aria-pressed={metric === option.value}
            onclick={() => (metric = option.value)}
          >{option.label}</button>
        {/each}
      </div>
    </div>

    <div
      bind:this={wrapper}
      class="relative w-full"
      onmouseleave={() => (hover = null)}
      ontouchend={() => (hover = null)}
      ontouchcancel={() => (hover = null)}
      role="presentation"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={`height:${height}px`}
        class="block w-full"
        role="img"
        aria-label="Daily usage stacked by model"
      >
        {#each chartModel.ticks as tick, index (index)}
          <line x1={left} y1={tick.y} x2={width - right} y2={tick.y} stroke="var(--chart-grid)" stroke-dasharray="2 3" />
          <text x={left - 8} y={tick.y + 3} text-anchor="end" fill="var(--chart-axis)" font-size="11">{formatValue(tick.value)}</text>
        {/each}

        {#each chartModel.bars as bar (bar.date)}
          <rect
            x={left + bar.index * chartModel.slot}
            y={top}
            width={chartModel.slot}
            height={chartHeight}
            fill={hover === bar.index ? "rgba(255,255,255,.035)" : "transparent"}
            onmouseenter={() => (hover = bar.index)}
            ontouchstart={() => (hover = bar.index)}
            class="cursor-crosshair"
            role="presentation"
          />
          {#each bar.segments as segment (segment.name)}
            <rect
              x={bar.x}
              y={segment.y}
              width={chartModel.barWidth}
              height={segment.height}
              rx="1.5"
              fill={segment.color}
              opacity={hover === bar.index ? 1 : 0.9}
              pointer-events="none"
            />
          {/each}
        {/each}

        {#each chartModel.tickIndexes as index (index)}
          {#if chartModel.bars[index]}
            <text
              x={left + index * chartModel.slot + chartModel.slot / 2}
              y={height - 7}
              text-anchor={index === 0 ? "start" : index === chartModel.bars.length - 1 ? "end" : "middle"}
              fill="var(--chart-label)"
              font-size="11"
            >{dateLabel(chartModel.bars[index].date)}</text>
          {/if}
        {/each}
      </svg>

      {#if activeDay && hover !== null}
        <div class="pointer-events-none absolute top-2 z-10 min-w-44 rounded-md border border-white/10 bg-tooltip/95 p-2.5 text-px10 shadow-xl backdrop-blur" style={`left:${tooltipLeft}`}>
          <p class="mb-1.5 font-medium text-zinc-200">{dateLabel(activeDay.date)}</p>
          {#each activeDay.segments as segment (segment.name)}
            <div class="muted mt-1 flex items-center justify-between gap-5">
              <span class="flex min-w-0 items-center gap-1.5">
                <span class="h-[7px] w-[7px] flex-none rounded-[2px]" style={`background:${segment.color}`}></span>
                <span class="truncate">{segment.name}</span>
              </span>
              <span class="tabular text-zinc-200">{formatValue(segment.value)}</span>
            </div>
          {/each}
          <div class="mt-1.5 flex justify-between gap-5 border-t divider pt-1.5">
            <span class="muted">Day total</span>
            <span class="tabular text-zinc-100">{formatValue(activeDay.total)}</span>
          </div>
        </div>
      {/if}
    </div>

    <div class="border-t divider px-3 py-2.5 sm:px-4">
      <div class="mb-2 flex items-center justify-between gap-2">
        <h4 class="text-px10 font-medium text-zinc-300">Top models</h4>
        <span class="text-px9 text-zinc-500">By {metric}</span>
      </div>
      {#if leaderboard.length}
        <div class="space-y-2">
          {#each leaderboard as row (row.name)}
            <div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <div class="min-w-0">
                <div class="flex items-center justify-between gap-2">
                  <span class="truncate text-px10 text-zinc-300">{row.name}</span>
                  <span class="tabular text-px9 text-zinc-500">{row.share.toFixed(1)}%</span>
                </div>
                <div class="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800/70">
                  <div class="h-full rounded-full bg-violet-500/75" style={`width:${Math.max(0, Math.min(100, row.share))}%`}></div>
                </div>
              </div>
              <span class="tabular text-px10 text-zinc-200">{formatValue(row.value)}</span>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted text-px10">No model usage for this metric.</p>
      {/if}
    </div>
  </section>
{/if}

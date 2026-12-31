<script lang="ts">
  import type { DailyPoint } from "../types";
  import { compactNumber, dateLabel, money } from "../lib/format";
  import { chartDateKind, chartTickIndexes, type ChartDateKind } from "../lib/overview";

  let { data, previous = [], mode = "cache" }: { data: DailyPoint[]; previous?: DailyPoint[]; mode?: "cache" | "status" } = $props();
  let hover = $state<number | null>(null);

  const BASE_WIDTH = 760;
  const height = 232;
  const left = 42;
  const right = 10;
  const top = 14;
  const bottom = 28;
  const chartHeight = height - top - bottom;
  const MAX_ROWS = 16;
  const uid = Math.random().toString(36).slice(2);
  const gridId = `vol-grid-${uid}`;
  const hitGradientId = `vol-hit-${uid}`;
  const missGradientId = `vol-miss-${uid}`;

  // Measure the real container width so the chart fills its card on every
  // breakpoint instead of letterboxing a fixed-width viewBox.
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

  const width = $derived(measured >= 40 ? measured : BASE_WIDTH);
  const chartWidth = $derived(width - left - right);

  const hourFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric" });
  const monthDayFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
  const tooltipDateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  const formatDate = (date: string, kind: ChartDateKind) => {
    if (date.length <= 10) return dateLabel(date);
    if (kind === "hourly") return hourFormat.format(new Date(date));
    const day = monthDayFormat.format(new Date(date));
    const hour = hourFormat.format(new Date(date)).replace(" ", "");
    return `${day} ${hour}`;
  };

  const formatTooltipDate = (date: string) =>
    date.length > 10 ? tooltipDateFormat.format(new Date(date)) : dateLabel(date);

  const rowsFor = (value: number, yMax: number) => {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.max(1, Math.min(MAX_ROWS, Math.round((value / yMax) * MAX_ROWS)));
  };

  const model = $derived.by(() => {
    const current = [...data].sort((a, b) => a.date.localeCompare(b.date));
    const prev = [...previous].sort((a, b) => a.date.localeCompare(b.date));
    const maxValue = Math.max(1, ...current.map((point) => point.requests), ...prev.map((point) => point.requests));
    const yMax = Math.max(40, Math.ceil(maxValue / 4 / 10) * 40);
    const slot = chartWidth / Math.max(1, current.length);
    const cellW = Math.max(4, Math.min(20, slot * 0.56));
    const cellH = chartHeight / MAX_ROWS;
    const gap = Math.min(2, cellH * 0.2);
    const cellR = Math.min(2.2, cellW * 0.2);
    const bars = current.map((point, index) => {
      const x = left + index * slot + (slot - cellW) / 2;
      const previousPoint = prev[index];
      const prevRows = previousPoint ? rowsFor(previousPoint.requests, yMax) : 0;
      const totalRows = rowsFor(point.requests, yMax);
      const topRows = mode === "status"
        ? Math.min(totalRows, rowsFor(point.failed, yMax))
        : Math.min(totalRows, rowsFor(point.cached ?? 0, yMax));
      return { point, index, x, prevRows, totalRows, topRows };
    });
    const labels = [0, 1, 2, 3, 4].map((step) => Math.round(yMax * (1 - step / 4)));
    const dateKind = chartDateKind(current.map((point) => point.date));
    const tickIndexes = chartTickIndexes(current.length, dateKind === "multi-day" && width < 560 ? 3 : 5);
    return { current, dateKind, slot, cellW, cellH, gap, cellR, bars, labels, tickIndexes };
  });

  const active = $derived(hover === null ? null : model.current[hover]);
  const tooltipLeft = $derived(hover === null ? "8%" : `${Math.min(72, Math.max(8, ((left + hover * model.slot) / width) * 100))}%`);
</script>

<div bind:this={wrapper} class="relative w-full" onmouseleave={() => (hover = null)} role="presentation">
  <svg viewBox={`0 0 ${width} ${height}`} style={`height:${height}px`} class="block w-full" role="img" aria-label={mode === "status" ? "Request volume by period split by success and failure" : "Request volume by period split by cache hit and miss"}>
    <defs>
      <pattern id={gridId} width="12" height="12" patternUnits="userSpaceOnUse">
        <path d="M 12 0 L 0 0 0 12" fill="none" stroke="var(--chart-grid)" stroke-width="1" />
      </pattern>
      <linearGradient id={hitGradientId} gradientUnits="userSpaceOnUse" x1="0" y1={top + chartHeight} x2="0" y2={top}>
        <stop offset="0" stop-color="var(--chart-hit-low)" />
        <stop offset="1" stop-color="var(--chart-hit-high)" />
      </linearGradient>
      <linearGradient id={missGradientId} gradientUnits="userSpaceOnUse" x1="0" y1={top + chartHeight} x2="0" y2={top}>
        <stop offset="0" stop-color="var(--chart-miss-low)" />
        <stop offset="1" stop-color="var(--chart-miss-high)" />
      </linearGradient>
    </defs>

    <rect x={left} y={top} width={chartWidth} height={chartHeight} fill={`url(#${gridId})`} />

    {#each model.labels as label, index (label + index)}
      {const y = $derived(top + (index / 4) * chartHeight)}
      <g>
        <line x1={left} y1={y} x2={width - right} y2={y} stroke="var(--chart-grid)" stroke-dasharray="2 3" />
        <text x={left - 8} y={y + 3} text-anchor="end" fill="var(--chart-axis)" font-size="11">{compactNumber(label, 1)}</text>
      </g>
    {/each}

    {#each model.bars as bar (bar.point.date)}
      <rect
        x={left + bar.index * model.slot}
        y={top}
        width={model.slot}
        height={chartHeight}
        fill={hover === bar.index ? "rgba(255,255,255,.035)" : "transparent"}
        onmouseenter={() => (hover = bar.index)}
        ontouchstart={() => (hover = bar.index)}
        class="cursor-crosshair"
        role="presentation"
      />

      {#if bar.prevRows > 0}
        {#each Array.from({ length: bar.prevRows }, (_, row) => row) as row (row)}
          {const cellY = $derived(top + chartHeight - (row + 1) * model.cellH + model.gap / 2)}
          <rect x={bar.x} y={cellY} width={model.cellW} height={model.cellH - model.gap} rx={model.cellR} fill="var(--chart-volume-prev)" opacity={hover === bar.index ? 0.42 : 0.26} pointer-events="none" />
        {/each}
      {/if}

      {#each Array.from({ length: bar.totalRows }, (_, row) => row) as row (row)}
        {const cellY = $derived(top + chartHeight - (row + 1) * model.cellH + model.gap / 2)}
        <rect
          x={bar.x}
          y={cellY}
          width={model.cellW}
          height={model.cellH - model.gap}
          rx={model.cellR}
          fill={mode === "status"
            ? (row >= bar.totalRows - bar.topRows ? "var(--chart-failed)" : `url(#${hitGradientId})`)
            : (row < bar.topRows ? `url(#${hitGradientId})` : `url(#${missGradientId})`)}
          opacity={hover === bar.index ? 1 : 0.92}
          pointer-events="none"
        />
      {/each}
    {/each}

    {#each model.tickIndexes as index (index)}
      {#if model.current[index]}
        <text
          x={left + index * model.slot + model.slot / 2}
          y={height - 7}
          text-anchor={index === 0 ? "start" : index === model.current.length - 1 ? "end" : "middle"}
          fill="var(--chart-label)"
          font-size="11"
        >{index === model.current.length - 1 && model.current.length > 2 && model.dateKind === "daily" ? "Today" : formatDate(model.current[index].date, model.dateKind)}</text>
      {/if}
    {/each}
  </svg>

  {#if active && hover !== null}
    <div class="pointer-events-none absolute top-2 z-10 min-w-36 rounded-md border border-white/10 bg-tooltip/95 p-2.5 text-px10 shadow-xl backdrop-blur" style={`left:${tooltipLeft}`}>
      <p class="mb-1.5 font-medium text-zinc-200">{formatTooltipDate(active.date)}</p>
      <div class="muted flex justify-between gap-5"><span>Requests</span><span class="tabular text-zinc-200">{active.requests.toLocaleString()}</span></div>
      {#if mode === "status"}
        <div class="muted mt-1 flex justify-between gap-5"><span>Successful</span><span class="tabular" style="color:var(--chart-hit-high)">{Math.max(0, active.requests - active.failed).toLocaleString()}</span></div>
        <div class="muted mt-1 flex justify-between gap-5"><span>Failed</span><span class="tabular text-red-300">{active.failed.toLocaleString()}</span></div>
      {:else}
        <div class="muted mt-1 flex justify-between gap-5"><span>Cache hit</span><span class="tabular" style="color:var(--chart-hit-high)">{(active.cached ?? 0).toLocaleString()}</span></div>
        <div class="muted mt-1 flex justify-between gap-5"><span>Cache miss</span><span class="tabular" style="color:var(--chart-miss-high)">{Math.max(0, active.requests - (active.cached ?? 0)).toLocaleString()}</span></div>
        <div class="muted mt-1 flex justify-between gap-5"><span>Failed</span><span class="tabular text-red-300">{active.failed.toLocaleString()}</span></div>
      {/if}
      <div class="muted mt-1 flex justify-between gap-5"><span>Spend</span><span class="tabular text-zinc-200">{money(active.spend, true)}</span></div>
    </div>
  {/if}
</div>

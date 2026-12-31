<script lang="ts">
  import type { DailyPoint } from "../types";
  import { dateLabel, duration } from "../lib/format";

  let { data }: { data: DailyPoint[] } = $props();
  let hover = $state<number | null>(null);

  const BASE_WIDTH = 350;
  const height = 232;
  const left = 36;
  const right = 8;
  const top = 14;
  const bottom = 28;
  const chartHeight = height - top - bottom;
  const MAX_ROWS = 16;
  const uid = Math.random().toString(36).slice(2);
  const gridId = `lat-grid-${uid}`;
  const gradientId = `lat-grad-${uid}`;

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

  const formatDate = (date: string) =>
    date.length > 10
      ? new Intl.DateTimeFormat("en-US", { hour: "numeric" }).format(new Date(date))
      : dateLabel(date);

  const rowsFor = (value: number, yMax: number) => {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.max(1, Math.min(MAX_ROWS, Math.round((value / yMax) * MAX_ROWS)));
  };

  const model = $derived.by(() => {
    const current = [...data].sort((a, b) => a.date.localeCompare(b.date));
    const maxValue = Math.max(1000, ...current.map((point) => point.p99), ...current.map((point) => point.p50));
    const yMax = Math.ceil(maxValue / 1000) * 1000;
    const slot = chartWidth / Math.max(1, current.length);
    const cellW = Math.max(3, Math.min(12, slot * 0.32));
    const columnGap = Math.min(4, Math.max(1, slot * 0.07));
    const totalW = cellW * 2 + columnGap;
    const cellH = chartHeight / MAX_ROWS;
    const gap = Math.min(2, cellH * 0.2);
    const cellR = Math.min(1.8, cellW * 0.28);
    const bars = current.map((point, index) => {
      const startX = left + index * slot + (slot - totalW) / 2;
      const p50Rows = rowsFor(point.p50, yMax);
      const p99Rows = rowsFor(point.p99, yMax);
      return { point, index, x50: startX, x99: startX + cellW + columnGap, p50Rows, p99Rows };
    });
    const ticks = [0, 1, 2].map((step) => {
      const y = top + (step * chartHeight) / 2;
      const value = yMax * (1 - step / 2);
      return { y, value };
    });
    return { current, slot, cellW, cellH, gap, cellR, bars, ticks };
  });

  const active = $derived(hover === null ? null : model.current[hover]);
</script>

<div bind:this={wrapper} class="relative w-full" onmouseleave={() => (hover = null)} role="presentation">
  <svg viewBox={`0 0 ${width} ${height}`} style={`height:${height}px`} class="block w-full" role="img" aria-label="P50 and P99 latency by period">
    <defs>
      <pattern id={gridId} width="12" height="12" patternUnits="userSpaceOnUse">
        <path d="M 12 0 L 0 0 0 12" fill="none" stroke="var(--chart-grid)" stroke-width="1" />
      </pattern>
      <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="0" y1={top + chartHeight} x2="0" y2={top}>
        <stop offset="0" stop-color="var(--chart-latency-low)" />
        <stop offset="0.5" stop-color="var(--chart-latency-mid)" />
        <stop offset="1" stop-color="var(--chart-latency-high)" />
      </linearGradient>
    </defs>

    <rect x={left} y={top} width={chartWidth} height={chartHeight} fill={`url(#${gridId})`} />

    {#each model.ticks as tick, step (step)}
      <g>
        <line x1={left} y1={tick.y} x2={width - right} y2={tick.y} stroke="var(--chart-grid)" stroke-dasharray="2 3" />
        <text x={left - 6} y={tick.y + 3} text-anchor="end" fill="var(--chart-axis)" font-size="11">{tick.value >= 1000 ? `${tick.value / 1000}s` : `${tick.value}ms`}</text>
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

      {#each Array.from({ length: bar.p50Rows }, (_, row) => row) as row (row)}
        {const cellY = $derived(top + chartHeight - (row + 1) * model.cellH + model.gap / 2)}
        <rect x={bar.x50} y={cellY} width={model.cellW} height={model.cellH - model.gap} rx={model.cellR} fill={`url(#${gradientId})`} opacity={hover === bar.index ? 0.95 : 0.62} pointer-events="none" />
      {/each}

      {#each Array.from({ length: bar.p99Rows }, (_, row) => row) as row (row)}
        {const cellY = $derived(top + chartHeight - (row + 1) * model.cellH + model.gap / 2)}
        <rect x={bar.x99} y={cellY} width={model.cellW} height={model.cellH - model.gap} rx={model.cellR} fill={`url(#${gradientId})`} opacity={hover === bar.index ? 1 : 0.94} pointer-events="none" />
      {/each}
    {/each}

    {#each [0, model.current.length - 1] as index}
      {#if model.current[index]}
        <text x={left + index * model.slot + model.slot / 2} y={height - 7} text-anchor={index === 0 ? "start" : "end"} fill="var(--chart-label)" font-size="11">{index === model.current.length - 1 && model.current.length > 2 ? "Today" : formatDate(model.current[index].date)}</text>
      {/if}
    {/each}
  </svg>

  {#if active}
    <div class="pointer-events-none absolute left-1/2 top-2 z-10 min-w-32 -translate-x-1/2 rounded-md border border-white/10 bg-tooltip/95 p-2.5 text-px10 shadow-xl backdrop-blur">
      <p class="mb-1.5 font-medium text-zinc-200">{formatDate(active.date)}</p>
      <div class="muted flex justify-between gap-4"><span>P50</span><span class="text-violet-300">{duration(active.p50)}</span></div>
      <div class="muted mt-1 flex justify-between gap-4"><span>P99</span><span class="text-zinc-200">{duration(active.p99)}</span></div>
    </div>
  {/if}
</div>

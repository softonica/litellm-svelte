<script lang="ts">
  import type { DailyPoint } from "../types";
  import { dateLabel } from "../lib/format";
  import { chartDateKind, chartTickIndexes, type ChartDateKind } from "../lib/overview";

  let { data }: { data: DailyPoint[] } = $props();
  let hover = $state<number | null>(null);

  const BASE_WIDTH = 300;
  const height = 232;
  const left = 36;
  const right = 8;
  const top = 14;
  const bottom = 28;
  const chartHeight = height - top - bottom;
  const uid = Math.random().toString(36).slice(2);
  const gridId = `sr-grid-${uid}`;
  const areaGradientId = `sr-area-${uid}`;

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

  const model = $derived.by(() => {
    const current = [...data].sort((a, b) => a.date.localeCompare(b.date));
    const rates = current.map((point) =>
      point.requests > 0 ? Math.max(0, Math.min(100, (point.successful / point.requests) * 100)) : null,
    );
    const present = rates.filter((rate): rate is number => rate !== null);
    const minRate = present.length ? Math.min(...present) : 100;
    const yMin = present.length ? (minRate >= 95 ? 90 : Math.max(0, Math.floor((minRate - 5) / 10) * 10)) : 0;
    const span = Math.max(1, 100 - yMin);
    const slot = chartWidth / Math.max(1, current.length);
    const points = current.map((point, index) => {
      const rate = rates[index];
      const x = left + index * slot + slot / 2;
      const y = rate === null ? null : top + (1 - (rate - yMin) / span) * chartHeight;
      return { point, index, x, y, rate };
    });

    const segments: { x: number; y: number; point: DailyPoint; index: number }[][] = [];
    let segment: { x: number; y: number; point: DailyPoint; index: number }[] = [];
    points.forEach((item) => {
      if (item.y === null) {
        if (segment.length) segments.push(segment);
        segment = [];
      } else {
        segment.push({ x: item.x, y: item.y, point: item.point, index: item.index });
      }
    });
    if (segment.length) segments.push(segment);

    const paths = segments.map((items) => {
      const line = items
        .map((item, index) => `${index === 0 ? "M" : "L"} ${item.x.toFixed(2)} ${item.y.toFixed(2)}`)
        .join(" ");
      const area = items.length > 1
        ? `${line} L ${items[items.length - 1].x.toFixed(2)} ${top + chartHeight} L ${items[0].x.toFixed(2)} ${top + chartHeight} Z`
        : "";
      return { line, area, items };
    });

    const ticks = [0, 1, 2].map((step) => ({
      y: top + (step * chartHeight) / 2,
      value: 100 - (step * span) / 2,
    }));
    const dateKind = chartDateKind(current.map((point) => point.date));
    const tickIndexes = chartTickIndexes(current.length, dateKind === "multi-day" ? 3 : 5);
    return { current, dateKind, points, paths, ticks, tickIndexes, slot, hasData: present.length > 0 };
  });

  const active = $derived(hover === null ? null : model.points[hover] ?? null);
</script>

<div bind:this={wrapper} class="relative w-full" onmouseleave={() => (hover = null)} role="presentation">
  <svg viewBox={`0 0 ${width} ${height}`} style={`height:${height}px`} class="block w-full" role="img" aria-label="Success rate by period">
    <defs>
      <pattern id={gridId} width="12" height="12" patternUnits="userSpaceOnUse">
        <path d="M 12 0 L 0 0 0 12" fill="none" stroke="var(--chart-grid)" stroke-width="1" />
      </pattern>
      <linearGradient id={areaGradientId} gradientUnits="userSpaceOnUse" x1="0" y1={top} x2="0" y2={top + chartHeight}>
        <stop offset="0" stop-color="var(--chart-success-rate)" stop-opacity="0.28" />
        <stop offset="1" stop-color="var(--chart-success-rate)" stop-opacity="0" />
      </linearGradient>
    </defs>

    <rect x={left} y={top} width={chartWidth} height={chartHeight} fill={`url(#${gridId})`} />

    {#each model.ticks as tick, step (step)}
      <g>
        <line x1={left} y1={tick.y} x2={width - right} y2={tick.y} stroke="var(--chart-grid)" stroke-dasharray="2 3" />
        <text x={left - 6} y={tick.y + 3} text-anchor="end" fill="var(--chart-axis)" font-size="11">{Math.round(tick.value)}%</text>
      </g>
    {/each}

    {#each model.points as item (item.point.date)}
      <rect
        x={left + item.index * model.slot}
        y={top}
        width={model.slot}
        height={chartHeight}
        fill={hover === item.index ? "rgba(255,255,255,.035)" : "transparent"}
        onmouseenter={() => (hover = item.index)}
        ontouchstart={() => (hover = item.index)}
        class="cursor-crosshair"
        role="presentation"
      />
    {/each}

    {#each model.paths as path, index (index)}
      {#if path.area}
        <path d={path.area} fill={`url(#${areaGradientId})`} pointer-events="none" />
      {/if}
      <path d={path.line} fill="none" stroke="var(--chart-success-rate)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" pointer-events="none" />
      {#each path.items as item (item.point.date)}
        <circle cx={item.x} cy={item.y} r={hover === item.index ? 3.5 : 2.2} fill="var(--chart-success-rate)" stroke="var(--panel)" stroke-width="1" pointer-events="none" />
      {/each}
    {/each}

    {#if !model.hasData}
      <text x={left + chartWidth / 2} y={top + chartHeight / 2} text-anchor="middle" fill="var(--chart-label)" font-size="11">No requests in this period</text>
    {/if}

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
    <div class="pointer-events-none absolute left-1/2 top-2 z-10 min-w-40 -translate-x-1/2 rounded-md border border-white/10 bg-tooltip/95 p-2.5 text-px10 shadow-xl backdrop-blur">
      <p class="mb-1.5 font-medium text-zinc-200">{formatTooltipDate(active.point.date)}</p>
      {#if active.rate === null}
        <div class="muted">No requests</div>
      {:else}
        <div class="muted flex justify-between gap-4"><span>Success rate</span><span class="tabular" style="color:var(--chart-success-rate)">{active.rate.toFixed(2)}%</span></div>
        <div class="muted mt-1 flex justify-between gap-4"><span>Successful</span><span class="tabular text-zinc-200">{active.point.successful.toLocaleString()}</span></div>
        <div class="muted mt-1 flex justify-between gap-4"><span>Failed</span><span class="tabular text-red-300">{active.point.failed.toLocaleString()}</span></div>
      {/if}
    </div>
  {/if}
</div>

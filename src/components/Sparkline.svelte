<script lang="ts">
  let {
    values,
    color = "var(--chart-spark)",
    width = 150,
    height = 34,
    fill = false,
  }: { values: number[]; color?: string; width?: number; height?: number; fill?: boolean } = $props();

  const id = `spark-${Math.random().toString(36).slice(2)}`;

  const geom = $derived.by(() => {
    const safe = values.length > 1 ? values : [...values, values[0] || 0];
    const min = Math.min(...safe);
    const max = Math.max(...safe);
    const range = max - min || 1;
    const points = safe.map((value, index) => `${(index / (safe.length - 1)) * width},${height - 3 - ((value - min) / range) * (height - 8)}`).join(" ");
    const area = `0,${height} ${points} ${width},${height}`;
    const pointList = points.split(" ");
    const lastPoint = pointList[pointList.length - 1].split(",");
    return { points, area, lastY: Number(lastPoint[1] || 0) };
  });
</script>

<svg viewBox={`0 0 ${width} ${height}`} class="h-full w-full overflow-visible" preserveAspectRatio="none" aria-hidden="true">
  {#if fill}
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color={color} stop-opacity=".25" />
        <stop offset="1" stop-color={color} stop-opacity="0" />
      </linearGradient>
    </defs>
    <polygon points={geom.area} fill={`url(#${id})`} />
  {/if}
  <polyline points={geom.points} fill="none" stroke={color} stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
  <circle cx={width} cy={geom.lastY} r="2" fill={color} vector-effect="non-scaling-stroke" />
</svg>

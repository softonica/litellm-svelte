<script lang="ts">
  import { CalendarDays } from "@lucide/svelte";
  import type { RangeKey } from "../types";

  let {
    range,
    onRangeChange,
    label = "Date range",
    widthClass = "w-[142px]",
    options = ["12h", "24h", "7d", "30d"],
    labels = {},
  }: {
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    label?: string;
    widthClass?: string;
    options?: RangeKey[];
    labels?: Partial<Record<RangeKey, string>>;
  } = $props();

  const defaultLabels: Record<RangeKey, string> = {
    "12h": "Last 12 hours",
    "24h": "Last 24 hours",
    "7d": "Last 7 days",
    "30d": "Last 30 days",
  };

  const handleChange = (event: Event) => onRangeChange((event.currentTarget as HTMLSelectElement).value as RangeKey);
</script>

<div class="relative">
  <CalendarDays size={11} class="pointer-events-none absolute left-2.5 top-[9px] z-10 text-zinc-500" />
  <select aria-label={label} class={`select h-[30px] ${widthClass} pl-7 text-px10`} value={range} onchange={handleChange}>
    {#each options as value (value)}<option {value}>{labels[value] ?? defaultLabels[value]}</option>{/each}
  </select>
</div>

<script lang="ts">
  let { value, total, color = "var(--chart-primary)", label }: { value: number; total: number; color?: string; label?: string } = $props();
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const percentage = $derived(total ? Math.min(100, value / total * 100) : 0);
  const dash = $derived(`${circumference * percentage / 100} ${circumference}`);
</script>

<div class="relative h-20 w-20">
  <svg viewBox="0 0 80 80" class="h-full w-full -rotate-90">
    <circle cx="40" cy="40" r={radius} fill="none" stroke="var(--chart-track)" stroke-width="7" />
    <circle cx="40" cy="40" r={radius} fill="none" stroke={color} stroke-width="7" stroke-dasharray={dash} stroke-linecap="round" class="transition-all duration-500" />
  </svg>
  <div class="absolute inset-0 grid place-items-center text-center">
    <div>
      <p class="tabular text-px14 font-semibold">{Math.round(percentage)}%</p>
      {#if label}<p class="subtle text-px8">{label}</p>{/if}
    </div>
  </div>
</div>

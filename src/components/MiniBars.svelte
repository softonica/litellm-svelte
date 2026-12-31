<script lang="ts">
  let { values, color = "var(--chart-muted)" }: { values: number[]; color?: string } = $props();
  const max = $derived(Math.max(...values, 1));
</script>

<div class="flex h-7 w-[72px] items-end gap-[2px]" aria-hidden="true">
  {#each values as value, index (index)}
    <span
      class="w-[3px] min-h-[2px] rounded-[1px]"
      style={`height:${Math.max(8, value / max * 100)}%;background:${index === values.length - 1 ? "var(--chart-spark)" : color}`}
    ></span>
  {/each}
</div>

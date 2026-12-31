<script lang="ts">
  import { Plus, X } from "@lucide/svelte";

  let {
    value,
    options,
    onChange,
    addLabel = "Add model",
    emptyLabel = "Belum ada model dipilih",
  }: {
    value: string[];
    options: string[];
    onChange: (next: string[]) => void;
    addLabel?: string;
    emptyLabel?: string;
  } = $props();

  let pick = $state("");

  const available = $derived(options.filter((option) => !value.includes(option)));

  function add() {
    if (!pick || value.includes(pick)) return;
    onChange([...value, pick]);
    pick = "";
  }

  function remove(model: string) {
    onChange(value.filter((item) => item !== model));
  }
</script>

<div class="space-y-2">
  <div class="flex flex-wrap gap-1.5">
    {#each value as model (model)}
      <span class="badge max-w-full gap-1 text-zinc-300">
        <span class="max-w-[240px] truncate font-mono text-px9">{model}</span>
        <button type="button" class="text-zinc-600 hover:text-red-300" onclick={() => remove(model)} aria-label={`Remove ${model}`}><X size={9} /></button>
      </span>
    {:else}
      <span class="text-px9 text-zinc-600">{emptyLabel}</span>
    {/each}
  </div>
  <div class="flex gap-2">
    <select class="select h-8 flex-1 text-px10" bind:value={pick} aria-label={addLabel}>
      <option value="">{addLabel}…</option>
      {#each available as option (option)}
        <option value={option}>{option}</option>
      {/each}
    </select>
    <button type="button" class="btn btn-sm" onclick={add} disabled={!pick}><Plus size={11} />Add</button>
  </div>
</div>

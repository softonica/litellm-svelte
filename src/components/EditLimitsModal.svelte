<script lang="ts">
  import type { ApiKey } from "../types";
  import type { KeyLimitsInput } from "../lib/litellm";
  import { money } from "../lib/format";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";

  let {
    keyItem,
    source,
    onClose,
    onSave,
  }: {
    keyItem: ApiKey | null;
    source: "demo" | "live";
    onClose: () => void;
    onSave: (id: string, input: KeyLimitsInput) => Promise<void>;
  } = $props();

  let form = $state<KeyLimitsInput>({ budget: 0, budgetDuration: "30d", rpm: 0, tpm: 0 });
  let busy = $state(false);
  let error = $state("");
  let loadedId = $state<string | null>(null);

  $effect(() => {
    if (keyItem && loadedId !== keyItem.id) {
      loadedId = keyItem.id;
      form = { budget: keyItem.budget, budgetDuration: keyItem.budgetDuration, rpm: keyItem.rpm, tpm: keyItem.tpm };
      error = "";
    }
    if (!keyItem && loadedId) loadedId = null;
  });

  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!keyItem) return;
    busy = true;
    error = "";
    try {
      await onSave(keyItem.id, form);
      onClose();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Unable to update limits";
    } finally {
      busy = false;
    }
  };
</script>

<Modal
  open={Boolean(keyItem)}
  onClose={() => !busy && onClose()}
  title={`Edit limits · ${keyItem?.alias || ""}`}
  description="Updates are applied with POST /key/update."
  width="max-w-md"
>
  <form onsubmit={save}>
    <div class="grid grid-cols-2 gap-3 p-4 sm:p-5">
      <label><span class="field-label flex items-center gap-1.5">Max budget (USD)<InfoTooltip text="Set a value to 0 for no limit." /></span><input class="input" type="number" min="0" step="10" bind:value={form.budget} /></label>
      <label>
        <span class="field-label">Budget duration</span>
        <select class="select" bind:value={form.budgetDuration}>
          <option value="30d">Every 30 days</option><option value="7d">Every 7 days</option><option value="1d">Daily</option><option value="1mo">Monthly</option><option value="">No reset</option>
        </select>
      </label>
      <label><span class="field-label">RPM limit</span><input class="input" type="number" min="0" bind:value={form.rpm} /></label>
      <label><span class="field-label">TPM limit</span><input class="input" type="number" min="0" bind:value={form.tpm} /></label>
      <p class="col-span-2 flex items-center gap-1.5 text-px9 text-zinc-600">Current reported spend: {money(keyItem?.spend || 0, true)}<InfoTooltip text="Set a value to 0 for no limit." label="About limits" /></p>
      {#if error}<p class="col-span-2 rounded-md bg-red-400/[.05] p-2.5 text-px10 text-red-300">{error}</p>{/if}
    </div>
    <footer class="flex flex-col-reverse gap-2 border-t divider px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
      <button type="button" class="btn" onclick={onClose} disabled={busy}>Cancel</button>
      <button class="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save limits"}</button>
    </footer>
  </form>
</Modal>

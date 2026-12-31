<script lang="ts">
  import { Plus, Save } from "@lucide/svelte";
  import type { Budget } from "../types";
  import type { BudgetInput } from "../lib/litellm";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";

  let {
    open,
    budget,
    onClose,
    onSave,
  }: {
    open: boolean;
    budget: Budget | null;
    onClose: () => void;
    onSave: (input: BudgetInput) => Promise<void>;
  } = $props();

  let form = $state<BudgetInput>({ id: "", maxBudget: 0, softBudget: 0, duration: "30d", rpm: 0, tpm: 0, maxParallelRequests: 0, resetAt: "" });
  let busy = $state(false);
  let error = $state("");

  $effect(() => {
    if (!open) return;
    error = "";
    if (budget) {
      const parallel = Number(budget.raw.max_parallel_requests);
      form = {
        id: budget.id,
        maxBudget: budget.maxBudget,
        softBudget: budget.softBudget,
        duration: budget.duration || "30d",
        rpm: budget.rpm,
        tpm: budget.tpm,
        maxParallelRequests: Number.isFinite(parallel) ? parallel : 0,
        resetAt: budget.resetAt,
      };
    } else {
      form = { id: "", maxBudget: 0, softBudget: 0, duration: "30d", rpm: 0, tpm: 0, maxParallelRequests: 0, resetAt: "" };
    }
  });

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (budget && !form.id?.trim()) { error = "Budget ID wajib untuk update."; return; }
    busy = true;
    error = "";
    try {
      await onSave(form);
      onClose();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal menyimpan budget";
    } finally {
      busy = false;
    }
  };
</script>

<Modal
  {open}
  onClose={() => !busy && onClose()}
  title={budget ? `Edit budget · ${budget.name}` : "Create budget"}
  description={budget ? "Kirim perubahan dengan POST /budget/update." : "Buat budget reusable dengan POST /budget/new."}
  width="max-w-xl"
>
  <form onsubmit={submit}>
    <div class="space-y-3.5 p-4 sm:space-y-4 sm:p-5">
      <label class="block">
        <span class="field-label flex items-center gap-1.5">Budget ID {#if !budget}<span class="text-zinc-700">(opsional, auto-generated jika kosong)</span>{/if}<InfoTooltip text="Budget dapat dipakai bersama oleh key, team, atau user lewat field budget_id. Nilai 0 / kosong berarti tanpa limit." /></span>
        <input class="input font-mono text-px11" placeholder="budget-id" bind:value={form.id} disabled={Boolean(budget)} />
      </label>
      <div class="grid grid-cols-2 gap-3">
        <label><span class="field-label">Max budget (USD)</span><input class="input text-px11" type="number" min="0" step="10" bind:value={form.maxBudget} /></label>
        <label><span class="field-label">Soft budget (USD)</span><input class="input text-px11" type="number" min="0" step="10" bind:value={form.softBudget} /></label>
        <label>
          <span class="field-label">Budget duration</span>
          <select class="select text-px11" bind:value={form.duration}>
            <option value="30d">Every 30 days</option><option value="7d">Every 7 days</option><option value="1d">Daily</option><option value="1mo">Monthly</option><option value="">No reset</option>
          </select>
        </label>
        <label><span class="field-label">Max parallel requests</span><input class="input text-px11" type="number" min="0" bind:value={form.maxParallelRequests} /></label>
        <label><span class="field-label">RPM limit</span><input class="input text-px11" type="number" min="0" bind:value={form.rpm} /></label>
        <label><span class="field-label">TPM limit</span><input class="input text-px11" type="number" min="0" bind:value={form.tpm} /></label>
        <label class="col-span-2">
          <span class="field-label">Budget reset at <span class="text-zinc-700">(ISO date, opsional)</span></span>
          <input class="input font-mono text-px11" placeholder="2027-01-01T00:00:00Z" bind:value={form.resetAt} />
        </label>
      </div>
      {#if error}<p class="rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 text-red-300">{error}</p>{/if}
    </div>
    <footer class="flex flex-col-reverse gap-2 border-t divider px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
      <button type="button" class="btn" onclick={onClose} disabled={busy}>Cancel</button>
      <button class="btn btn-primary" type="submit" disabled={busy}>
        {#if busy}<span class="h-3 w-3 animate-spin rounded-full border border-black/30 border-t-black"></span>Saving…
        {:else if budget}<Save size={12} />Save budget
        {:else}<Plus size={12} />Create budget{/if}
      </button>
    </footer>
  </form>
</Modal>

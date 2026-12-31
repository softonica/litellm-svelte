<script lang="ts">
  import { Plus, Save } from "@lucide/svelte";
  import type { Team } from "../types";
  import type { TeamInput } from "../lib/litellm";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";

  let {
    open,
    team,
    models,
    onClose,
    onSave,
  }: {
    open: boolean;
    team: Team | null;
    models: string[];
    onClose: () => void;
    onSave: (input: TeamInput) => Promise<void>;
  } = $props();

  let form = $state<TeamInput>({ alias: "", maxBudget: 0, budgetDuration: "30d", rpm: 0, tpm: 0, models: [], metadata: "{}", blocked: false });
  let busy = $state(false);
  let error = $state("");

  $effect(() => {
    if (!open) return;
    error = "";
    if (team) {
      form = {
        teamId: team.id,
        alias: team.alias,
        maxBudget: team.maxBudget,
        budgetDuration: team.budgetDuration || "30d",
        rpm: team.rpm,
        tpm: team.tpm,
        models: [...team.models],
        metadata: JSON.stringify(team.raw.metadata && typeof team.raw.metadata === "object" ? team.raw.metadata : {}, null, 2),
        blocked: team.blocked,
      };
    } else {
      form = { alias: "", maxBudget: 0, budgetDuration: "30d", rpm: 0, tpm: 0, models: [], metadata: "{}", blocked: false };
    }
  });

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!form.alias.trim()) { error = "Team alias wajib diisi."; return; }
    busy = true;
    error = "";
    try {
      await onSave(form);
      onClose();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal menyimpan team";
    } finally {
      busy = false;
    }
  };
</script>

<Modal
  {open}
  onClose={() => !busy && onClose()}
  title={team ? `Edit team · ${team.alias}` : "Create team"}
  description={team ? "Kirim perubahan dengan POST /team/update." : "Buat team baru dengan POST /team/new."}
  width="max-w-xl"
>
  <form onsubmit={submit}>
    <div class="space-y-3.5 p-4 sm:space-y-4 sm:p-5">
      <div class="grid grid-cols-2 gap-3">
        <label class="col-span-2">
          <span class="field-label">Team alias</span>
          <input class="input text-px11" placeholder="e.g. Data Platform" bind:value={form.alias} />
        </label>
        <label><span class="field-label flex items-center gap-1.5">Max budget (USD)<InfoTooltip text="Nilai 0 / kosong berarti tanpa limit. Anggota team dikelola terpisah lewat tombol Members." /></span><input class="input text-px11" type="number" min="0" step="10" bind:value={form.maxBudget} /></label>
        <label>
          <span class="field-label">Budget duration</span>
          <select class="select text-px11" bind:value={form.budgetDuration}>
            <option value="30d">Every 30 days</option><option value="7d">Every 7 days</option><option value="1d">Daily</option><option value="1mo">Monthly</option><option value="">No reset</option>
          </select>
        </label>
        <label><span class="field-label">RPM limit</span><input class="input text-px11" type="number" min="0" bind:value={form.rpm} /></label>
        <label><span class="field-label">TPM limit</span><input class="input text-px11" type="number" min="0" bind:value={form.tpm} /></label>
      </div>

      <div>
        <div class="mb-2 flex items-center justify-between">
          <span class="flex items-center gap-1.5">
            <span class="field-label mb-0">Model access</span>
            <InfoTooltip text={form.models.length ? `${form.models.length} selected` : "Kosong = team bisa mengakses semua model yang diizinkan."} />
          </span>
          {#if form.models.length > 0}<button type="button" class="text-px9 text-violet-300" onclick={() => (form.models = [])}>Allow all models</button>{/if}
        </div>
        <div class="grid max-h-36 grid-cols-1 gap-1 overflow-y-auto rounded-lg border divider p-2 sm:grid-cols-2">
          {#each models as model (model)}
            <label class="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-px9 text-zinc-400 hover:bg-white/[.025]">
              <input type="checkbox" class="accent-violet-500" value={model} bind:group={form.models} />
              <span class="truncate">{model}</span>
            </label>
          {/each}
        </div>
      </div>

      <label class="block">
        <span class="field-label">Metadata (JSON)</span>
        <textarea class="textarea font-mono text-px10" rows="3" bind:value={form.metadata} spellcheck="false"></textarea>
      </label>

      <label class="flex cursor-pointer items-center gap-2.5 rounded-md border divider p-3">
        <input type="checkbox" class="accent-violet-500" bind:checked={form.blocked} />
        <span class="text-px10 text-zinc-300">Blocked (tolak semua request team ini)</span>
      </label>

      {#if error}<p class="rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 text-red-300">{error}</p>{/if}
    </div>
    <footer class="flex flex-col-reverse gap-2 border-t divider px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
      <button type="button" class="btn" onclick={onClose} disabled={busy}>Cancel</button>
      <button class="btn btn-primary" type="submit" disabled={busy}>
        {#if busy}<span class="h-3 w-3 animate-spin rounded-full border border-black/30 border-t-black"></span>Saving…
        {:else if team}<Save size={12} />Save team
        {:else}<Plus size={12} />Create team{/if}
      </button>
    </footer>
  </form>
</Modal>

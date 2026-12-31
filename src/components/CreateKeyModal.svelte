<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import type { Team, User } from "../types";
  import type { NewKeyInput } from "../lib/litellm";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";

  let {
    open,
    onClose,
    models,
    projects,
    teams = [],
    users = [],
    onCreate,
    onCreated,
  }: {
    open: boolean;
    onClose: () => void;
    models: string[];
    projects: string[];
    teams?: Team[];
    users?: User[];
    onCreate: (input: NewKeyInput) => Promise<string | undefined>;
    onCreated: (secret: string | null) => void;
  } = $props();

  const blankKey: NewKeyInput = { alias: "", models: [], budget: 500, budgetDuration: "30d", rpm: 600, tpm: 200000, project: "", environment: "Production", teamId: "", userId: "" };

  let form = $state<NewKeyInput>({ ...blankKey });
  let busy = $state(false);
  let error = $state("");

  $effect(() => {
    if (open) {
      form = { ...blankKey, models: [] };
      error = "";
    }
  });

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!form.alias.trim()) { error = "Key alias is required."; return; }
    busy = true;
    error = "";
    try {
      const secret = await onCreate({ ...form, alias: form.alias.trim(), project: form.project.trim() || "Unassigned" });
      if (secret) onCreated(secret);
      form = { ...blankKey, models: [] };
      onClose();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Unable to create key";
    } finally {
      busy = false;
    }
  };
</script>

<Modal
  {open}
  onClose={() => !busy && onClose()}
  title="Create virtual key"
  description="Kirim request nyata ke /key/generate pada proxy LiteLLM."
  width="max-w-xl"
>
  <form onsubmit={submit}>
    <div class="space-y-3.5 p-4 sm:space-y-4 sm:p-5">
      <div class="grid grid-cols-2 gap-3">
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">Key alias</span>
          <input class="input text-px11" placeholder="e.g. support-production" bind:value={form.alias} />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">Project</span>
          <input class="input text-px11" list="project-options" placeholder="Unassigned" bind:value={form.project} />
          <datalist id="project-options">{#each projects as project (project)}<option value={project}></option>{/each}</datalist>
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">Team <span class="text-zinc-700">(opsional)</span></span>
          <select class="select text-px11" bind:value={form.teamId}>
            <option value="">No team</option>
            {#each teams as team (team.id)}<option value={team.id}>{team.alias}</option>{/each}
          </select>
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">User <span class="text-zinc-700">(opsional)</span></span>
          <select class="select text-px11" bind:value={form.userId}>
            <option value="">No user</option>
            {#each users as user (user.id)}<option value={user.id}>{user.alias}</option>{/each}
          </select>
        </label>
      </div>
      <div>
        <div class="mb-2 flex items-center justify-between">
          <span class="flex items-center gap-1.5">
            <span class="field-label mb-0">Model access</span>
            <InfoTooltip text={form.models.length ? `${form.models.length} selected · access is restricted to these models` : "No selection grants access to all proxy models allowed by your role."} />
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
      <div class="grid grid-cols-2 gap-3">
        <label><span class="field-label flex items-center gap-1.5">Max budget (USD)<InfoTooltip text="Zero or empty limits mean unlimited. Project and environment are stored in key metadata." /></span><input class="input text-px11" type="number" min="0" step="10" bind:value={form.budget} /></label>
        <label>
          <span class="field-label">Budget duration</span>
          <select class="select text-px11" bind:value={form.budgetDuration}>
            <option value="30d">Every 30 days</option><option value="7d">Every 7 days</option><option value="1d">Daily</option><option value="1mo">Monthly</option><option value="">No reset</option>
          </select>
        </label>
        <label><span class="field-label">RPM limit</span><input class="input text-px11" type="number" min="0" bind:value={form.rpm} /></label>
        <label><span class="field-label">TPM limit</span><input class="input text-px11" type="number" min="0" bind:value={form.tpm} /></label>
        <label class="col-span-2">
          <span class="field-label">Environment</span>
          <select class="select text-px11" bind:value={form.environment}><option>Production</option><option>Staging</option></select>
        </label>
      </div>
      {#if error}<p class="rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 text-red-300">{error}</p>{/if}
    </div>
    <footer class="flex flex-col-reverse gap-2 border-t divider px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
      <button type="button" class="btn" onclick={onClose} disabled={busy}>Cancel</button>
      <button class="btn btn-primary" type="submit" disabled={busy}><Plus size={12} />{busy ? "Creating…" : "Create on proxy"}</button>
    </footer>
  </form>
</Modal>

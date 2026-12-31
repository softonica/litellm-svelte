<script lang="ts">
  import { Plus, Save } from "@lucide/svelte";
  import type { User } from "../types";
  import type { UserInput } from "../lib/litellm";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";

  let {
    open,
    user,
    models,
    onClose,
    onSave,
  }: {
    open: boolean;
    user: User | null;
    models: string[];
    onClose: () => void;
    onSave: (input: UserInput) => Promise<void>;
  } = $props();

  const roles = ["internal_user", "internal_user_viewer", "proxy_admin_viewer", "proxy_admin"];
  let form = $state<UserInput>({
    userId: "", alias: "", email: "", role: "internal_user", maxBudget: 0, budgetDuration: "30d", rpm: 0, tpm: 0, models: [], blocked: false,
  });
  let busy = $state(false);
  let error = $state("");

  $effect(() => {
    if (!open) return;
    error = "";
    if (user) {
      form = {
        userId: user.id,
        alias: user.alias,
        email: user.email,
        role: user.role || "internal_user",
        maxBudget: user.maxBudget,
        budgetDuration: asString(user.raw.budget_duration),
        rpm: user.rpm,
        tpm: user.tpm,
        models: [...user.models],
        blocked: user.blocked,
      };
    } else {
      form = { userId: "", alias: "", email: "", role: "internal_user", maxBudget: 0, budgetDuration: "30d", rpm: 0, tpm: 0, models: [], blocked: false };
    }
  });

  function asString(value: unknown): string {
    return typeof value === "string" ? value : "";
  }

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!user && !form.userId?.trim() && !form.email.trim()) {
      error = "Isi user ID atau email.";
      return;
    }
    busy = true;
    error = "";
    try {
      await onSave(form);
      onClose();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal menyimpan user";
    } finally {
      busy = false;
    }
  };
</script>

<Modal
  {open}
  onClose={() => !busy && onClose()}
  title={user ? `Edit user · ${user.alias}` : "Create user"}
  description={user ? "Kirim perubahan dengan POST /user/update." : "Buat internal user baru dengan POST /user/new."}
  width="max-w-xl"
>
  <form onsubmit={submit}>
    <div class="space-y-3.5 p-4 sm:space-y-4 sm:p-5">
      <div class="grid grid-cols-2 gap-3">
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">User ID {#if !user}<span class="text-zinc-700">(opsional)</span>{/if}</span>
          <input class="input font-mono text-px11" placeholder="auto-generated jika kosong" bind:value={form.userId} disabled={Boolean(user)} />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">User alias</span>
          <input class="input text-px11" placeholder="Nama tampilan" bind:value={form.alias} />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">Email</span>
          <input class="input text-px11" type="email" placeholder="user@example.com" bind:value={form.email} />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">Role</span>
          <select class="select text-px11" bind:value={form.role}>
            {#each roles as role (role)}<option value={role}>{role}</option>{/each}
          </select>
        </label>
      </div>

      <div>
        <div class="mb-2 flex items-center justify-between">
          <span class="flex items-center gap-1.5">
            <span class="field-label mb-0">Model access</span>
            <InfoTooltip text={form.models.length ? `${form.models.length} selected` : "No selection = akses semua model yang diizinkan role."} />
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
        <label><span class="field-label flex items-center gap-1.5">Max budget (USD)<InfoTooltip text="Nilai 0 / kosong berarti tanpa limit. User tidak otomatis dibuatkan key (auto_create_key=false); buat key lewat halaman Virtual keys." /></span><input class="input text-px11" type="number" min="0" step="10" bind:value={form.maxBudget} /></label>
        <label>
          <span class="field-label">Budget duration</span>
          <select class="select text-px11" bind:value={form.budgetDuration}>
            <option value="30d">Every 30 days</option><option value="7d">Every 7 days</option><option value="1d">Daily</option><option value="1mo">Monthly</option><option value="">No reset</option>
          </select>
        </label>
        <label><span class="field-label">RPM limit</span><input class="input text-px11" type="number" min="0" bind:value={form.rpm} /></label>
        <label><span class="field-label">TPM limit</span><input class="input text-px11" type="number" min="0" bind:value={form.tpm} /></label>
      </div>

      <label class="flex cursor-pointer items-center gap-2.5 rounded-md border divider p-3">
        <input type="checkbox" class="accent-violet-500" bind:checked={form.blocked} />
        <span class="text-px10 text-zinc-300">Blocked (tolak semua request user ini)</span>
      </label>

      {#if error}<p class="rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 text-red-300">{error}</p>{/if}
    </div>
    <footer class="flex flex-col-reverse gap-2 border-t divider px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
      <button type="button" class="btn" onclick={onClose} disabled={busy}>Cancel</button>
      <button class="btn btn-primary" type="submit" disabled={busy}>
        {#if busy}<span class="h-3 w-3 animate-spin rounded-full border border-black/30 border-t-black"></span>Saving…
        {:else if user}<Save size={12} />Save user
        {:else}<Plus size={12} />Create user{/if}
      </button>
    </footer>
  </form>
</Modal>

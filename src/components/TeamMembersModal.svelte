<script lang="ts">
  import { Plus, Trash2, Users } from "@lucide/svelte";
  import type { Team } from "../types";
  import type { TeamMemberInput } from "../lib/litellm";
  import Modal from "./Modal.svelte";

  let {
    open,
    team,
    onClose,
    onAdd,
    onRemove,
  }: {
    open: boolean;
    team: Team | null;
    onClose: () => void;
    onAdd: (input: TeamMemberInput) => Promise<void>;
    onRemove: (member: { userId?: string; email?: string }) => Promise<void>;
  } = $props();

  let userId = $state("");
  let email = $state("");
  let role = $state("user");
  let maxBudget = $state(0);
  let busy = $state(false);
  let error = $state("");

  $effect(() => {
    if (open) { userId = ""; email = ""; role = "user"; maxBudget = 0; error = ""; }
  });

  const add = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!team) return;
    if (!userId.trim() && !email.trim()) { error = "Isi user ID atau email."; return; }
    busy = true;
    error = "";
    try {
      await onAdd({ teamId: team.id, userId: userId.trim() || undefined, email: email.trim() || undefined, role, maxBudget: maxBudget || undefined });
      userId = "";
      email = "";
      maxBudget = 0;
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal menambah member";
    } finally {
      busy = false;
    }
  };

  const remove = async (member: { userId?: string; email?: string }) => {
    if (!team) return;
    busy = true;
    error = "";
    try {
      await onRemove(member);
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal menghapus member";
    } finally {
      busy = false;
    }
  };
</script>

<Modal
  {open}
  onClose={() => !busy && onClose()}
  title={`Members · ${team?.alias || ""}`}
  description={team ? `Team ID: ${team.id}` : undefined}
  width="max-w-xl"
>
  <div class="space-y-4 p-4 sm:p-5">
    <form onsubmit={add} class="rounded-lg border divider bg-white/[.012] p-3">
      <div class="mb-2 flex items-center gap-2 text-px10 font-medium text-zinc-300"><Users size={12} class="text-violet-300" />Add member</div>
      <div class="grid grid-cols-2 gap-2">
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">User ID</span>
          <input class="input text-px11" placeholder="user id" bind:value={userId} />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label">atau Email</span>
          <input class="input text-px11" type="email" placeholder="user@example.com" bind:value={email} />
        </label>
        <label>
          <span class="field-label">Role</span>
          <select class="select text-px11" bind:value={role}><option value="user">user</option><option value="admin">admin</option></select>
        </label>
        <label>
          <span class="field-label">Max budget in team (USD)</span>
          <input class="input text-px11" type="number" min="0" bind:value={maxBudget} />
        </label>
      </div>
      {#if error}<p class="mt-2 rounded-md bg-red-400/[.06] p-2 text-px10 text-red-300">{error}</p>{/if}
      <button class="btn btn-primary btn-sm mt-3" type="submit" disabled={busy}><Plus size={11} />{busy ? "Working…" : "Add member"}</button>
    </form>

    <section>
      <h3 class="mb-2 text-px10 font-medium text-zinc-300">Current members ({team?.members.length || 0})</h3>
      {#if team?.members.length}
        <div class="overflow-hidden rounded-lg border divider">
          {#each team.members as member (member.userId)}
            <div class="flex items-center gap-2 border-b divider px-3 py-2.5 last:border-0">
              <div class="min-w-0 flex-1">
                <p class="truncate text-px10 text-zinc-200">{member.userId}</p>
                <p class="truncate text-px8 text-zinc-600">{member.email || "no email"} · role {member.role}{member.maxBudget ? ` · budget ${member.maxBudget}` : ""}</p>
              </div>
              <button class="btn btn-icon btn-sm btn-danger border-transparent bg-transparent" onclick={() => remove({ userId: member.userId, email: member.email })} disabled={busy} aria-label={`Remove ${member.userId}`}><Trash2 size={11} /></button>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted rounded-lg border divider p-4 text-center text-px10">Team ini belum punya member.</p>
      {/if}
    </section>
  </div>
</Modal>

<script lang="ts">
  import { Check, Pencil, Plus, Trash2, UserRound } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData, User } from "../types";
  import { createUser, deleteUser, updateUser, type UserInput } from "../lib/litellm";
  import { compactNumber, dateLabel, money } from "../lib/format";
  import EmptyState from "./EmptyState.svelte";
  import FilterPanel from "./FilterPanel.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import HealthDot from "./HealthDot.svelte";
  import Modal from "./Modal.svelte";
  import SearchField from "./SearchField.svelte";
  import UserFormModal from "./UserFormModal.svelte";

  let {
    data,
    config,
    onReload,
    onNotify,
  }: {
    data: DashboardData;
    config: ConnectionConfig;
    onReload: () => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  let search = $state("");
  let role = $state("all");
  let createOpen = $state(false);
  let editUser = $state<User | null>(null);
  let deleteTarget = $state<User | null>(null);
  let deleting = $state(false);
  let actionError = $state("");

  const modelNames = $derived(data.models.map((model) => model.name));
  const roles = $derived([...new Set(data.users.map((user) => user.role))].sort());
  const filtered = $derived(
    data.users.filter((user) => {
      if (role !== "all" && user.role !== role) return false;
      const query = search.toLowerCase();
      return !query || `${user.id} ${user.alias} ${user.email} ${user.role}`.toLowerCase().includes(query);
    }),
  );
  const activeUserFilters = $derived(role !== "all" ? 1 : 0);
  const clearUserFilters = () => { role = "all"; };
  const totalSpend = $derived(data.users.reduce((sum, user) => sum + user.spend, 0));
  const admins = $derived(data.users.filter((user) => user.role.includes("admin")).length);
  const withBudget = $derived(data.users.filter((user) => user.maxBudget > 0).length);
  const summaryCards = $derived([
    { label: "Total users", value: data.users.length.toLocaleString(), hint: `${admins} admin roles` },
    { label: "User spend", value: money(totalSpend, true), hint: "Reported by LiteLLM" },
    { label: "Budgeted users", value: withBudget.toLocaleString(), hint: `${data.users.length - withBudget} uncapped` },
    { label: "Teams linked", value: data.teams.length.toLocaleString(), hint: "Available in Teams page" },
  ]);

  const saveUser = async (input: UserInput) => {
    if (editUser) {
      await updateUser(config, input);
      onNotify("User updated on LiteLLM", "success");
    } else {
      await createUser(config, input);
      onNotify("User created on LiteLLM", "success");
    }
    await onReload();
  };

  const removeUser = async () => {
    if (!deleteTarget) return;
    deleting = true;
    actionError = "";
    try {
      await deleteUser(config, deleteTarget.id);
      onNotify("User deleted from LiteLLM", "success");
      deleteTarget = null;
      await onReload();
    } catch (reason) {
      actionError = reason instanceof Error ? reason.message : "Gagal menghapus user";
    } finally {
      deleting = false;
    }
  };
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 grid grid-cols-2 gap-2.5 sm:mb-3 sm:gap-3 lg:grid-cols-4">
    {#each summaryCards as item, index (item.label)}
      <div class="panel p-3 sm:p-4" style={`--stagger:${index}`}>
        <div class="flex items-center justify-between gap-2">
          <p class="flex min-w-0 items-center gap-1.5 text-px9 text-zinc-500">
            <span class="truncate">{item.label}</span>
            <InfoTooltip text={item.hint} />
          </p>
          <UserRound size={12} class="flex-none text-zinc-600" />
        </div>
        <p class="tabular mt-2 text-px15 font-medium tracking-tight text-zinc-100 sm:text-px17">{item.value}</p>
      </div>
    {/each}
  </section>

  <section class="stagger-in panel overflow-hidden" style="--stagger:1">
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:p-3 md:flex-row md:items-center">
      <SearchField bind:value={search} placeholder="Search user ID, alias, email, role…" class="flex-1 md:max-w-sm" />
      <div class="flex items-center gap-2 md:ml-auto">
        <InfoTooltip text="Management operations dikirim langsung ke LiteLLM (/user/*)." />
        <button class="btn btn-primary h-8 text-px10" onclick={() => (createOpen = true)}><Plus size={12} />Create user</button>
      </div>
    </div>
    <FilterPanel activeCount={activeUserFilters} onReset={clearUserFilters}>
      <label class="block sm:max-w-[220px]">
        <span class="filter-label">Role</span>
        <select class="select h-8 text-px10" bind:value={role}>
          <option value="all">All roles</option>
          {#each roles as item (item)}<option value={item}>{item}</option>{/each}
        </select>
      </label>
    </FilterPanel>

    {#if filtered.length}
      <div class="table-wrap">
        <table class="data-table min-w-[1040px]">
          <thead>
            <tr><th>User</th><th>Role</th><th>Teams</th><th>Models</th><th>Spend / budget</th><th>Rate limits</th><th>Created</th><th>Status</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {#each filtered as user (user.id)}
              {const used = $derived(user.maxBudget ? Math.min(100, (user.spend / user.maxBudget) * 100) : 0)}
              <tr>
                <td>
                  <div class="flex items-center gap-2.5">
                    <span class="grid h-7 w-7 place-items-center rounded-md bg-violet-400/[.08] text-violet-300"><UserRound size={12} /></span>
                    <div>
                      <p class="text-px105 font-medium text-zinc-200">{user.alias}</p>
                      <p class="font-mono text-px8 text-zinc-600">{user.id}{user.email ? ` · ${user.email}` : ""}</p>
                    </div>
                  </div>
                </td>
                <td><span class={`badge ${user.role.includes("admin") ? "text-violet-300" : ""}`}>{user.role}</span></td>
                <td>
                  {#if user.teams.length}
                    <div class="flex max-w-[150px] flex-wrap gap-1">
                      {#each user.teams.slice(0, 2) as team (team)}<span class="badge max-w-[100px] truncate">{team}</span>{/each}
                      {#if user.teams.length > 2}<span class="text-px9 text-zinc-500">+{user.teams.length - 2}</span>{/if}
                    </div>
                  {:else}
                    <span class="text-px9 text-zinc-600">No team</span>
                  {/if}
                </td>
                <td>
                  {#if user.models.length}
                    <span class="badge">{user.models.length} models</span>
                  {:else}
                    <span class="badge text-amber-300">All models</span>
                  {/if}
                </td>
                <td>
                  <div class="w-32">
                    <div class="flex justify-between text-px9"><span class="text-zinc-300">{money(user.spend, true)}</span><span class="text-zinc-600">{user.maxBudget ? money(user.maxBudget) : "No limit"}</span></div>
                    {#if user.maxBudget > 0}<div class="progress-track mt-1.5"><div class={`progress-fill ${used >= 90 ? "bg-red-400" : used >= 80 ? "bg-amber-400" : ""}`} style={`width:${used}%`}></div></div>{/if}
                  </div>
                </td>
                <td><p class="text-px9 text-zinc-400">{user.rpm ? `${compactNumber(user.rpm, 1)} RPM` : "No RPM limit"}</p><p class="text-px8 text-zinc-600">{user.tpm ? `${compactNumber(user.tpm, 1)} TPM` : "No TPM limit"}</p></td>
                <td class="text-px10 text-zinc-400">{dateLabel(user.createdAt)}</td>
                <td><span class={`badge ${user.blocked ? "text-red-300" : "text-emerald-300"}`}><HealthDot status={user.blocked ? "unhealthy" : "active"} />{user.blocked ? "blocked" : "active"}</span></td>
                <td>
                  <div class="flex justify-end gap-1">
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Edit user" onclick={() => (editUser = user)} aria-label={`Edit ${user.alias}`}><Pencil size={11} /></button>
                    <button class="btn btn-icon btn-sm btn-danger border-transparent bg-transparent" title="Delete user" onclick={() => { actionError = ""; deleteTarget = user; }} aria-label={`Delete ${user.alias}`}><Trash2 size={11} /></button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={UserRound} title="No users found" description="Buat user baru atau ubah filter pencarian.">
        <button class="btn btn-primary btn-sm" onclick={() => (createOpen = true)}><Plus size={11} />Create user</button>
      </EmptyState>
    {/if}
    <div class="border-t divider px-4 py-2.5 text-px9 text-zinc-600">{filtered.length} of {data.users.length} users loaded from /user/list</div>
  </section>

  <UserFormModal open={createOpen} user={null} models={modelNames} onClose={() => (createOpen = false)} onSave={saveUser} />
  <UserFormModal open={Boolean(editUser)} user={editUser} models={modelNames} onClose={() => (editUser = null)} onSave={saveUser} />

  <Modal open={Boolean(deleteTarget)} onClose={() => !deleting && (deleteTarget = null)} title="Delete user?" description="User akan dihapus dari LiteLLM (POST /user/delete)." width="max-w-md">
    <div class="p-4 sm:p-5">
      <div class="inset-panel p-3">
        <p class="text-px11 font-medium text-zinc-200">{deleteTarget?.alias}</p>
        <p class="mt-1 font-mono text-px9 text-zinc-600">{deleteTarget?.id}</p>
      </div>
      {#if actionError}<p class="mt-3 rounded-md bg-red-400/[.06] p-2 text-px10 text-red-300">{actionError}</p>{/if}
      <p class="muted mt-3 text-px10 leading-relaxed">Tindakan ini tidak bisa dibatalkan. Key milik user mungkin perlu dihapus/diassign ulang terpisah.</p>
      <div class="mt-4 flex flex-col-reverse gap-2 sm:mt-5 sm:flex-row sm:justify-end">
        <button class="btn" onclick={() => (deleteTarget = null)} disabled={deleting}>Cancel</button>
        <button class="btn btn-danger" onclick={removeUser} disabled={deleting}><Trash2 size={12} />{deleting ? "Deleting…" : "Delete user"}</button>
      </div>
    </div>
  </Modal>
</div>

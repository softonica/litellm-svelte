<script lang="ts">
  import { Pencil, Plus, Search, Trash2, Users, X } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData, Team } from "../types";
  import {
    addTeamMember, createTeam, deleteTeam, removeTeamMember, updateTeam,
    type TeamInput, type TeamMemberInput,
  } from "../lib/litellm";
  import { compactNumber, dateLabel, money } from "../lib/format";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import HealthDot from "./HealthDot.svelte";
  import Modal from "./Modal.svelte";
  import TeamFormModal from "./TeamFormModal.svelte";
  import TeamMembersModal from "./TeamMembersModal.svelte";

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
  let createOpen = $state(false);
  let editTeam = $state<Team | null>(null);
  let membersTeam = $state<Team | null>(null);
  let deleteTarget = $state<Team | null>(null);
  let deleting = $state(false);
  let actionError = $state("");

  const modelNames = $derived(data.models.map((model) => model.name));
  const filtered = $derived(
    data.teams.filter((team) => {
      const query = search.toLowerCase();
      return !query || `${team.id} ${team.alias}`.toLowerCase().includes(query);
    }),
  );
  const totalSpend = $derived(data.teams.reduce((sum, team) => sum + team.spend, 0));
  const totalMembers = $derived(data.teams.reduce((sum, team) => sum + team.members.length, 0));
  const budgeted = $derived(data.teams.filter((team) => team.maxBudget > 0).length);
  const summaryCards = $derived([
    { label: "Teams", value: data.teams.length.toLocaleString(), hint: `${budgeted} with budget cap` },
    { label: "Team spend", value: money(totalSpend, true), hint: "Reported by LiteLLM" },
    { label: "Members", value: totalMembers.toLocaleString(), hint: "Across loaded teams" },
    { label: "Model groups", value: data.models.length.toLocaleString(), hint: "Available for assignment" },
  ]);

  const saveTeam = async (input: TeamInput) => {
    if (editTeam) {
      await updateTeam(config, input);
      onNotify("Team updated on LiteLLM", "success");
    } else {
      await createTeam(config, input);
      onNotify("Team created on LiteLLM", "success");
    }
    await onReload();
  };

  const addMember = async (input: TeamMemberInput) => {
    await addTeamMember(config, input);
    onNotify("Member added to team", "success");
    await onReload();
    membersTeam = data.teams.find((team) => team.id === input.teamId) || membersTeam;
  };

  const removeMember = async (member: { userId?: string; email?: string }) => {
    if (!membersTeam) return;
    const teamId = membersTeam.id;
    await removeTeamMember(config, { teamId, ...member });
    onNotify("Member removed from team", "success");
    await onReload();
    membersTeam = data.teams.find((team) => team.id === teamId) || null;
  };

  const removeTeam = async () => {
    if (!deleteTarget) return;
    deleting = true;
    actionError = "";
    try {
      await deleteTeam(config, deleteTarget.id);
      onNotify("Team deleted from LiteLLM", "success");
      deleteTarget = null;
      await onReload();
    } catch (reason) {
      actionError = reason instanceof Error ? reason.message : "Gagal menghapus team";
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
          <Users size={12} class="flex-none text-zinc-600" />
        </div>
        <p class="tabular mt-2 text-px15 font-medium tracking-tight text-zinc-100 sm:text-px17">{item.value}</p>
      </div>
    {/each}
  </section>

  <section class="stagger-in panel overflow-hidden" style="--stagger:1">
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:p-3 md:flex-row md:items-center">
      <div class="relative flex-1 md:max-w-sm">
        <Search size={12} class="absolute left-3 top-2.5 text-zinc-600" />
        <input class="input h-8 pl-8 pr-8 text-px10" placeholder="Search team alias or ID…" bind:value={search} />
        {#if search}<button class="absolute right-2.5 top-2.5 text-zinc-500" onclick={() => (search = "")} aria-label="Clear search"><X size={12} /></button>{/if}
      </div>
      <div class="flex items-center gap-2 md:ml-auto">
        <InfoTooltip text="Management operations dikirim langsung ke LiteLLM (/team/*)." />
        <button class="btn btn-primary h-8 text-px10" onclick={() => (createOpen = true)}><Plus size={12} />Create team</button>
      </div>
    </div>

    {#if filtered.length}
      <div class="table-wrap">
        <table class="data-table min-w-[1000px]">
          <thead>
            <tr><th>Team</th><th>Members</th><th>Models</th><th>Spend / budget</th><th>Rate limits</th><th>Created</th><th>Status</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {#each filtered as team (team.id)}
              {const used = $derived(team.maxBudget ? Math.min(100, (team.spend / team.maxBudget) * 100) : 0)}
              <tr>
                <td>
                  <div class="flex items-center gap-2.5">
                    <span class="grid h-7 w-7 place-items-center rounded-md bg-violet-400/[.08] text-violet-300"><Users size={12} /></span>
                    <div><p class="text-px105 font-medium text-zinc-200">{team.alias}</p><p class="font-mono text-px8 text-zinc-600">{team.id}</p></div>
                  </div>
                </td>
                <td>
                  <button class="badge text-violet-300" onclick={() => (membersTeam = team)}>{team.members.length} member{team.members.length === 1 ? "" : "s"}</button>
                </td>
                <td>
                  {#if team.models.length}
                    <div class="flex max-w-[180px] flex-wrap gap-1">
                      {#each team.models.slice(0, 2) as model (model)}<span class="badge max-w-[110px] truncate">{model}</span>{/each}
                      {#if team.models.length > 2}<span class="text-px9 text-zinc-500">+{team.models.length - 2}</span>{/if}
                    </div>
                  {:else}
                    <span class="badge text-amber-300">All models</span>
                  {/if}
                </td>
                <td>
                  <div class="w-32">
                    <div class="flex justify-between text-px9"><span class="text-zinc-300">{money(team.spend, true)}</span><span class="text-zinc-600">{team.maxBudget ? money(team.maxBudget) : "No limit"}</span></div>
                    {#if team.maxBudget > 0}<div class="progress-track mt-1.5"><div class={`progress-fill ${used >= 90 ? "bg-red-400" : used >= 80 ? "bg-amber-400" : ""}`} style={`width:${used}%`}></div></div>{/if}
                  </div>
                </td>
                <td><p class="text-px9 text-zinc-400">{team.rpm ? `${compactNumber(team.rpm, 1)} RPM` : "No RPM limit"}</p><p class="text-px8 text-zinc-600">{team.tpm ? `${compactNumber(team.tpm, 1)} TPM` : "No TPM limit"}</p></td>
                <td class="text-px10 text-zinc-400">{dateLabel(team.createdAt)}</td>
                <td><span class={`badge ${team.blocked ? "text-red-300" : "text-emerald-300"}`}><HealthDot status={team.blocked ? "unhealthy" : "active"} />{team.blocked ? "blocked" : "active"}</span></td>
                <td>
                  <div class="flex justify-end gap-1">
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Manage members" onclick={() => (membersTeam = team)} aria-label={`Members of ${team.alias}`}><Users size={11} /></button>
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Edit team" onclick={() => (editTeam = team)} aria-label={`Edit ${team.alias}`}><Pencil size={11} /></button>
                    <button class="btn btn-icon btn-sm btn-danger border-transparent bg-transparent" title="Delete team" onclick={() => { actionError = ""; deleteTarget = team; }} aria-label={`Delete ${team.alias}`}><Trash2 size={11} /></button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={Users} title="No teams found" description="Buat team baru untuk mengelompokkan user, key, budget dan akses model.">
        <button class="btn btn-primary btn-sm" onclick={() => (createOpen = true)}><Plus size={11} />Create team</button>
      </EmptyState>
    {/if}
    <div class="border-t divider px-4 py-2.5 text-px9 text-zinc-600">{filtered.length} of {data.teams.length} teams loaded from /team/list</div>
  </section>

  <TeamFormModal open={createOpen} team={null} models={modelNames} onClose={() => (createOpen = false)} onSave={saveTeam} />
  <TeamFormModal open={Boolean(editTeam)} team={editTeam} models={modelNames} onClose={() => (editTeam = null)} onSave={saveTeam} />
  <TeamMembersModal open={Boolean(membersTeam)} team={membersTeam} onClose={() => (membersTeam = null)} onAdd={addMember} onRemove={removeMember} />

  <Modal open={Boolean(deleteTarget)} onClose={() => !deleting && (deleteTarget = null)} title="Delete team?" description="Team akan dihapus dari LiteLLM (POST /team/delete)." width="max-w-md">
    <div class="p-4 sm:p-5">
      <div class="inset-panel p-3">
        <p class="text-px11 font-medium text-zinc-200">{deleteTarget?.alias}</p>
        <p class="mt-1 font-mono text-px9 text-zinc-600">{deleteTarget?.id}</p>
      </div>
      {#if actionError}<p class="mt-3 rounded-md bg-red-400/[.06] p-2 text-px10 text-red-300">{actionError}</p>{/if}
      <p class="muted mt-3 text-px10 leading-relaxed">Tindakan ini tidak bisa dibatalkan. Key dan user yang terkait team mungkin perlu diperbarui.</p>
      <div class="mt-4 flex flex-col-reverse gap-2 sm:mt-5 sm:flex-row sm:justify-end">
        <button class="btn" onclick={() => (deleteTarget = null)} disabled={deleting}>Cancel</button>
        <button class="btn btn-danger" onclick={removeTeam} disabled={deleting}><Trash2 size={12} />{deleting ? "Deleting…" : "Delete team"}</button>
      </div>
    </div>
  </Modal>
</div>

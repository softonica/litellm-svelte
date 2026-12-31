<script lang="ts">
  import { Gauge, Pencil, Plus, Search, Trash2, X } from "@lucide/svelte";
  import type { Budget, ConnectionConfig, DashboardData } from "../types";
  import { createBudget, deleteBudget, updateBudget, type BudgetInput } from "../lib/litellm";
  import { dateLabel, money } from "../lib/format";
  import BudgetFormModal from "./BudgetFormModal.svelte";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";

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
  let editBudget = $state<Budget | null>(null);
  let deleteTarget = $state<Budget | null>(null);
  let deleting = $state(false);
  let actionError = $state("");

  const filtered = $derived(
    data.budgets.filter((budget) => {
      const query = search.toLowerCase();
      return !query || `${budget.id} ${budget.name}`.toLowerCase().includes(query);
    }),
  );
  const totalMax = $derived(data.budgets.reduce((sum, budget) => sum + budget.maxBudget, 0));
  const totalSoft = $derived(data.budgets.reduce((sum, budget) => sum + budget.softBudget, 0));
  const withReset = $derived(data.budgets.filter((budget) => budget.resetAt).length);
  const limited = $derived(data.budgets.filter((budget) => budget.rpm > 0 || budget.tpm > 0).length);
  const summaryCards = $derived([
    { label: "Budgets", value: data.budgets.length.toLocaleString(), hint: `${data.budgets.filter((budget) => budget.maxBudget > 0).length} with max cap` },
    { label: "Total max budget", value: money(totalMax, true), hint: `Soft total ${money(totalSoft, true)}` },
    { label: "Scheduled resets", value: withReset.toLocaleString(), hint: "budget_reset_at configured" },
    { label: "Rate-limited", value: limited.toLocaleString(), hint: "Budgets with RPM/TPM limits" },
  ]);

  const saveBudget = async (input: BudgetInput) => {
    if (editBudget) {
      await updateBudget(config, input);
      onNotify("Budget updated on LiteLLM", "success");
    } else {
      await createBudget(config, input);
      onNotify("Budget created on LiteLLM", "success");
    }
    await onReload();
  };

  const removeBudget = async () => {
    if (!deleteTarget) return;
    deleting = true;
    actionError = "";
    try {
      await deleteBudget(config, deleteTarget.id);
      onNotify("Budget deleted from LiteLLM", "success");
      deleteTarget = null;
      await onReload();
    } catch (reason) {
      actionError = reason instanceof Error ? reason.message : "Gagal menghapus budget";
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
          <Gauge size={12} class="flex-none text-zinc-600" />
        </div>
        <p class="tabular mt-2 text-px15 font-medium tracking-tight text-zinc-100 sm:text-px17">{item.value}</p>
      </div>
    {/each}
  </section>

  <section class="stagger-in panel overflow-hidden" style="--stagger:1">
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:p-3 md:flex-row md:items-center">
      <div class="relative flex-1 md:max-w-sm">
        <Search size={12} class="absolute left-3 top-2.5 text-zinc-600" />
        <input class="input h-8 pl-8 pr-8 text-px10" placeholder="Search budget ID or name…" bind:value={search} />
        {#if search}<button class="absolute right-2.5 top-2.5 text-zinc-500" onclick={() => (search = "")} aria-label="Clear search"><X size={12} /></button>{/if}
      </div>
      <div class="flex items-center gap-2 md:ml-auto">
        <InfoTooltip text="Budget objects dari /budget/list. Bisa dipasang ke key/team/user via budget_id." />
        <button class="btn btn-primary h-8 text-px10" onclick={() => (createOpen = true)}><Plus size={12} />Create budget</button>
      </div>
    </div>

    {#if filtered.length}
      <div class="table-wrap">
        <table class="data-table min-w-[900px]">
          <thead>
            <tr><th>Budget</th><th>Max / soft budget</th><th>Duration</th><th>Reset at</th><th>RPM</th><th>TPM</th><th>Created</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {#each filtered as budget (budget.id)}
              <tr>
                <td>
                  <div class="flex items-center gap-2.5">
                    <span class="grid h-7 w-7 place-items-center rounded-md bg-violet-400/[.08] text-violet-300"><Gauge size={12} /></span>
                    <div><p class="text-px105 font-medium text-zinc-200">{budget.name}</p><p class="font-mono text-px8 text-zinc-600">{budget.id}</p></div>
                  </div>
                </td>
                <td>
                  <p class="text-px10 text-zinc-300">{budget.maxBudget ? money(budget.maxBudget) : "No max budget"}</p>
                  <p class="text-px8 text-zinc-600">{budget.softBudget ? `Soft ${money(budget.softBudget)}` : "No soft budget"}</p>
                </td>
                <td class="text-px10 text-zinc-400">{budget.duration || "No reset"}</td>
                <td class="text-px10 text-zinc-400">{budget.resetAt ? new Date(budget.resetAt).toLocaleString() : "—"}</td>
                <td class="text-px10 text-zinc-300">{budget.rpm ? budget.rpm.toLocaleString() : "∞"}</td>
                <td class="text-px10 text-zinc-300">{budget.tpm ? budget.tpm.toLocaleString() : "∞"}</td>
                <td class="text-px10 text-zinc-400">{dateLabel(String(budget.raw.created_at || ""))}</td>
                <td>
                  <div class="flex justify-end gap-1">
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Edit budget" onclick={() => (editBudget = budget)} aria-label={`Edit ${budget.name}`}><Pencil size={11} /></button>
                    <button class="btn btn-icon btn-sm btn-danger border-transparent bg-transparent" title="Delete budget" onclick={() => { actionError = ""; deleteTarget = budget; }} aria-label={`Delete ${budget.name}`}><Trash2 size={11} /></button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={Gauge} title="No budgets found" description="Buat budget reusable untuk mengatur batas spend dan rate limit yang bisa dipakai lintas key/team/user.">
        <button class="btn btn-primary btn-sm" onclick={() => (createOpen = true)}><Plus size={11} />Create budget</button>
      </EmptyState>
    {/if}
    <div class="border-t divider px-4 py-2.5 text-px9 text-zinc-600">{filtered.length} of {data.budgets.length} budgets loaded from /budget/list</div>
  </section>

  <BudgetFormModal open={createOpen} budget={null} onClose={() => (createOpen = false)} onSave={saveBudget} />
  <BudgetFormModal open={Boolean(editBudget)} budget={editBudget} onClose={() => (editBudget = null)} onSave={saveBudget} />

  <Modal open={Boolean(deleteTarget)} onClose={() => !deleting && (deleteTarget = null)} title="Delete budget?" description="Budget akan dihapus dari LiteLLM (POST /budget/delete)." width="max-w-md">
    <div class="p-4 sm:p-5">
      <div class="inset-panel p-3">
        <p class="text-px11 font-medium text-zinc-200">{deleteTarget?.name}</p>
        <p class="mt-1 font-mono text-px9 text-zinc-600">{deleteTarget?.id}</p>
      </div>
      {#if actionError}<p class="mt-3 rounded-md bg-red-400/[.06] p-2 text-px10 text-red-300">{actionError}</p>{/if}
      <p class="muted mt-3 text-px10 leading-relaxed">Key, team, atau user yang memakai budget ini mungkin kehilangan batas spend-nya.</p>
      <div class="mt-4 flex flex-col-reverse gap-2 sm:mt-5 sm:flex-row sm:justify-end">
        <button class="btn" onclick={() => (deleteTarget = null)} disabled={deleting}>Cancel</button>
        <button class="btn btn-danger" onclick={removeBudget} disabled={deleting}><Trash2 size={12} />{deleting ? "Deleting…" : "Delete budget"}</button>
      </div>
    </div>
  </Modal>
</div>

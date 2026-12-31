<script lang="ts">
  import { Pencil, Plus, Route, Search, Trash2, X } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData, PassThroughEndpoint } from "../types";
  import { createPassThrough, deletePassThrough, updatePassThrough, type PassThroughInput } from "../lib/litellm";
  import { money } from "../lib/format";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";
  import PassThroughFormModal from "./PassThroughFormModal.svelte";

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
  let editEndpoint = $state<PassThroughEndpoint | null>(null);
  let deleteTarget = $state<PassThroughEndpoint | null>(null);
  let deleting = $state(false);
  let actionError = $state("");

  const filtered = $derived(
    data.passThroughEndpoints.filter((endpoint) => {
      const query = search.trim().toLowerCase();
      return !query || `${endpoint.displayName} ${endpoint.path} ${endpoint.target}`.toLowerCase().includes(query);
    }),
  );

  const saveEndpoint = async (input: PassThroughInput) => {
    if (editEndpoint) {
      await updatePassThrough(config, input);
      onNotify("Pass-through endpoint updated", "success");
    } else {
      await createPassThrough(config, input);
      onNotify("Pass-through endpoint created", "success");
    }
    await onReload();
  };

  const removeEndpoint = async () => {
    if (!deleteTarget) return;
    deleting = true;
    actionError = "";
    try {
      await deletePassThrough(config, deleteTarget.id);
      onNotify("Pass-through endpoint deleted", "success");
      deleteTarget = null;
      await onReload();
    } catch (reason) {
      actionError = reason instanceof Error ? reason.message : "Gagal menghapus endpoint";
    } finally {
      deleting = false;
    }
  };
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 grid grid-cols-2 gap-2.5 sm:mb-3 sm:gap-3 lg:grid-cols-4">
    {#each [{ label: "Pass-through endpoints", value: data.passThroughEndpoints.length.toLocaleString(), hint: "Loaded from /config/pass_through_endpoint" }, { label: "Authenticated", value: data.passThroughEndpoints.filter((item) => item.auth).length.toLocaleString(), hint: "Require auth by default" }, { label: "Subpath forwarding", value: data.passThroughEndpoints.filter((item) => item.includeSubpath).length.toLocaleString(), hint: "include_subpath enabled" }, { label: "Costed endpoints", value: data.passThroughEndpoints.filter((item) => item.costPerRequest > 0).length.toLocaleString(), hint: "cost_per_request > 0" }] as item, index (item.label)}
      <div class="panel p-3 sm:p-4" style={`--stagger:${index}`}>
        <p class="flex min-w-0 items-center gap-1.5 text-px9 text-zinc-500">
          <span class="truncate">{item.label}</span>
          <InfoTooltip text={item.hint} />
        </p>
        <p class="tabular mt-2 truncate text-px15 font-medium tracking-tight text-zinc-100 sm:text-px17">{item.value}</p>
      </div>
    {/each}
  </section>

  <section class="stagger-in panel overflow-hidden" style="--stagger:1">
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:p-3 md:flex-row md:items-center">
      <div class="relative flex-1 md:max-w-sm">
        <Search size={12} class="absolute left-3 top-2.5 text-zinc-600" />
        <input class="input h-8 pl-8 pr-8 text-px10" placeholder="Search path, name or target…" bind:value={search} />
        {#if search}<button class="absolute right-2.5 top-2.5 text-zinc-500" onclick={() => (search = "")} aria-label="Clear search"><X size={12} /></button>{/if}
      </div>
      <div class="flex items-center gap-2 md:ml-auto">
        <InfoTooltip text="Pass-through endpoints diteruskan ke URL eksternal oleh LiteLLM (/config/pass_through_endpoint)." />
        <button class="btn btn-primary h-8 text-px10" onclick={() => (createOpen = true)}><Plus size={12} />Create endpoint</button>
      </div>
    </div>

    {#if filtered.length}
      <div class="table-wrap">
        <table class="data-table min-w-[1040px]">
          <thead>
            <tr><th>Endpoint</th><th>Path</th><th>Target</th><th>Methods</th><th>Auth</th><th>Cost / request</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {#each filtered as endpoint (endpoint.id)}
              <tr>
                <td>
                  <div class="flex items-center gap-2.5">
                    <span class="grid h-7 w-7 place-items-center rounded-md bg-violet-400/[.08] text-violet-300"><Route size={12} /></span>
                    <div><p class="text-px105 font-medium text-zinc-200">{endpoint.displayName}</p><p class="font-mono text-px8 text-zinc-600">{endpoint.id}</p></div>
                  </div>
                </td>
                <td class="font-mono text-px10 text-zinc-300">{endpoint.path}</td>
                <td><p class="max-w-[260px] truncate font-mono text-px9 text-zinc-400">{endpoint.target}</p></td>
                <td><div class="flex flex-wrap gap-1">{#each endpoint.methods as method (method)}<span class="badge">{method}</span>{/each}</div></td>
                <td><span class={`badge ${endpoint.auth ? "text-emerald-300" : "text-amber-300"}`}>{endpoint.auth ? "auth" : "no auth"}</span></td>
                <td class="text-px10 text-zinc-300">{endpoint.costPerRequest ? money(endpoint.costPerRequest) : "—"}</td>
                <td>
                  <div class="flex justify-end gap-1">
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Edit endpoint" onclick={() => (editEndpoint = endpoint)} aria-label={`Edit ${endpoint.displayName}`}><Pencil size={11} /></button>
                    <button class="btn btn-icon btn-sm btn-danger border-transparent bg-transparent" title="Delete endpoint" onclick={() => { actionError = ""; deleteTarget = endpoint; }} aria-label={`Delete ${endpoint.displayName}`}><Trash2 size={11} /></button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={Route} title="No pass-through endpoints" description="Buat pass-through endpoint untuk meneruskan request ke provider/API eksternal lewat LiteLLM.">
        <button class="btn btn-primary btn-sm" onclick={() => (createOpen = true)}><Plus size={11} />Create endpoint</button>
      </EmptyState>
    {/if}
    <div class="border-t divider px-4 py-2.5 text-px9 text-zinc-600">{filtered.length} of {data.passThroughEndpoints.length} endpoints loaded</div>
  </section>

  <PassThroughFormModal open={createOpen} endpoint={null} onClose={() => (createOpen = false)} onSave={saveEndpoint} />
  <PassThroughFormModal open={Boolean(editEndpoint)} endpoint={editEndpoint} onClose={() => (editEndpoint = null)} onSave={saveEndpoint} />

  <Modal open={Boolean(deleteTarget)} onClose={() => !deleting && (deleteTarget = null)} title="Delete pass-through endpoint?" description="Endpoint akan dihapus dari LiteLLM (DELETE /config/pass_through_endpoint)." width="max-w-md">
    <div class="p-4 sm:p-5">
      <div class="inset-panel p-3">
        <p class="text-px11 font-medium text-zinc-200">{deleteTarget?.displayName}</p>
        <p class="mt-1 break-all font-mono text-px9 text-zinc-600">{deleteTarget?.path} → {deleteTarget?.target}</p>
      </div>
      {#if actionError}<p class="mt-3 rounded-md bg-red-400/[.06] p-2 text-px10 text-red-300">{actionError}</p>{/if}
      <p class="muted mt-3 text-px10 leading-relaxed">Request ke path ini tidak akan diteruskan lagi setelah endpoint dihapus.</p>
      <div class="mt-4 flex flex-col-reverse gap-2 sm:mt-5 sm:flex-row sm:justify-end">
        <button class="btn" onclick={() => (deleteTarget = null)} disabled={deleting}>Cancel</button>
        <button class="btn btn-danger" onclick={removeEndpoint} disabled={deleting}><Trash2 size={12} />{deleting ? "Deleting…" : "Delete endpoint"}</button>
      </div>
    </div>
  </Modal>
</div>

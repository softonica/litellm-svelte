<script lang="ts">
  import { KeyRound, Pencil, Plus, Search, Trash2, X } from "@lucide/svelte";
  import type { ConnectionConfig, Credential, DashboardData } from "../types";
  import { createCredential, deleteCredential, updateCredential, type CredentialInput } from "../lib/litellm";
  import CredentialFormModal from "./CredentialFormModal.svelte";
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
  let editCredential = $state<Credential | null>(null);
  let deleteTarget = $state<Credential | null>(null);
  let deleting = $state(false);
  let actionError = $state("");

  const filtered = $derived(
    data.credentials.filter((credential) => {
      const query = search.trim().toLowerCase();
      return !query || `${credential.name} ${credential.displayName} ${credential.provider}`.toLowerCase().includes(query);
    }),
  );
  const providers = $derived([...new Set(data.credentials.map((credential) => credential.provider).filter(Boolean))]);

  const saveCredential = async (input: CredentialInput) => {
    if (editCredential) {
      await updateCredential(config, input);
      onNotify("Credential updated on LiteLLM", "success");
    } else {
      await createCredential(config, input);
      onNotify("Credential created on LiteLLM", "success");
    }
    await onReload();
  };

  const removeCredential = async () => {
    if (!deleteTarget) return;
    deleting = true;
    actionError = "";
    try {
      await deleteCredential(config, deleteTarget.name);
      onNotify("Credential deleted from LiteLLM", "success");
      deleteTarget = null;
      await onReload();
    } catch (reason) {
      actionError = reason instanceof Error ? reason.message : "Gagal menghapus credential";
    } finally {
      deleting = false;
    }
  };
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 grid grid-cols-2 gap-2.5 sm:mb-3 sm:gap-3 lg:grid-cols-4">
    {#each [{ label: "LLM credentials", value: data.credentials.length.toLocaleString(), hint: "Loaded from /credentials" }, { label: "Providers", value: providers.length.toLocaleString(), hint: providers.slice(0, 3).join(", ") || "—" }, { label: "DB credentials", value: data.credentials.filter((item) => item.source === "db").length.toLocaleString(), hint: "Editable from dashboard" }, { label: "Model deployments", value: data.deployments.length.toLocaleString(), hint: "Can reference credentials" }] as item, index (item.label)}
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
        <input class="input h-8 pl-8 pr-8 text-px10" placeholder="Search credential name or provider…" bind:value={search} />
        {#if search}<button class="absolute right-2.5 top-2.5 text-zinc-500" onclick={() => (search = "")} aria-label="Clear search"><X size={12} /></button>{/if}
      </div>
      <div class="flex items-center gap-2 md:ml-auto">
        <InfoTooltip text="Credential disimpan di LiteLLM (/credentials) dan bisa dipakai deployment via litellm_credential_name." />
        <button class="btn btn-primary h-8 text-px10" onclick={() => (createOpen = true)}><Plus size={12} />Create credential</button>
      </div>
    </div>

    {#if filtered.length}
      <div class="table-wrap">
        <table class="data-table min-w-[860px]">
          <thead>
            <tr><th>Credential</th><th>Provider</th><th>Values</th><th>Source</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {#each filtered as credential (credential.name)}
              {const values = $derived(Object.entries(credential.values))}
              <tr>
                <td>
                  <div class="flex items-center gap-2.5">
                    <span class="grid h-7 w-7 place-items-center rounded-md bg-violet-400/[.08] text-violet-300"><KeyRound size={12} /></span>
                    <div><p class="text-px105 font-medium text-zinc-200">{credential.displayName}</p><p class="font-mono text-px8 text-zinc-600">{credential.name}</p></div>
                  </div>
                </td>
                <td><span class="badge">{credential.provider || "custom"}</span></td>
                <td>
                  <div class="flex max-w-[300px] flex-wrap gap-1">
                    {#each values.slice(0, 3) as [key, value] (key)}
                      <span class="badge max-w-[150px] truncate">{key}: {String(value)}</span>
                    {/each}
                    {#if values.length > 3}<span class="text-px9 text-zinc-500">+{values.length - 3}</span>{/if}
                    {#if !values.length}<span class="text-px9 text-zinc-600">—</span>{/if}
                  </div>
                </td>
                <td><span class="badge">{credential.source}</span></td>
                <td>
                  <div class="flex justify-end gap-1">
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Edit credential" onclick={() => (editCredential = credential)} aria-label={`Edit ${credential.name}`}><Pencil size={11} /></button>
                    <button class="btn btn-icon btn-sm btn-danger border-transparent bg-transparent" title="Delete credential" onclick={() => { actionError = ""; deleteTarget = credential; }} aria-label={`Delete ${credential.name}`}><Trash2 size={11} /></button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={KeyRound} title="No LLM credentials" description="Buat credential untuk menyimpan api_key/api_base provider secara terpisah dari deployment.">
        <button class="btn btn-primary btn-sm" onclick={() => (createOpen = true)}><Plus size={11} />Create credential</button>
      </EmptyState>
    {/if}
    <div class="border-t divider px-4 py-2.5 text-px9 text-zinc-600">{filtered.length} of {data.credentials.length} credentials loaded from /credentials</div>
  </section>

  <CredentialFormModal open={createOpen} credential={null} providerFields={data.providerFields} onClose={() => (createOpen = false)} onSave={saveCredential} />
  <CredentialFormModal open={Boolean(editCredential)} credential={editCredential} providerFields={data.providerFields} onClose={() => (editCredential = null)} onSave={saveCredential} />

  <Modal open={Boolean(deleteTarget)} onClose={() => !deleting && (deleteTarget = null)} title="Delete credential?" description="Credential akan dihapus dari LiteLLM (DELETE /credentials/{name})." width="max-w-md">
    <div class="p-4 sm:p-5">
      <div class="inset-panel p-3">
        <p class="text-px11 font-medium text-zinc-200">{deleteTarget?.displayName}</p>
        <p class="mt-1 font-mono text-px9 text-zinc-600">{deleteTarget?.name}</p>
      </div>
      {#if actionError}<p class="mt-3 rounded-md bg-red-400/[.06] p-2 text-px10 text-red-300">{actionError}</p>{/if}
      <p class="muted mt-3 text-px10 leading-relaxed">Deployment yang masih mereferensikan credential ini bisa gagal melakukan request.</p>
      <div class="mt-4 flex flex-col-reverse gap-2 sm:mt-5 sm:flex-row sm:justify-end">
        <button class="btn" onclick={() => (deleteTarget = null)} disabled={deleting}>Cancel</button>
        <button class="btn btn-danger" onclick={removeCredential} disabled={deleting}><Trash2 size={12} />{deleting ? "Deleting…" : "Delete credential"}</button>
      </div>
    </div>
  </Modal>
</div>

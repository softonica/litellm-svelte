<script lang="ts">
  import { ExternalLink, Lock, Pencil, Plus, Trash2, Unlock, Waypoints } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData, ModelDeployment } from "../types";
  import { blockModel, createModel, deleteModel, unblockModel, updateModel, type ModelInput } from "../lib/litellm";
  import {
    autoRouterClassifier,
    autoRouterDefaultModel,
    autoRouterRoutes,
    autoRouterType,
    isAutoRouter,
  } from "../lib/models";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import HealthDot from "./HealthDot.svelte";
  import Modal from "./Modal.svelte";
  import AutoRouterModal from "./AutoRouterModal.svelte";

  let {
    data,
    config,
    onReload,
    onReloadModels = onReload,
    onNotify,
  }: {
    data: DashboardData;
    config: ConnectionConfig;
    onReload: () => Promise<void>;
    onReloadModels?: () => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  let formOpen = $state(false);
  let editDeployment = $state<ModelDeployment | null>(null);
  let deleteTarget = $state<ModelDeployment | null>(null);
  let deleting = $state(false);
  let busyId = $state<string | null>(null);
  let actionError = $state("");

  const routers = $derived(data.deployments.filter(isAutoRouter));
  const activeCount = $derived(routers.filter((item) => !item.blocked).length);
  const targetModelNames = $derived(
    [...new Set(data.deployments.filter((item) => !isAutoRouter(item)).map((item) => item.modelName))].sort((a, b) => a.localeCompare(b)),
  );
  const routedModelCount = $derived(new Set(routers.flatMap(autoRouterRoutes)).size);

  const openCreate = () => {
    actionError = "";
    editDeployment = null;
    formOpen = true;
  };

  const openEdit = (router: ModelDeployment) => {
    actionError = "";
    editDeployment = router;
    formOpen = true;
  };

  const closeForm = () => {
    if (formOpen) {
      formOpen = false;
      editDeployment = null;
    }
  };

  const refreshAfterChange = async (failureMessage: string) => {
    try {
      await onReloadModels();
    } catch (reason) {
      const detail = reason instanceof Error && reason.message ? `: ${reason.message}` : "";
      onNotify(`${failureMessage}${detail}`, "error");
    }
  };

  const toggleBlock = async (deployment: ModelDeployment) => {
    busyId = deployment.id;
    try {
      if (deployment.blocked) await unblockModel(config, deployment.id);
      else await blockModel(config, deployment.id);
      onNotify(deployment.blocked ? "Auto router unblocked" : "Auto router blocked", "success");
      await refreshAfterChange("Auto router changed, but the list could not refresh");
    } catch (reason) {
      onNotify(reason instanceof Error ? reason.message : "Auto router action failed", "error");
    } finally {
      busyId = null;
    }
  };

  const saveRouter = async (input: ModelInput) => {
    if (input.id) await updateModel(config, input);
    else await createModel(config, input);
    onNotify(input.id ? "Auto router updated" : "Auto router created", "success");
    formOpen = false;
    editDeployment = null;
    await refreshAfterChange("Auto router saved, but the list could not refresh");
  };

  const removeRouter = async () => {
    if (!deleteTarget) return;
    deleting = true;
    actionError = "";
    try {
      await deleteModel(config, deleteTarget.id);
      onNotify("Auto router deleted", "success");
      deleteTarget = null;
      await refreshAfterChange("Auto router deleted, but the list could not refresh");
    } catch (reason) {
      actionError = reason instanceof Error ? reason.message : "Gagal menghapus auto router";
    } finally {
      deleting = false;
    }
  };
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 grid grid-cols-2 gap-2.5 sm:mb-3 sm:gap-3 lg:grid-cols-4">
    {#each [{ label: "Auto routers", value: routers.length.toLocaleString(), hint: `${activeCount} active` }, { label: "Active routers", value: activeCount.toLocaleString(), hint: "Tidak dalam status blocked" }, { label: "Target models", value: routedModelCount.toLocaleString(), hint: "Model unik yang menjadi tujuan route" }, { label: "Available models", value: targetModelNames.length.toLocaleString(), hint: "Deployment non-router yang bisa dipilih" }] as item, index (item.label)}
      <div class="panel p-3 sm:p-4" style={`--stagger:${index}`}>
        <p class="flex min-w-0 items-center gap-1.5 text-px9 text-zinc-500">
          <span class="truncate">{item.label}</span>
          <InfoTooltip text={item.hint} />
        </p>
        <p class="tabular mt-2 text-px15 font-medium tracking-tight text-zinc-100 sm:text-px17">{item.value}</p>
      </div>
    {/each}
  </section>

  <section class="stagger-in panel overflow-hidden" style="--stagger:1">
    <div class="flex flex-col gap-2 border-b divider px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4 sm:py-3">
      <div class="flex items-center gap-1.5">
        <h3 class="text-px11 font-medium">Auto routers</h3>
        <InfoTooltip text="Auto routers adalah deployment dengan litellm_params.model auto_router/*. Tipe dan route dibaca dari config masing-masing router di /v2/model/info." />
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <a class="btn btn-sm" href={`${config.baseUrl}/ui/models-and-endpoints/`} target="_blank" rel="noreferrer">LiteLLM UI <ExternalLink size={9} /></a>
        <button class="btn btn-primary btn-sm" onclick={openCreate}><Plus size={11} />Create auto router</button>
      </div>
    </div>

    {#if routers.length}
      <div class="table-wrap">
        <table class="data-table min-w-[940px]">
          <thead>
            <tr><th>Name</th><th>Type</th><th>Routes to</th><th>Default model</th><th>Status</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {#each routers as router (router.id)}
              {const routes = $derived(autoRouterRoutes(router))}
              {const defaultModel = $derived(autoRouterDefaultModel(router))}
              {const classifier = $derived(autoRouterClassifier(router))}
              <tr>
                <td><p class="text-px105 font-medium text-zinc-200">{router.modelName}</p><p class="max-w-[220px] truncate font-mono text-px8 text-zinc-600">{router.id}</p></td>
                <td>
                  <span class="badge text-violet-300"><Waypoints size={10} />{autoRouterType(router)}</span>
                  {#if classifier}<p class="mt-1 font-mono text-px8 text-zinc-600">{classifier}</p>{/if}
                </td>
                <td>
                  {#if routes.length}
                    <div class="flex max-w-[280px] flex-wrap gap-1">{#each routes.slice(0, 4) as route (route)}<span class="badge max-w-[140px] truncate">{route}</span>{/each}{#if routes.length > 4}<span class="text-px9 text-zinc-500" title={routes.join(", ")}>+{routes.length - 4}</span>{/if}</div>
                  {:else}
                    <span class="text-px9 text-zinc-600">—</span>
                  {/if}
                </td>
                <td class="text-px10 text-zinc-300">{defaultModel || "—"}</td>
                <td><span class={`badge ${router.blocked ? "text-red-300" : "text-emerald-300"}`}><HealthDot status={router.blocked ? "unhealthy" : "healthy"} />{router.blocked ? "blocked" : "active"}</span></td>
                <td>
                  <div class="flex justify-end gap-1">
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title={router.blocked ? "Unblock" : "Block"} onclick={() => toggleBlock(router)} disabled={busyId === router.id} aria-label={`${router.blocked ? "Unblock" : "Block"} ${router.modelName}`}>{#if router.blocked}<Unlock size={11} />{:else}<Lock size={11} />{/if}</button>
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Edit config" onclick={() => openEdit(router)} aria-label={`Edit ${router.modelName}`}><Pencil size={11} /></button>
                    <button class="btn btn-icon btn-sm btn-danger border-transparent bg-transparent" title="Delete auto router" onclick={() => { actionError = ""; deleteTarget = router; }} aria-label={`Delete ${router.modelName}`}><Trash2 size={11} /></button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={Waypoints} title="No auto routers yet" description="Auto router memilih model per request dari beberapa deployment. Buat complexity router di sini, atau gunakan LiteLLM UI untuk preset semantic/switchyard.">
        <div class="flex flex-wrap items-center justify-center gap-2">
          <button class="btn btn-primary btn-sm" onclick={openCreate}><Plus size={11} />Create auto router</button>
          <a class="btn btn-sm" href={`${config.baseUrl}/ui/models-and-endpoints/`} target="_blank" rel="noreferrer">Open LiteLLM UI <ExternalLink size={9} /></a>
        </div>
      </EmptyState>
    {/if}

    <div class="flex flex-col gap-1 border-t divider px-4 py-2.5 text-px9 text-zinc-600 sm:flex-row sm:items-center sm:justify-between">
      <span>{routers.length} auto routers detected · {routedModelCount} unique target models</span>
      {#if routers.length}<button class="text-left text-zinc-500 hover:text-violet-300 sm:text-right" onclick={openCreate}><span class="inline-flex items-center gap-1"><Plus size={9} />Create another auto router</span></button>{/if}
    </div>
  </section>

  <AutoRouterModal open={formOpen} router={editDeployment} modelNames={targetModelNames} onClose={closeForm} onSave={saveRouter} />

  <Modal open={Boolean(deleteTarget)} onClose={() => !deleting && (deleteTarget = null)} title="Delete auto router?" description="Auto router akan dihapus dari LiteLLM (POST /model/delete)." width="max-w-md">
    <div class="p-4 sm:p-5">
      <div class="inset-panel p-3">
        <p class="text-px11 font-medium text-zinc-200">{deleteTarget?.modelName}</p>
        <p class="mt-1 break-all font-mono text-px9 text-zinc-600">{deleteTarget?.id}</p>
      </div>
      {#if actionError}<p class="mt-3 rounded-md bg-red-400/[.06] p-2 text-px10 text-red-300">{actionError}</p>{/if}
      <p class="muted mt-3 text-px10 leading-relaxed">Client yang memanggil nama model ini akan gagal setelah dihapus.</p>
      <div class="mt-4 flex flex-col-reverse gap-2 sm:mt-5 sm:flex-row sm:justify-end">
        <button class="btn" onclick={() => (deleteTarget = null)} disabled={deleting}>Cancel</button>
        <button class="btn btn-danger" onclick={removeRouter} disabled={deleting}><Trash2 size={12} />{deleting ? "Deleting…" : "Delete auto router"}</button>
      </div>
    </div>
  </Modal>
</div>

<script lang="ts">
  import {
    Activity, ArrowRight, Box, Brain, Check, ExternalLink, Layers3, Lock, Pencil, Plus, Trash2, Unlock,
  } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData, ModelDeployment, RequestLog } from "../types";
  import { modelStatistics, type ModelStats } from "../lib/analytics";
  import { compactNumber, copyText, duration, money } from "../lib/format";
  import { blockModel, createModel, deleteModel, fetchModelDeployments, LiteLLMError, unblockModel, updateModel, type ModelInput } from "../lib/litellm";
  import { confirmDeploymentRemoved } from "../lib/app.svelte.ts";
  import { isAutoRouter } from "../lib/models";
  import EmptyState from "./EmptyState.svelte";
  import FilterPanel from "./FilterPanel.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import HealthDot from "./HealthDot.svelte";
  import Modal from "./Modal.svelte";
  import ModelDrawer from "./ModelDrawer.svelte";
  import ModelFormModal from "./ModelFormModal.svelte";
  import ProviderMark from "./ProviderMark.svelte";
  import RangeSelect from "./RangeSelect.svelte";
  import SearchField from "./SearchField.svelte";
  import type { RangeKey } from "../types";

  let {
    data,
    logs,
    range,
    onRangeChange,
    config,
    onTestModel,
    onCheckHealth,
    onReload,
    onDeleted,
    onNotify,
  }: {
    data: DashboardData;
    logs: RequestLog[];
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    config: ConnectionConfig;
    onTestModel: (model: string) => void;
    onCheckHealth: (model: string) => Promise<void>;
    onReload: () => Promise<void>;
    onDeleted: (deploymentId: string) => void;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  let createOpen = $state(false);
  let editDeployment = $state<ModelDeployment | null>(null);
  let deleteTarget = $state<ModelDeployment | null>(null);
  let deleting = $state(false);
  let actionError = $state("");
  let busyId = $state<string | null>(null);
  let depSearch = $state("");
  let depStatus = $state("all");
  let chooserName = $state<string | null>(null);

  let search = $state("");
  let provider = $state("all");
  let mode = $state("all");
  let health = $state("all");
  let selected = $state<ModelStats | null>(null);
  let checking = $state<string | null>(null);

  const stats = $derived(modelStatistics(data.models, logs));
  const providers = $derived([...new Set(data.models.map((model) => model.provider))].sort());
  const modes = $derived([...new Set(data.models.map((model) => model.mode))].sort());
  const filtered = $derived(
    stats.filter((model) => {
      if (provider !== "all" && model.provider !== provider) return false;
      if (mode !== "all" && model.mode !== mode) return false;
      if (health !== "all" && model.status !== health) return false;
      const query = search.toLowerCase();
      return !query || `${model.name} ${model.upstream} ${model.provider}`.toLowerCase().includes(query);
    }),
  );
  const activeModelFilters = $derived([provider !== "all", mode !== "all", health !== "all"].filter(Boolean).length);
  const activeDeploymentFilters = $derived(depStatus !== "all" ? 1 : 0);
  const clearModelFilters = () => { provider = "all"; mode = "all"; health = "all"; };
  const clearDeploymentFilters = () => { depStatus = "all"; };
  const healthy = $derived(data.models.filter((model) => model.status === "healthy").length);
  const unknown = $derived(data.models.filter((model) => model.status === "unknown").length);
  const requests = $derived(stats.reduce((sum, model) => sum + model.requests, 0));
  const failures = $derived(stats.reduce((sum, model) => sum + model.failed, 0));
  const totalSpend = $derived(stats.reduce((sum, model) => sum + model.spend, 0));
  const selectedModel = $derived.by(() => {
    if (!selected) return null;
    return stats.find((model) => model.id === selected!.id) || selected;
  });
  const deployedDeployments = $derived(data.deployments.filter((deployment) => !isAutoRouter(deployment)));
  const filteredDeployments = $derived(
    deployedDeployments.filter((deployment) => {
      if (depStatus === "active" && deployment.blocked) return false;
      if (depStatus === "blocked" && !deployment.blocked) return false;
      const query = depSearch.trim().toLowerCase();
      const credential = typeof deployment.params.litellm_credential_name === "string" ? deployment.params.litellm_credential_name : "";
      return !query || `${deployment.modelName} ${deployment.id} ${deployment.upstream} ${deployment.provider} ${credential}`.toLowerCase().includes(query);
    }),
  );

  const chooserDeployments = $derived(chooserName ? deployedDeployments.filter((deployment) => deployment.modelName === chooserName) : []);

  const editModelByName = (name: string) => {
    const group = deployedDeployments.filter((item) => item.modelName === name);
    if (!group.length) { onNotify("Deployment untuk model ini tidak ditemukan", "error"); return; }
    if (group.length === 1) { editDeployment = group[0]; return; }
    // Ambiguous group: let the user pick which deployment to edit instead of
    // silently editing the first one.
    chooserName = name;
  };

  const toggleBlockDeployment = async (deployment: ModelDeployment) => {
    busyId = deployment.id;
    try {
      if (deployment.blocked) await unblockModel(config, deployment.id);
      else await blockModel(config, deployment.id);
      onNotify(deployment.blocked ? "Deployment unblocked" : "Deployment blocked", "success");
      await onReload();
    } catch (reason) {
      onNotify(reason instanceof Error ? reason.message : "Model action failed", "error");
    } finally {
      busyId = null;
    }
  };

  const checkHealth = async (name: string) => {
    checking = name;
    try { await onCheckHealth(name); } finally { checking = null; }
  };
  const copyName = async (name: string) => { if (await copyText(name)) onNotify("Model name copied to clipboard", "success"); };

  /** Params the proxy redacts from /v2/model/info — never comparable after a write. */
  const UNVERIFIABLE_PARAMS = new Set(["api_key", "api_base"]);

  function isBlank(value: unknown): boolean {
    return value === null || value === undefined;
  }

  function sameJsonValue(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (isBlank(a) && isBlank(b)) return true;
    if (isBlank(a) || isBlank(b)) return false;
    if (typeof a === "number" || typeof b === "number") {
      const left = Number(a);
      const right = Number(b);
      if (Number.isFinite(left) && Number.isFinite(right)) return left === right;
    }
    try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
  }

  /**
   * A 200 from PATCH /model/{id}/update only proves the DB write succeeded: the
   * router may still serve the previous deployment (invalid upstream edits land
   * this way). Refetch and compare what was sent against what the router now
   * reports; throw so the modal stays open with an actionable error.
   */
  const verifyUpdateApplied = async (input: ModelInput): Promise<void> => {
    if (!input.id) return;
    let deployments: ModelDeployment[];
    try {
      deployments = await fetchModelDeployments(config);
    } catch {
      return; // verification unavailable — don't fail an update that may have applied
    }
    const current = deployments.find((deployment) => deployment.id === input.id);
    if (!current) {
      throw new LiteLLMError("Update tersimpan di database tetapi deployment tidak lagi terdaftar di router. Muat ulang daftar dan periksa status deployment.");
    }
    const mismatches: string[] = [];
    const sentName = input.modelName.trim();
    const sentUpstream = input.upstream.trim();
    if (current.modelName !== sentName) mismatches.push(`model_name: dikirim "${sentName}", terbaca "${current.modelName}"`);
    if (current.upstream !== sentUpstream) mismatches.push(`upstream: dikirim "${sentUpstream}", router masih melayani "${current.upstream}"`);
    if (typeof input.blocked === "boolean" && current.blocked !== input.blocked) mismatches.push(`blocked: dikirim ${input.blocked}, terbaca ${current.blocked}`);
    for (const [key, value] of Object.entries(input.params ?? {})) {
      if (key === "model" || UNVERIFIABLE_PARAMS.has(key)) continue;
      if (!sameJsonValue(current.params[key], value)) mismatches.push(`litellm_params.${key}: dikirim ${JSON.stringify(value)}, terbaca ${JSON.stringify(current.params[key] ?? null)}`);
    }
    for (const [key, value] of Object.entries(input.info ?? {})) {
      if (key === "id") continue;
      if (!sameJsonValue(current.info[key], value)) mismatches.push(`model_info.${key}: dikirim ${JSON.stringify(value)}, terbaca ${JSON.stringify(current.info[key] ?? null)}`);
    }
    if (mismatches.length) {
      throw new LiteLLMError(`Update tersimpan di DB tetapi belum diterapkan router — ${mismatches.join("; ")}. Perbaiki nilai lalu simpan ulang.`);
    }
  };

  const saveModel = async (input: ModelInput) => {
    if (editDeployment) {
      await updateModel(config, input);
      await onReload();
      await verifyUpdateApplied(input);
      onNotify("Model deployment updated on LiteLLM", "success");
    } else {
      await createModel(config, input);
      onNotify("Model deployment added to LiteLLM", "success");
      await onReload();
    }
  };

  const removeModel = async () => {
    if (!deleteTarget) return;
    deleting = true;
    actionError = "";
    try {
      const deletedId = deleteTarget.id;
      await deleteModel(config, deletedId);
      onDeleted(deletedId);
      onNotify("Model deployment deleted from LiteLLM", "success");
      deleteTarget = null;
      // Router eviction is eventually consistent after the delete response; keep
      // refetching until the row is really gone, else fall back to a full reload.
      const gone = await confirmDeploymentRemoved(deletedId);
      if (!gone) await onReload();
    } catch (reason) {
      actionError = reason instanceof Error ? reason.message : "Gagal menghapus deployment";
    } finally {
      deleting = false;
    }
  };

  const summaryCards = $derived([
    { label: "Configured models", value: data.models.length.toString(), hint: `${data.models.reduce((sum, model) => sum + model.deployments, 0)} deployments`, icon: Layers3 },
    { label: "Healthy endpoints", value: unknown === data.models.length ? "Not checked" : `${healthy} / ${data.models.length}`, hint: unknown ? "Run a health check to probe" : "Latest health check state", icon: Activity },
    { label: "Success rate", value: `${requests ? (100 - failures / requests * 100).toFixed(2) : "100.00"}%`, hint: `${requests.toLocaleString()} loaded requests`, icon: Check },
    { label: "Model spend", value: money(totalSpend, true), hint: "In selected date range", icon: Box },
  ]);
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 grid grid-cols-2 gap-2.5 sm:mb-3 sm:gap-3 lg:grid-cols-4">
    {#each summaryCards as item, index (item.label)}
      {const Icon = $derived(item.icon)}
      <div class="panel p-3 sm:p-4" style={`--stagger:${index}`}>
        <div class="flex items-center justify-between gap-2">
          <p class="flex min-w-0 items-center gap-1.5 text-px9 text-zinc-500">
            <span class="truncate">{item.label}</span>
            <InfoTooltip text={item.hint} />
          </p>
          <Icon size={12} class="flex-none text-zinc-600" />
        </div>
        <p class="tabular mt-2 truncate text-px15 font-medium tracking-tight text-zinc-100 sm:text-px17">{item.value}</p>
      </div>
    {/each}
  </section>

  <section class="stagger-in panel overflow-hidden" style="--stagger:2">
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:p-3 md:flex-row md:items-center">
      <SearchField bind:value={search} placeholder="Search models or upstream…" class="flex-1 md:max-w-xs" />
      <div class="flex flex-wrap items-center gap-2 md:ml-auto">
        <RangeSelect {range} {onRangeChange} widthClass="w-[140px]" />
        <button class="btn btn-primary h-8 text-px10" onclick={() => (createOpen = true)}><Plus size={12} />Add model</button>
      </div>
    </div>
    <FilterPanel activeCount={activeModelFilters} onReset={clearModelFilters} context="models">
      <label class="block">
        <span class="filter-label">Provider</span>
        <select class="select h-8 text-px10" bind:value={provider}>
          <option value="all">All providers</option>
          {#each providers as item (item)}<option value={item}>{item}</option>{/each}
        </select>
      </label>
      <label class="block">
        <span class="filter-label">Mode</span>
        <select class="select h-8 text-px10" bind:value={mode}>
          <option value="all">All modes</option>
          {#each modes as item (item)}<option value={item}>{item}</option>{/each}
        </select>
      </label>
      <label class="block">
        <span class="filter-label">Health</span>
        <select class="select h-8 text-px10" bind:value={health}>
          <option value="all">All health</option><option value="healthy">Healthy</option><option value="degraded">Degraded</option><option value="unhealthy">Unhealthy</option><option value="unknown">Not checked</option>
        </select>
      </label>
    </FilterPanel>
    <div class="flex items-center justify-between border-b divider px-4 py-2 text-px9 text-zinc-500">
      <span>{filtered.length} model groups</span>
      <InfoTooltip text="Prices shown per 1M tokens." label="Pricing information" />
    </div>
    {#if filtered.length}
      <div class="table-wrap">
        <table class="data-table min-w-[1050px]">
          <thead>
            <tr><th>Model group</th><th>Health</th><th>Requests</th><th>Success</th><th>P50 / P99</th><th>Tokens</th><th>Input / output</th><th class="text-right">Spend</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {#each filtered as model (model.id)}
              <tr class="cursor-pointer" onclick={() => (selected = model)}>
                <td>
                  <div class="flex items-center gap-2.5">
                    <ProviderMark provider={model.provider} />
                    <div><p class="text-px105 font-medium text-zinc-200">{model.name}</p><p class="max-w-[210px] truncate text-px8 text-zinc-600">{model.upstream}</p></div>
                  </div>
                </td>
                <td>
                  <span class={`badge ${model.status === "healthy" ? "text-emerald-300" : model.status === "unhealthy" ? "text-red-300" : model.status === "degraded" ? "text-amber-300" : ""}`}>
                    <HealthDot status={model.status} />{model.status === "unknown" ? "Not checked" : model.status}
                  </span>
                </td>
                <td><p class="text-px10 text-zinc-300">{model.requests.toLocaleString()}</p><p class="text-px8 text-zinc-600">{model.mode}</p></td>
                <td class={`text-px10 ${model.errorRate > 5 ? "text-red-300" : "text-emerald-300"}`}>{model.requests ? (100 - model.errorRate).toFixed(2) : "—"}%</td>
                <td class="text-px10 text-zinc-400">{duration(model.p50)} <span class="text-zinc-700">/</span> {duration(model.p99)}</td>
                <td class="text-px10 text-zinc-400">{compactNumber(model.tokens, 1)}</td>
                <td>
                  <p class="text-px9 text-zinc-400">{model.inputPrice ? `$${model.inputPrice.toFixed(2)}` : "Not reported"} <span class="text-zinc-700">/</span> {model.outputPrice ? `$${model.outputPrice.toFixed(2)}` : model.mode === "chat" ? "Not reported" : "$0.00"}</p>
                </td>
                <td class="text-right text-px10 text-zinc-300">{money(model.spend, true)}</td>
                <td>
                  <div class="flex items-center justify-end gap-1">
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Edit deployment" onclick={(event) => { event.stopPropagation(); editModelByName(model.name); }} aria-label={`Edit ${model.name}`}><Pencil size={11} /></button>
                    <ArrowRight size={12} class="text-zinc-600" />
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={Layers3} title="No models found" description="Try clearing the filters. Live models are read from /v1/model/info using your current credentials." />
    {/if}
    <div class="flex items-center justify-between border-t divider px-4 py-2.5 text-px9 text-zinc-600">
      <InfoTooltip text="Klik baris untuk detail; tombol pensil atau tabel Model deployments untuk edit/hapus." label="Table actions" />
      <a href="https://docs.litellm.ai/docs/proxy/configs" target="_blank" rel="noreferrer" class="flex items-center gap-1 text-zinc-400 hover:text-violet-300">Configuration docs <ExternalLink size={9} /></a>
    </div>
  </section>

  <section class="stagger-in panel mt-2.5 overflow-hidden sm:mt-3" style="--stagger:3">
    <div class="flex items-center justify-between gap-2 border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
      <div>
        <div class="flex items-center gap-1.5">
          <h3 class="text-px11 font-medium">Model deployments</h3>
          <InfoTooltip text="Raw deployment entries dari /model/info — tambah, edit, atau hapus langsung ke database LiteLLM. Deployment list dibaca dari /v2/model/info; auto-routers dipisah ke tab Auto-Routers." />
        </div>
      </div>
      <button class="btn btn-sm" onclick={() => (createOpen = true)}><Plus size={11} />Add</button>
    </div>
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:flex-row sm:items-center sm:p-3">
      <SearchField bind:value={depSearch} placeholder="Search deployment, upstream, credential…" class="flex-1 sm:max-w-sm" />
      <span class="text-px9 text-zinc-500 sm:ml-auto">{filteredDeployments.length} of {deployedDeployments.length} deployments</span>
    </div>
    <FilterPanel activeCount={activeDeploymentFilters} onReset={clearDeploymentFilters} context="deployments">
      <label class="block sm:max-w-[200px]">
        <span class="filter-label">Status</span>
        <select class="select h-8 text-px10" bind:value={depStatus}>
          <option value="all">All statuses</option><option value="active">Active only</option><option value="blocked">Blocked only</option>
        </select>
      </label>
    </FilterPanel>
    {#if filteredDeployments.length}
      <div class="table-wrap">
        <table class="data-table min-w-[1260px]">
          <thead>
            <tr><th>Model group</th><th>Deployment ID</th><th>Upstream</th><th>Credential</th><th>Provider</th><th>Mode</th><th>Reasoning</th><th>Status</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {#each filteredDeployments as deployment (deployment.id)}
              {const credential = $derived(typeof deployment.params.litellm_credential_name === "string" ? deployment.params.litellm_credential_name : "")}
              {const reasoningLevels = $derived(Array.isArray(deployment.info.reasoning_effort_levels) ? deployment.info.reasoning_effort_levels.filter((level): level is string => typeof level === "string") : [])}
              {const reasoningOn = $derived(deployment.info.supports_reasoning === true || reasoningLevels.length > 0)}
              <tr>
                <td><p class="text-px105 font-medium text-zinc-200">{deployment.modelName}</p></td>
                <td class="max-w-[200px] truncate font-mono text-px9 text-zinc-500">{deployment.id}</td>
                <td><p class="max-w-[220px] truncate font-mono text-px9 text-zinc-300">{deployment.upstream}</p></td>
                <td>{#if credential}<span class="badge max-w-[140px] truncate">{credential}</span>{:else}<span class="text-px9 text-zinc-600">—</span>{/if}</td>
                <td><span class="badge"><ProviderMark provider={deployment.provider} size="sm" />{deployment.provider}</span></td>
                <td class="text-px10 text-zinc-400">{deployment.mode}</td>
                <td>
                  {#if reasoningOn}
                    <span class="badge text-violet-300" title={reasoningLevels.length ? `reasoning_effort_levels: ${reasoningLevels.join(", ")}` : "supports_reasoning: true"}>
                      <Brain size={10} />{reasoningLevels.length ? reasoningLevels.join(" / ") : "on"}
                    </span>
                  {:else}
                    <span class="text-px9 text-zinc-600">—</span>
                  {/if}
                </td>
                <td><span class={`badge ${deployment.blocked ? "text-red-300" : "text-emerald-300"}`}><HealthDot status={deployment.blocked ? "unhealthy" : "healthy"} />{deployment.blocked ? "blocked" : "active"}</span></td>
                <td>
                  <div class="flex justify-end gap-1">
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title={deployment.blocked ? "Unblock deployment" : "Block deployment"} onclick={() => toggleBlockDeployment(deployment)} disabled={busyId === deployment.id} aria-label={`${deployment.blocked ? "Unblock" : "Block"} ${deployment.modelName}`}>
                      {#if deployment.blocked}<Unlock size={11} />{:else}<Lock size={11} />{/if}
                    </button>
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Edit deployment" onclick={() => (editDeployment = deployment)} aria-label={`Edit ${deployment.modelName}`}><Pencil size={11} /></button>
                    <button class="btn btn-icon btn-sm btn-danger border-transparent bg-transparent" title="Delete deployment" onclick={() => { actionError = ""; deleteTarget = deployment; }} aria-label={`Delete ${deployment.modelName}`}><Trash2 size={11} /></button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={Layers3} title={deployedDeployments.length ? "No deployments match filters" : "No model deployments"} description={deployedDeployments.length ? "Ubah pencarian atau filter status deployment." : "Tambahkan deployment pertama ke LiteLLM lewat tombol Add model."}>
        <button class="btn btn-primary btn-sm" onclick={() => (createOpen = true)}><Plus size={11} />Add model</button>
      </EmptyState>
    {/if}
    <div class="border-t divider px-4 py-2.5 text-px9 text-zinc-600">{deployedDeployments.length} deployments loaded</div>
  </section>

  <ModelDrawer model={selectedModel} {logs} source={data.source} {checking} onClose={() => (selected = null)} onTest={onTestModel} onCheck={checkHealth} onCopy={copyName} onEdit={(name) => { selected = null; editModelByName(name); }} />

  <ModelFormModal open={createOpen} deployment={null} credentials={data.credentials} config={config} onOrphansRemoved={onReload} onClose={() => (createOpen = false)} onSave={saveModel} />
  <ModelFormModal open={Boolean(editDeployment)} deployment={editDeployment} credentials={data.credentials} onClose={() => (editDeployment = null)} onSave={saveModel} />

  <Modal open={Boolean(deleteTarget)} onClose={() => !deleting && (deleteTarget = null)} title="Delete model deployment?" description="Deployment akan dihapus dari database LiteLLM (POST /model/delete)." width="max-w-md">
    <div class="p-4 sm:p-5">
      <div class="inset-panel p-3">
        <p class="text-px11 font-medium text-zinc-200">{deleteTarget?.modelName}</p>
        <p class="mt-1 break-all font-mono text-px9 text-zinc-600">{deleteTarget?.id}</p>
        <p class="mt-1 break-all font-mono text-px9 text-zinc-500">{deleteTarget?.upstream}</p>
      </div>
      {#if actionError}<p class="mt-3 rounded-md bg-red-400/[.06] p-2 text-px10 text-red-300">{actionError}</p>{/if}
      <p class="muted mt-3 text-px10 leading-relaxed">Model group yang masih punya deployment lain akan tetap tersedia. Tindakan ini tidak bisa dibatalkan.</p>
      <div class="mt-4 flex flex-col-reverse gap-2 sm:mt-5 sm:flex-row sm:justify-end">
        <button class="btn" onclick={() => (deleteTarget = null)} disabled={deleting}>Cancel</button>
        <button class="btn btn-danger" onclick={removeModel} disabled={deleting}><Trash2 size={12} />{deleting ? "Deleting…" : "Delete deployment"}</button>
      </div>
    </div>
  </Modal>

  <Modal
    open={Boolean(chooserName)}
    onClose={() => (chooserName = null)}
    title="Pilih deployment untuk diedit"
    description={chooserName ? `Grup "${chooserName}" punya ${chooserDeployments.length} deployment. Pilih yang mau diedit.` : ""}
    width="max-w-lg"
  >
    <div class="space-y-2 p-4 sm:p-5">
      {#each chooserDeployments as deployment (deployment.id)}
        {const credential = $derived(typeof deployment.params.litellm_credential_name === "string" ? deployment.params.litellm_credential_name : "")}
        <button
          type="button"
          class="inset-panel block w-full p-3 text-left transition hover:border-violet-400/40"
          onclick={() => { chooserName = null; editDeployment = deployment; }}
        >
          <div class="flex items-center justify-between gap-2">
            <p class="max-w-[300px] truncate font-mono text-px10 text-zinc-200">{deployment.upstream}</p>
            <span class={`badge ${deployment.blocked ? "text-red-300" : "text-emerald-300"}`}>{deployment.blocked ? "blocked" : "active"}</span>
          </div>
          <p class="mt-1 break-all font-mono text-px8 text-zinc-600">{deployment.id}</p>
          {#if credential}<span class="badge mt-1.5 inline-block max-w-[140px] truncate">{credential}</span>{/if}
        </button>
      {/each}
    </div>
  </Modal>
</div>

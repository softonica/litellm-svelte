<script lang="ts">
  import { Check, Copy, Plus, Save, Trash2 } from "@lucide/svelte";
  import type { ConnectionConfig, Credential, ModelDeployment } from "../types";
  import { deleteModel, extractDeploymentIdsFromMessage, fetchModelDeployments, isSavedToDatabaseError, modelCreatePayload, modelUpdatePayload, type ModelInput } from "../lib/litellm";
  import { copyText } from "../lib/format";
  import {
    INFO_GROUPS,
    LITELLM_PARAM_DEFS,
    LITELLM_PROVIDERS,
    MODEL_INFO_DEFS,
    MODEL_INFO_EXCLUDE,
    MODEL_MODES,
    MODEL_PARAM_EXCLUDE,
    MIRRORED_PRICING_KEYS,
    PARAM_GROUPS,
    SERVER_MANAGED_INFO_KEYS,
  } from "../lib/modelParams";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";
  import ParamEditor from "./ParamEditor.svelte";
  import ParamValueInput from "./ParamValueInput.svelte";
  import ReasoningEffortField from "./ReasoningEffortField.svelte";

  let {
    open,
    deployment,
    credentials = [],
    config,
    onOrphansRemoved,
    onClose,
    onSave,
  }: {
    open: boolean;
    deployment: ModelDeployment | null;
    credentials?: Credential[];
    /** Proxy connection used for the pre-submit duplicate check and orphan cleanup (create mode). */
    config?: ConnectionConfig;
    /** Called after orphan rows are deleted so the parent can refresh the list. */
    onOrphansRemoved?: (ids: string[]) => void;
    onClose: () => void;
    onSave: (input: ModelInput) => Promise<void>;
  } = $props();

  type Tab = "basics" | "params" | "info" | "preview";
  type JsonRecord = Record<string, unknown>;
  type DuplicateState = { kind: "idle" } | { kind: "group"; count: number };

  let tab = $state<Tab>("basics");
  let form = $state({
    modelName: "",
    upstream: "",
    apiBase: "",
    apiKey: "",
    credentialName: "",
    blocked: false,
    params: {} as JsonRecord,
    info: {} as JsonRecord,
  });
  let initialParams = $state<JsonRecord>({});
  let initialInfo = $state<JsonRecord>({});
  let initialApiBase = $state("");
  let initialCredential = $state("");
  let initialBlocked = $state(false);
  let hadApiKey = $state(false);
  let clearApiKey = $state(false);
  let busy = $state(false);
  let error = $state("");
  let paramsInvalid = $state(false);
  let infoInvalid = $state(false);
  let basicInvalidKeys = $state<string[]>([]);
  let copied = $state(false);
  let duplicateState = $state<DuplicateState>({ kind: "idle" });
  let orphanMessage = $state("");
  let orphanIds = $state<string[] | null>(null);
  let orphanBusy = $state(false);
  let orphanError = $state("");
  let orphanDone = $state(false);

  const basicInvalid = $derived(basicInvalidKeys.length > 0);

  $effect(() => {
    if (!open) return;
    error = "";
    tab = "basics";
    paramsInvalid = false;
    infoInvalid = false;
    basicInvalidKeys = [];
    clearApiKey = false;
    copied = false;
    duplicateState = { kind: "idle" };
    orphanMessage = "";
    orphanIds = null;
    orphanBusy = false;
    orphanError = "";
    orphanDone = false;

    if (deployment) {
      const params: JsonRecord = { ...deployment.params };
      const info: JsonRecord = { ...deployment.info };

      const apiBase = typeof params.api_base === "string" ? params.api_base : "";
      initialApiBase = apiBase;
      delete params.api_base;

      const credential = typeof params.litellm_credential_name === "string" ? params.litellm_credential_name : "";
      initialCredential = credential;
      delete params.litellm_credential_name;

      hadApiKey = Object.prototype.hasOwnProperty.call(params, "api_key");
      delete params.api_key;
      delete params.model;

      initialParams = { ...params };

      for (const key of SERVER_MANAGED_INFO_KEYS) delete info[key];
      delete info.blocked;
      initialInfo = { ...info };

      form = {
        modelName: deployment.modelName,
        upstream: deployment.upstream,
        apiBase,
        apiKey: "",
        credentialName: credential,
        blocked: deployment.blocked,
        params: { ...params },
        info: { ...info },
      };
      initialBlocked = deployment.blocked;
    } else {
      initialParams = {};
      initialInfo = {};
      initialApiBase = "";
      initialCredential = "";
      initialBlocked = false;
      hadApiKey = false;
      form = {
        modelName: "",
        upstream: "",
        apiBase: "",
        apiKey: "",
        credentialName: "",
        blocked: false,
        params: {},
        info: { mode: "chat" },
      };
    }
  });

  function setInfoValue(key: string, value: unknown) {
    const next: JsonRecord = { ...form.info };
    if (value === undefined) delete next[key];
    else next[key] = value;
    form.info = next;
  }

  function setParamValue(key: string, value: unknown) {
    const next: JsonRecord = { ...form.params };
    if (value === undefined) delete next[key];
    else next[key] = value;
    form.params = next;
  }

  function patchInfo(patch: Record<string, unknown>) {
    const next: JsonRecord = { ...form.info };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete next[key];
      else next[key] = value;
    }
    form.info = next;
  }

  function reportBasicValidity(key: string, valid: boolean) {
    const known = basicInvalidKeys.includes(key);
    if (valid && known) basicInvalidKeys = basicInvalidKeys.filter((item) => item !== key);
    else if (!valid && !known) basicInvalidKeys = [...basicInvalidKeys, key];
  }

  function priceValue(key: string): unknown {
    const param = form.params[key];
    if (param !== undefined && param !== null) return param;
    return form.info[key];
  }

  function setPrice(key: string, value: unknown) {
    const nextParams: JsonRecord = { ...form.params };
    const nextInfo: JsonRecord = { ...form.info };
    if (value === undefined) {
      delete nextParams[key];
      if (key in nextInfo || key in initialInfo || key in initialParams) nextInfo[key] = null;
    } else {
      nextParams[key] = value;
      nextInfo[key] = value;
    }
    form.params = nextParams;
    form.info = nextInfo;
  }

  function setInfoEntries(next: JsonRecord) {
    const nextParams: JsonRecord = { ...form.params };
    let paramsChanged = false;
    for (const [key, value] of Object.entries(next)) {
      if (sameValue(value, form.info[key])) continue;
      if (key in nextParams || MIRRORED_PRICING_KEYS.has(key)) {
        if (value === undefined || value === null) {
          if (key in nextParams) {
            delete nextParams[key];
            paramsChanged = true;
          }
        } else {
          nextParams[key] = value;
          paramsChanged = true;
        }
      }
    }
    for (const key of Object.keys(form.info)) {
      if (!(key in next) && key in nextParams) {
        delete nextParams[key];
        paramsChanged = true;
      }
    }
    if (paramsChanged) form.params = nextParams;
    form.info = next;
  }

  function setParamsEntries(next: JsonRecord) {
    const nextInfo: JsonRecord = { ...form.info };
    let infoChanged = false;
    for (const key of Object.keys(form.params)) {
      if (!(key in next) && MIRRORED_PRICING_KEYS.has(key) && key in nextInfo) {
        nextInfo[key] = null;
        infoChanged = true;
      }
    }
    for (const [key, value] of Object.entries(next)) {
      if (value === undefined || !MIRRORED_PRICING_KEYS.has(key)) continue;
      if (sameValue(value, form.params[key])) continue;
      nextInfo[key] = value;
      infoChanged = true;
    }
    if (infoChanged) form.info = nextInfo;
    form.params = next;
  }

  function sameValue(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (a === null || b === null || a === undefined || b === undefined) return false;
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }

  function buildInput(): ModelInput {
    const create = !deployment;
    const params: JsonRecord = {};
    const removals: string[] = [];

    for (const [key, value] of Object.entries(form.params)) {
      if (value === undefined) continue;
      if (create || !(key in initialParams) || !sameValue(value, initialParams[key])) params[key] = value;
    }
    if (!create) {
      for (const key of Object.keys(initialParams)) {
        if (!(key in form.params) || form.params[key] === undefined) removals.push(key);
      }
    }

    const apiBase = form.apiBase.trim();
    let apiBaseValue: string | undefined;
    if (create) {
      apiBaseValue = apiBase || undefined;
    } else if (apiBase !== initialApiBase.trim()) {
      if (apiBase) apiBaseValue = apiBase;
      else if (initialApiBase) removals.push("api_base");
    }

    const credential = form.credentialName.trim();
    if (create) {
      if (credential) params.litellm_credential_name = credential;
    } else if (credential !== initialCredential.trim()) {
      if (credential) params.litellm_credential_name = credential;
      else if (initialCredential) removals.push("litellm_credential_name");
    }

    const apiKey = form.apiKey.trim();
    // The proxy omits api_key from /v2/model/info, so hadApiKey is almost always
    // false; the explicit checkbox is the reliable signal. Removing a key that
    // was never set is a verified no-op (200) on the proxy.
    if (!apiKey && !create && clearApiKey) removals.push("api_key");

    const info: JsonRecord = {};
    for (const [key, value] of Object.entries(form.info)) {
      if (key === "blocked" || value === undefined) continue;
      if (create || !(key in initialInfo) || !sameValue(value, initialInfo[key])) info[key] = value;
    }
    const blockedChanged = create || form.blocked !== initialBlocked;
    if (blockedChanged) info.blocked = form.blocked;

    return {
      id: deployment?.id,
      modelName: form.modelName.trim(),
      upstream: form.upstream.trim(),
      apiKey: apiKey || undefined,
      apiBase: apiBaseValue,
      params,
      info,
      paramsToRemove: removals,
      blocked: blockedChanged ? form.blocked : undefined,
    };
  }

  const preview = $derived.by(() => {
    try {
      const input = buildInput();
      return JSON.stringify(deployment ? modelUpdatePayload(input) : modelCreatePayload(input), null, 2);
    } catch (reason) {
      return JSON.stringify({ error: reason instanceof Error ? reason.message : String(reason) }, null, 2);
    }
  });

  const previewRoute = $derived(deployment ? `PATCH /model/${deployment.id}/update` : "POST /model/new");

  async function copyPreview() {
    if (await copyText(preview)) {
      copied = true;
      window.setTimeout(() => (copied = false), 1500);
    }
  }

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    await attemptSubmit();
  };

  const attemptSubmit = async (confirmed = false) => {
    if (!form.modelName.trim()) { tab = "basics"; error = "Model name (model group) wajib diisi."; return; }
    if (!form.upstream.trim()) { tab = "basics"; error = "Upstream model wajib diisi, contoh: openai/gpt-4o."; return; }
    if (basicInvalid) { tab = "basics"; error = "Ada angka yang tidak valid di field dasar. Perbaiki dulu."; return; }
    if (paramsInvalid) { tab = "params"; error = "Ada JSON yang tidak valid di LiteLLM params. Perbaiki dulu."; return; }
    if (infoInvalid) { tab = "info"; error = "Ada JSON yang tidak valid di model_info. Perbaiki dulu."; return; }

    busy = true;
    error = "";
    orphanMessage = "";
    orphanIds = null;
    orphanError = "";
    orphanDone = false;
    try {
      if (!deployment && !confirmed && config) {
        const name = form.modelName.trim();
        const upstream = form.upstream.trim();
        try {
          const fresh = await fetchModelDeployments(config);
          const sameName = fresh.filter((item) => item.modelName === name);
          const exact = sameName.filter((item) => item.upstream === upstream);
          if (exact.length) {
            tab = "basics";
            error = `Deployment identik sudah ada (id ${exact.map((item) => item.id).join(", ")}). Ubah upstream/nama atau batalkan.`;
            return;
          }
          if (sameName.length) {
            tab = "basics";
            duplicateState = { kind: "group", count: sameName.length };
            return;
          }
        } catch {
          // Duplicate check unavailable — proceed; the server stays the source of truth.
        }
      }
      await onSave(buildInput());
      onClose();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Gagal menyimpan model";
      if (!deployment && isSavedToDatabaseError(message)) {
        // The DB row was committed but router registration failed — surface the orphan.
        orphanMessage = message;
        orphanIds = extractDeploymentIdsFromMessage(message);
      } else {
        error = message;
      }
    } finally {
      busy = false;
    }
  };

  const confirmGroupAdd = () => { void attemptSubmit(true); };

  const removeOrphans = async () => {
    if (!config || !orphanIds?.length) return;
    orphanBusy = true;
    orphanError = "";
    try {
      for (const id of orphanIds) await deleteModel(config, id);
      orphanDone = true;
      onOrphansRemoved?.(orphanIds);
    } catch (reason) {
      orphanError = reason instanceof Error ? reason.message : "Gagal menghapus baris yatim";
    } finally {
      orphanBusy = false;
    }
  };

  function resetDuplicateState() {
    if (duplicateState.kind !== "idle") duplicateState = { kind: "idle" };
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "basics", label: "Basics" },
    { id: "params", label: "LiteLLM params" },
    { id: "info", label: "Model info" },
    { id: "preview", label: "Request preview" },
  ];
</script>

<Modal
  {open}
  onClose={() => !busy && onClose()}
  title={deployment ? `Edit deployment · ${deployment.modelName}` : "Add model deployment"}
  description={deployment ? "Update memakai PATCH /model/{id}/update agar litellm_params dan model_info sama-sama tersimpan." : "Deployment baru dibuat dengan POST /model/new. Semua parameter LiteLLM dapat diatur di sini."}
  width="max-w-3xl"
>
  <form onsubmit={submit}>
    <div class="border-b divider px-4 sm:px-5">
      <div class="tabs-scroll flex gap-4">
        {#each tabs as item (item.id)}
          <button
            type="button"
            onclick={() => (tab = item.id)}
            class={`whitespace-nowrap border-b-2 px-0 py-2.5 text-px10 ${tab === item.id ? "border-violet-400 text-zinc-100" : "border-transparent text-zinc-500 hover:text-zinc-300"}`}
          >{item.label}</button>
        {/each}
      </div>
    </div>

    <div class={tab === "basics" ? "space-y-4 p-4 sm:p-5" : "hidden"}>
      {#if orphanIds !== null}
        <div class={`rounded-md border p-3 ${orphanDone ? "border-emerald-400/20 bg-emerald-400/[.06]" : "border-red-400/20 bg-red-400/[.06]"}`}>
          {#if orphanDone}
            <p class="text-px10 font-medium text-emerald-300">Baris yatim dihapus dari database.</p>
            <p class="muted mt-1 text-px9 leading-relaxed">Daftar deployment diperbarui otomatis. Deployment belum terdaftar di router — buat ulang dengan upstream berprefix provider.</p>
          {:else}
            <p class="text-px10 font-medium text-red-300">Deployment tersimpan di database tetapi tidak terdaftar di router</p>
            <p class="muted mt-1 text-px9 leading-relaxed">
              Proxy mengembalikan 500 tanpa membatalkan tulis DB (penyebab umum: upstream tanpa prefix provider).
              Baris berikut yatim — tidak tampil di list dan memicu log error tiap ~30 detik sampai dihapus:
            </p>
            {#each orphanIds as id (id)}
              <p class="mt-1.5 break-all font-mono text-px9 text-zinc-300">{id}</p>
            {/each}
            {#if !orphanIds.length}
              <p class="muted mt-1.5 text-px9 leading-relaxed">Id tidak bisa diekstrak dari pesan. Pesan mentah: <span class="font-mono">{orphanMessage}</span> — periksa log proxy ('Error upserting deployment').</p>
            {/if}
            {#if orphanError}<p class="mt-2 text-px9 text-red-300">{orphanError}</p>{/if}
            {#if orphanIds.length && config}
              <button type="button" class="btn btn-danger btn-sm mt-2.5" onclick={removeOrphans} disabled={orphanBusy}>
                <Trash2 size={11} />{orphanBusy ? "Menghapus…" : "Hapus baris yatim"}
              </button>
            {/if}
          {/if}
        </div>
      {/if}
      {#if duplicateState.kind === "group"}
        <div class="rounded-md border border-amber-400/20 bg-amber-400/[.06] p-3">
          <p class="text-px10 font-medium text-amber-300">Grup ini sudah punya {duplicateState.count} deployment</p>
          <p class="muted mt-1 text-px9 leading-relaxed">Deployment baru akan ditambahkan ke grup yang sama — load-balancing yang sah, bukan duplikat. Lanjutkan hanya jika memang dimaksudkan.</p>
          <button type="button" class="btn btn-sm mt-2.5" onclick={confirmGroupAdd} disabled={busy}>Tambahkan deployment ke grup</button>
        </div>
      {/if}
      <div class="grid grid-cols-2 gap-3">
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Model group / model_name<InfoTooltip text="Nama yang dipakai client saat memanggil LiteLLM. Satu model group boleh punya beberapa deployment." /></span>
          <input class="input text-px11" placeholder="e.g. gpt-4o-prod" bind:value={form.modelName} oninput={resetDuplicateState} />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Upstream model (litellm_params.model)<InfoTooltip text="Model provider yang sebenarnya, dengan prefix provider. Contoh: openai/gpt-4o, azure/my-deployment, anthropic/claude-sonnet-4." /></span>
          <input class="input font-mono text-px11" placeholder="openai/gpt-4o" bind:value={form.upstream} oninput={resetDuplicateState} />
          {#if form.upstream.trim() && !form.upstream.includes("/")}
            <p class="mt-1.5 rounded-md border border-amber-400/20 bg-amber-400/[.06] p-2 text-px8 leading-relaxed text-amber-300/90">
              Tanpa prefix provider (mis. <span class="font-mono">coralbricks/</span>, <span class="font-mono">openai/</span>, <span class="font-mono">nvidia_nim/</span>) deployment bisa gagal terdaftar di router — contoh valid: <span class="font-mono">coralbricks/deepseek-v4.1-flash-value</span>. Nama tanpa prefix tetap sah untuk provider default (mis. <span class="font-mono">gpt-4o</span>).
            </p>
          {/if}
        </label>

        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Mode<InfoTooltip text="model_info.mode menentukan jenis endpoint model: chat, embedding, image_generation, audio, responses, rerank, dan lainnya." /></span>
          <input
            class="input font-mono text-px11"
            list="model-mode-options"
            placeholder="chat"
            value={typeof form.info.mode === "string" ? form.info.mode : ""}
            oninput={(event) => setInfoValue("mode", (event.currentTarget as HTMLInputElement).value.trim() || undefined)}
          />
          <datalist id="model-mode-options">{#each MODEL_MODES as mode (mode)}<option value={mode}></option>{/each}</datalist>
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Provider override (custom_llm_provider)<InfoTooltip text="Opsional. Biasanya provider dideteksi dari prefix upstream model. Isi hanya jika perlu override." /></span>
          <input
            class="input font-mono text-px11"
            list="llm-provider-options"
            placeholder="auto"
            value={typeof form.params.custom_llm_provider === "string" ? form.params.custom_llm_provider : ""}
            oninput={(event) => setParamValue("custom_llm_provider", (event.currentTarget as HTMLInputElement).value.trim() || undefined)}
          />
          <datalist id="llm-provider-options">{#each LITELLM_PROVIDERS as provider (provider)}<option value={provider}></option>{/each}</datalist>
        </label>

        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">API base (opsional)<InfoTooltip text="litellm_params.api_base. Bisa berupa URL, path, atau referensi os.environ/NAMA." /></span>
          <input class="input font-mono text-px11" placeholder="https://api.openai.com/v1" bind:value={form.apiBase} />
        </label>
        <div class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">API key {#if deployment}<span class="text-zinc-700">(kosongkan untuk mempertahankan)</span>{/if}<InfoTooltip text="litellm_params.api_key. Dapat berupa nilai langsung atau os.environ/NAMA. Key lama tidak pernah dikirim ulang oleh UI; proxy menyembunyikan api_key dari daftar deployment, jadi UI tidak bisa memverifikasi apakah key tersimpan." /></span>
          <input
            class="input font-mono text-px11"
            type="password"
            autocomplete="new-password"
            placeholder={hadApiKey ? "•••••••• (tersimpan)" : "sk-…"}
            bind:value={form.apiKey}
            oninput={() => (clearApiKey = false)}
          />
          {#if deployment}
            <label class="mt-1.5 flex cursor-pointer items-center gap-2 text-px8 text-zinc-500">
              <input
                type="checkbox"
                class="accent-violet-500"
                bind:checked={clearApiKey}
                onchange={(event) => { if ((event.currentTarget as HTMLInputElement).checked) form.apiKey = ""; }}
              />
              Hapus API key tersimpan (jika ada) — dikirim sebagai litellm_params_to_remove; no-op jika key tidak tersimpan
            </label>
          {/if}
        </div>

        <label class="col-span-2">
          <span class="field-label flex items-center gap-1.5">LLM Credential (opsional)<InfoTooltip text="litellm_credential_name. Credential disimpan terpisah dan dipakai menggantikan api_key. Kelola di tab LLM Credentials." /></span>
          <select
            class="select text-px11"
            value={form.credentialName}
            onchange={(event) => {
              form.credentialName = (event.currentTarget as HTMLSelectElement).value;
              if (form.credentialName) {
                form.apiKey = "";
                if (hadApiKey) clearApiKey = true;
              } else {
                clearApiKey = false;
              }
            }}
          >
            <option value="">None — gunakan API key / params</option>
            {#if form.credentialName && !credentials.some((credential) => credential.name === form.credentialName)}
              <option value={form.credentialName}>{form.credentialName} (current)</option>
            {/if}
            {#each credentials as credential (credential.name)}
              <option value={credential.name}>{credential.displayName}{credential.provider ? ` · ${credential.provider}` : ""}</option>
            {/each}
          </select>
        </label>

        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Input price ($ / 1M tokens)<InfoTooltip text="Ditulis ke litellm_params.input_cost_per_token (USD per token) dan dicerminkan ke model_info. Kosongkan untuk menghapus override harga." /></span>
          <ParamValueInput
            kind="pricePerMillion"
            value={priceValue("input_cost_per_token")}
            onChange={(value) => setPrice("input_cost_per_token", value)}
            onValidity={(valid) => reportBasicValidity("input_cost_per_token", valid)}
            placeholder="2.50"
          />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Output price ($ / 1M tokens)<InfoTooltip text="Ditulis ke litellm_params.output_cost_per_token (USD per token) dan dicerminkan ke model_info. Kosongkan untuk menghapus override harga." /></span>
          <ParamValueInput
            kind="pricePerMillion"
            value={priceValue("output_cost_per_token")}
            onChange={(value) => setPrice("output_cost_per_token", value)}
            onValidity={(valid) => reportBasicValidity("output_cost_per_token", valid)}
            placeholder="10.00"
          />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Cache read price ($ / 1M tokens)<InfoTooltip text="Ditulis ke litellm_params.cache_read_input_token_cost (USD per token) dan dicerminkan ke model_info. Dipakai cost calculator untuk token yang dibaca dari prompt cache. Kosongkan untuk menghapus override harga." /></span>
          <ParamValueInput
            kind="pricePerMillion"
            value={priceValue("cache_read_input_token_cost")}
            onChange={(value) => setPrice("cache_read_input_token_cost", value)}
            onValidity={(valid) => reportBasicValidity("cache_read_input_token_cost", valid)}
            placeholder="0.15"
          />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Cache write price ($ / 1M tokens)<InfoTooltip text="Ditulis ke litellm_params.cache_creation_input_token_cost (USD per token) dan dicerminkan ke model_info. Dipakai cost calculator untuk token yang ditulis ke prompt cache. Kosongkan untuk menghapus override harga." /></span>
          <ParamValueInput
            kind="pricePerMillion"
            value={priceValue("cache_creation_input_token_cost")}
            onChange={(value) => setPrice("cache_creation_input_token_cost", value)}
            onValidity={(valid) => reportBasicValidity("cache_creation_input_token_cost", valid)}
            placeholder="0.375"
          />
        </label>

        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Context window (max_input_tokens)<InfoTooltip text={deployment ? "model_info.max_input_tokens. Kosongkan untuk membiarkan nilai tersimpan (PATCH tidak menghapus field ini)." : "model_info.max_input_tokens. Kosongkan untuk memakai nilai dari LiteLLM cost map."} /></span>
          <ParamValueInput
            kind="integer"
            value={form.info.max_input_tokens}
            onChange={(value) => setInfoValue("max_input_tokens", value)}
            onValidity={(valid) => reportBasicValidity("max_input_tokens", valid)}
            placeholder="128000"
          />
        </label>
        <label class="col-span-2 sm:col-span-1">
          <span class="field-label flex items-center gap-1.5">Max output tokens<InfoTooltip text={deployment ? "model_info.max_output_tokens. Kosongkan untuk membiarkan nilai tersimpan (PATCH tidak menghapus field ini)." : "model_info.max_output_tokens. Kosongkan untuk memakai nilai dari LiteLLM cost map atau max_tokens."} /></span>
          <ParamValueInput
            kind="integer"
            value={form.info.max_output_tokens}
            onChange={(value) => setInfoValue("max_output_tokens", value)}
            onValidity={(valid) => reportBasicValidity("max_output_tokens", valid)}
            placeholder="16384"
          />
        </label>
      </div>

      <ReasoningEffortField info={form.info} onPatch={patchInfo} />

      <label class="flex cursor-pointer items-center gap-2.5 rounded-md border divider p-3">
        <input type="checkbox" class="accent-violet-500" bind:checked={form.blocked} />
        <span class="flex items-center gap-1.5 text-px10 text-zinc-300">Blocked (deployment tidak menerima request)<InfoTooltip text="Flag admin untuk pause deployment. Dikirim sebagai blocked di top-level request dan model_info.blocked." /></span>
      </label>
    </div>

    <div class={tab === "params" ? "space-y-3 p-4 sm:p-5" : "hidden"}>
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-px11 font-medium text-zinc-200">litellm_params</p>
          <p class="muted mt-1 text-px9 leading-relaxed">Semua parameter di luar field Basics. Field yang kosong tidak dikirim; pada edit, parameter yang dihapus dikirim lewat <span class="font-mono">litellm_params_to_remove</span>.</p>
        </div>
        <span class="badge">{Object.keys(form.params).filter((key) => !MODEL_PARAM_EXCLUDE.includes(key)).length} set</span>
      </div>
      <ParamEditor
        entries={form.params}
        onChange={setParamsEntries}
        definitions={LITELLM_PARAM_DEFS}
        groups={PARAM_GROUPS}
        exclude={MODEL_PARAM_EXCLUDE}
        onInvalidChange={(invalid) => (paramsInvalid = invalid)}
        addLabel="Add LiteLLM param"
      />
    </div>

    <div class={tab === "info" ? "space-y-3 p-4 sm:p-5" : "hidden"}>
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-px11 font-medium text-zinc-200">model_info</p>
          <p class="muted mt-1 text-px9 leading-relaxed">Metadata deployment. Field pricing/context/mode yang utama ada di tab Basics. Field yang belum ada di katalog tetap muncul sebagai custom dan bisa diedit. PATCH menggabungkan metadata, jadi field yang tidak diubah tetap aman.</p>
        </div>
        <span class="badge">{Object.keys(form.info).filter((key) => !MODEL_INFO_EXCLUDE.includes(key)).length} set</span>
      </div>
      <ParamEditor
        entries={form.info}
        onChange={setInfoEntries}
        definitions={MODEL_INFO_DEFS}
        groups={INFO_GROUPS}
        exclude={MODEL_INFO_EXCLUDE}
        allowRemove={false}
        onInvalidChange={(invalid) => (infoInvalid = invalid)}
        addLabel="Add model_info field"
      />
    </div>

    <div class={tab === "preview" ? "space-y-3 p-4 sm:p-5" : "hidden"}>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-px11 font-medium text-zinc-200">{previewRoute}</p>
          <p class="muted mt-1 text-px9">Payload ini yang akan dikirim. Hanya perubahan yang dikirim saat edit.</p>
        </div>
        <button type="button" class="btn btn-sm" onclick={copyPreview}>
          {#if copied}<Check size={11} />Copied{:else}<Copy size={11} />Copy JSON{/if}
        </button>
      </div>
      <pre class="max-h-[46vh] overflow-auto rounded-lg border divider bg-black/20 p-3 font-mono text-px9 leading-relaxed text-zinc-300">{preview}</pre>
    </div>

    <div class="border-t divider px-4 py-3 sm:px-5">
      {#if error}<p class="mb-3 rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 text-red-300">{error}</p>{/if}
      <p class="flex flex-wrap items-center gap-1.5 text-px9 leading-relaxed text-zinc-600">
        <InfoTooltip text="Operasi ini mengubah konfigurasi model di database LiteLLM." label="About this operation" />
        Deployment ID: <span class="font-mono">{deployment?.id || "auto"}</span>
        <span class="text-zinc-700">·</span>
        <a href="https://docs.litellm.ai/docs/proxy/model_management" target="_blank" rel="noreferrer" class="text-zinc-500 hover:text-violet-300">LiteLLM model docs</a>
      </p>
    </div>

    <footer class="flex flex-col-reverse gap-2 border-t divider px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
      <button type="button" class="btn" onclick={onClose} disabled={busy}>Cancel</button>
      <button class="btn btn-primary" type="submit" disabled={busy}>
        {#if busy}<span class="h-3 w-3 animate-spin rounded-full border border-black/30 border-t-black"></span>Saving…
        {:else if deployment}<Save size={12} />Save deployment
        {:else}<Plus size={12} />Add deployment{/if}
      </button>
    </footer>
  </form>
</Modal>

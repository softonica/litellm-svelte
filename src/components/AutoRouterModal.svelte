<script lang="ts">
  import { untrack } from "svelte";
  import { Check, Copy, Plus, Save, Trash2 } from "@lucide/svelte";
  import type { ModelDeployment } from "../types";
  import type { ModelInput } from "../lib/litellm";
  import { copyText } from "../lib/format";
  import {
    AUTO_ROUTER_KINDS,
    autoRouterConfig,
    autoRouterDefaultModel,
    autoRouterEmbeddingModel,
    autoRouterKind,
    autoRouterKindInfo,
    type AutoRouterKind,
  } from "../lib/models";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";
  import ModelMultiSelect from "./ModelMultiSelect.svelte";

  type JsonRecord = Record<string, unknown>;
  type SemanticRoute = { name: string; utterances: string; description: string };

  const TIERS = ["SIMPLE", "MEDIUM", "COMPLEX", "REASONING"] as const;
  const TIER_HINTS: Record<(typeof TIERS)[number], string> = {
    SIMPLE: "Pertanyaan singkat, klasifikasi, ekstraksi sederhana.",
    MEDIUM: "Tugas umum: ringkasan, drafting, tanya jawab biasa.",
    COMPLEX: "Multi-step reasoning, coding, analisis mendalam.",
    REASONING: "Tugas tersulit; biasanya model paling mahal.",
  };
  const MANAGED_KEYS: Record<AutoRouterKind, string[]> = {
    semantic: ["routes"],
    complexity: ["tiers", "tier_model_configs"],
    adaptive: ["available_models"],
    quality: ["available_models"],
    switchyard: [],
  };
  const DEFAULT_PARAM: Record<AutoRouterKind, string> = {
    semantic: "auto_router_default_model",
    complexity: "complexity_router_default_model",
    adaptive: "adaptive_router_default_model",
    quality: "quality_router_default_model",
    switchyard: "",
  };

  let {
    open,
    router,
    modelNames,
    onClose,
    onSave,
  }: {
    open: boolean;
    router: ModelDeployment | null;
    modelNames: string[];
    onClose: () => void;
    onSave: (input: ModelInput) => Promise<void>;
  } = $props();

  let name = $state("");
  let kind = $state<AutoRouterKind>("complexity");
  let tiers = $state<Record<string, string[]>>({});
  let otherTiers = $state<Record<string, string[]>>({});
  let availableModels = $state<string[]>([]);
  let defaultModel = $state("");
  let embeddingModel = $state("");
  let semanticRoutes = $state<SemanticRoute[]>([]);
  let quickTierModel = $state("");
  let extraConfig = $state("{}");
  // Classifier/plugin configs can contain api_key/password fields. Keep those out of
  // the editor and the preview, but merge them back into the payload on save.
  let hiddenExtra = $state<JsonRecord>({});
  let busy = $state(false);
  let error = $state("");
  let copied = $state(false);

  const editing = $derived(Boolean(router));
  const kindInfo = $derived(autoRouterKindInfo(kind));
  const modelOptions = $derived(
    [...new Set(modelNames.filter((item) => item && item !== router?.modelName))].sort((a, b) => a.localeCompare(b)),
  );
  const tierModels = $derived(unique(TIERS.flatMap((tier) => tiers[tier] ?? [])));
  const defaultOptions = $derived(tierModels.length ? tierModels : modelOptions);

  function unique(values: string[]): string[] {
    return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  }

  function emptyTiers(): Record<string, string[]> {
    return { SIMPLE: [], MEDIUM: [], COMPLEX: [], REASONING: [] };
  }

  function parseJsonObject(text: string): JsonRecord {
    const parsed = JSON.parse(text || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Config harus berupa object JSON, bukan array atau nilai lain.");
    }
    return parsed as JsonRecord;
  }

  function modelsFrom(value: unknown): string[] {
    if (typeof value === "string") return value.trim() ? [value.trim()] : [];
    if (Array.isArray(value)) return unique(value.flatMap(modelsFrom));
    if (value && typeof value === "object") {
      const row = value as JsonRecord;
      for (const key of ["model_name", "model", "model_group", "name"]) {
        if (typeof row[key] === "string" && (row[key] as string).trim()) return [(row[key] as string).trim()];
      }
    }
    return [];
  }

  function isPlainObject(value: unknown): value is JsonRecord {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function isSecretKey(key: string): boolean {
    const normalized = key.replace(/[^a-z0-9]/gi, "").toLowerCase();
    return (
      normalized.startsWith("apikey") ||
      normalized.startsWith("password") ||
      normalized.endsWith("password") ||
      normalized.startsWith("secret") ||
      normalized.endsWith("secret") ||
      normalized === "authorization" ||
      normalized === "accesstoken" ||
      normalized === "refreshtoken" ||
      normalized === "token"
    );
  }

  function splitSecrets(value: JsonRecord): { visible: JsonRecord; hidden: JsonRecord } {
    const visible: JsonRecord = {};
    const hidden: JsonRecord = {};
    for (const [key, item] of Object.entries(value)) {
      if (isSecretKey(key)) {
        hidden[key] = item;
      } else if (isPlainObject(item)) {
        const nested = splitSecrets(item);
        visible[key] = nested.visible;
        if (Object.keys(nested.hidden).length) hidden[key] = nested.hidden;
      } else {
        visible[key] = item;
      }
    }
    return { visible, hidden };
  }

  function mergeHidden(parsed: unknown, hidden: unknown): unknown {
    if (isPlainObject(hidden)) {
      const output: JsonRecord = isPlainObject(parsed) ? { ...parsed } : {};
      for (const [key, value] of Object.entries(hidden)) {
        output[key] = key in output ? mergeHidden(output[key], value) : value;
      }
      return output;
    }
    return parsed === undefined ? hidden : parsed;
  }

  function maskSecret(value: unknown): string {
    if (typeof value === "string" && value.length > 8) return `${value.slice(0, 4)}…${value.slice(-4)}`;
    return "<redacted>";
  }

  function redactSecrets(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(redactSecrets);
    if (isPlainObject(value)) {
      const output: JsonRecord = {};
      for (const [key, item] of Object.entries(value)) {
        output[key] = isSecretKey(key) ? maskSecret(item) : redactSecrets(item);
      }
      return output;
    }
    return value;
  }

  function extraFromConfig(config: JsonRecord): JsonRecord {
    const extra: JsonRecord = { ...config };
    for (const key of MANAGED_KEYS[kind]) delete extra[key];
    return extra;
  }

  function reset() {
    error = "";
    copied = false;
    if (!router) {
      name = "";
      kind = "complexity";
      tiers = emptyTiers();
      otherTiers = {};
      availableModels = [];
      defaultModel = "";
      embeddingModel = "";
      semanticRoutes = [];
      quickTierModel = "";
      extraConfig = "{}";
      hiddenExtra = {};
      return;
    }

    const detected = autoRouterKind(router) ?? "semantic";
    kind = detected;
    name = router.modelName;
    const config = autoRouterConfig(router);
    tiers = emptyTiers();
    otherTiers = {};
    availableModels = [];
    defaultModel = autoRouterDefaultModel(router);
    embeddingModel = autoRouterEmbeddingModel(router);
    semanticRoutes = [];
    quickTierModel = "";

    if (detected === "complexity") {
      const rawTiers = config.tiers && typeof config.tiers === "object" ? (config.tiers as JsonRecord) : {};
      for (const [tier, value] of Object.entries(rawTiers)) {
        const models = modelsFrom(value);
        if ((TIERS as readonly string[]).includes(tier)) tiers[tier] = models;
        else otherTiers[tier] = models;
      }
    } else if (detected === "adaptive" || detected === "quality") {
      availableModels = modelsFrom(config.available_models);
    } else if (detected === "semantic") {
      const routes = Array.isArray(config.routes) ? config.routes : [];
      semanticRoutes = routes.map((route) => {
        if (typeof route === "string") return { name: route, utterances: "", description: "" };
        const row = route && typeof route === "object" ? (route as JsonRecord) : {};
        const utterances = Array.isArray(row.utterances) ? row.utterances.map(String).join("\n") : "";
        return {
          name: typeof row.name === "string" ? row.name : typeof row.model === "string" ? row.model : "",
          utterances,
          description: typeof row.description === "string" ? row.description : "",
        };
      });
      if (!semanticRoutes.length) semanticRoutes = [{ name: "", utterances: "", description: "" }];
    }

    const safeConfig = detected === "switchyard" ? config : extraFromConfig(config);
    const split = splitSecrets(safeConfig);
    hiddenExtra = split.hidden;
    extraConfig = JSON.stringify(split.visible, null, 2);
  }

  $effect(() => {
    if (!open) return;
    // Reset reads form state (kind) for its defaults; keep that out of the effect's
    // dependency graph so choosing a router type does not re-run the initializer.
    untrack(reset);
  });

  function selectKind(next: AutoRouterKind) {
    if (editing || next === kind) return;
    kind = next;
    error = "";
    tiers = emptyTiers();
    otherTiers = {};
    availableModels = [];
    defaultModel = "";
    embeddingModel = "";
    semanticRoutes = [{ name: "", utterances: "", description: "" }];
    quickTierModel = "";
    hiddenExtra = {};
    extraConfig =
      next === "switchyard"
        ? JSON.stringify(
            {
              models: {
                capable: modelOptions[0] ?? "your-capable-model",
                efficient: modelOptions[1] ?? "your-efficient-model",
              },
            },
            null,
            2,
          )
        : "{}";
  }

  function fillAllTiers() {
    if (!quickTierModel) return;
    tiers = { SIMPLE: [quickTierModel], MEDIUM: [quickTierModel], COMPLEX: [quickTierModel], REASONING: [quickTierModel] };
    if (!defaultModel) defaultModel = quickTierModel;
  }

  function addTierModel(tier: string, models: string[]) {
    tiers = { ...tiers, [tier]: models };
    if (!defaultModel && models.length) defaultModel = models[0];
  }

  function addRoute() {
    semanticRoutes = [...semanticRoutes, { name: "", utterances: "", description: "" }];
  }

  function removeRoute(index: number) {
    semanticRoutes = semanticRoutes.filter((_, itemIndex) => itemIndex !== index);
    if (!semanticRoutes.length) semanticRoutes = [{ name: "", utterances: "", description: "" }];
  }

  function buildInput(): ModelInput {
    const modelName = name.trim();
    if (!modelName) throw new Error("Nama auto router wajib diisi.");
    if (!editing && !/^[A-Za-z0-9._/-]+$/.test(modelName)) {
      throw new Error("Nama router hanya boleh berisi huruf, angka, titik, garis bawah, strip, dan slash.");
    }

    const params: JsonRecord = {};
    const removals: string[] = [];
    const upstream = editing ? router?.upstream || kindInfo.model : kindInfo.model;
    let extra: JsonRecord = {};
    if (kind !== "switchyard") {
      try {
        extra = mergeHidden(parseJsonObject(extraConfig), hiddenExtra) as JsonRecord;
      } catch (reason) {
        throw new Error(`Config tambahan tidak valid: ${reason instanceof Error ? reason.message : String(reason)}`);
      }
    }

    if (kind === "complexity") {
      const configuredTiers: Record<string, string[]> = {};
      for (const tier of TIERS) {
        const models = tiers[tier] ?? [];
        if (models.length) configuredTiers[tier] = models;
      }
      for (const [tier, models] of Object.entries(otherTiers)) {
        if (models.length) configuredTiers[tier] = models;
      }
      if (!Object.keys(configuredTiers).length) throw new Error("Pilih minimal satu model untuk tier complexity router.");
      const config: JsonRecord = { ...extra, tiers: configuredTiers };
      if (!("classifier_type" in config)) config.classifier_type = "heuristic";
      const fallback = defaultModel || tierModels[0] || "";
      if (!fallback) throw new Error("Default model wajib dipilih.");
      params.complexity_router_config = config;
      params.complexity_router_default_model = fallback;
    } else if (kind === "semantic") {
      const routes = semanticRoutes
        .map((route) => ({
          name: route.name.trim(),
          utterances: route.utterances.split("\n").map((item) => item.trim()).filter(Boolean),
          description: route.description.trim() || undefined,
        }))
        .filter((route) => route.name);
      if (!routes.length) throw new Error("Tambahkan minimal satu route dengan model tujuan.");
      const missingUtterances = routes.find((route) => !route.utterances.length);
      if (missingUtterances) throw new Error(`Route ${missingUtterances.name} belum punya contoh utterances.`);
      const fallback = defaultModel.trim();
      if (!fallback) throw new Error("Default model wajib dipilih.");
      const embedding = embeddingModel.trim();
      if (!embedding) throw new Error("Embedding model wajib diisi untuk semantic router.");
      params.auto_router_config = JSON.stringify({ ...extra, routes });
      params.auto_router_default_model = fallback;
      params.auto_router_embedding_model = embedding;
    } else if (kind === "adaptive" || kind === "quality") {
      if (!availableModels.length) throw new Error("Pilih minimal satu model untuk available_models.");
      const config: JsonRecord = { ...extra, available_models: availableModels };
      if (kind === "adaptive") {
        params.adaptive_router_config = config;
        if (defaultModel.trim()) params.adaptive_router_default_model = defaultModel.trim();
      } else {
        params.quality_router_config = config;
        if (defaultModel.trim()) params.quality_router_default_model = defaultModel.trim();
      }
    } else {
      let config: JsonRecord;
      try {
        config = mergeHidden(parseJsonObject(extraConfig), hiddenExtra) as JsonRecord;
      } catch (reason) {
        throw new Error(`Switchyard config tidak valid: ${reason instanceof Error ? reason.message : String(reason)}`);
      }
      const models = config.models && typeof config.models === "object" ? (config.models as JsonRecord) : {};
      if (typeof models.capable !== "string" || !models.capable.trim()) throw new Error("Switchyard config.models.capable wajib diisi.");
      if (typeof models.efficient !== "string" || !models.efficient.trim()) throw new Error("Switchyard config.models.efficient wajib diisi.");
      if (models.capable === models.efficient) throw new Error("Model capable dan efficient harus berbeda.");
      params.switchyard_router_config = config;
    }

    if (editing && router) {
      const defaultKey = DEFAULT_PARAM[kind];
      if (defaultKey) {
        if (!(defaultKey in params) && typeof router.params[defaultKey] === "string") removals.push(defaultKey);
        if (!(defaultKey in params)) delete params[defaultKey];
      }
      if (kind === "semantic") {
        if (!("auto_router_embedding_model" in params) && typeof router.params.auto_router_embedding_model === "string") {
          removals.push("auto_router_embedding_model");
        }
        // This form writes an inline auto_router_config; LiteLLM accepts a path or
        // an inline config, not both.
        if (typeof router.params.auto_router_config_path === "string") removals.push("auto_router_config_path");
      }
    }

    return {
      id: router?.id,
      modelName,
      upstream,
      params,
      paramsToRemove: removals,
    };
  }

  function previewPayload(): string {
    try {
      const input = buildInput();
      return JSON.stringify(
        redactSecrets({
          model_name: input.modelName,
          litellm_params: { ...input.params, model: input.upstream },
          ...(input.paramsToRemove?.length ? { litellm_params_to_remove: input.paramsToRemove } : {}),
        }),
        null,
        2,
      );
    } catch (reason) {
      return JSON.stringify({ error: reason instanceof Error ? reason.message : String(reason) }, null, 2);
    }
  }

  const preview = $derived(previewPayload());

  async function copyPreview() {
    if (await copyText(preview)) {
      copied = true;
      window.setTimeout(() => (copied = false), 1500);
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = "";
    try {
      await onSave(buildInput());
      onClose();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal menyimpan auto router";
    } finally {
      busy = false;
    }
  }
</script>

<Modal
  {open}
  onClose={() => !busy && onClose()}
  title={router ? `Edit auto router · ${router.modelName}` : "Create auto router"}
  description={router ? "Update config lewat PATCH /model/{id}/update. Hanya parameter router yang berubah yang dikirim." : "Auto router adalah deployment khusus dengan litellm_params.model berawalan auto_router/. Dibuat lewat POST /model/new."}
  width="max-w-3xl"
>
  <form onsubmit={submit}>
    <div class="space-y-4 p-4 sm:p-5">
      {#if !editing}
        <div>
          <p class="field-label flex items-center gap-1.5">
            Router type
            <InfoTooltip text="Tipe menentukan nilai litellm_params.model. Complexity cocok untuk tiering biaya; Semantic untuk klasifikasi berbasis embedding." />
          </p>
          <div class="mt-2 grid gap-2 sm:grid-cols-5">
            {#each AUTO_ROUTER_KINDS as item (item.id)}
              <button
                type="button"
                class={`rounded-lg border p-2.5 text-left transition-colors ${kind === item.id ? "border-violet-400/50 bg-violet-400/[.08]" : "border-white/[.07] bg-white/[.015] hover:border-white/[.14]"}`}
                onclick={() => selectKind(item.id)}
                aria-pressed={kind === item.id}
              >
                <span class={`block text-px10 font-medium ${kind === item.id ? "text-violet-200" : "text-zinc-300"}`}>{item.label}</span>
                <span class="mt-1 block text-px8 leading-snug text-zinc-600">{item.description}</span>
              </button>
            {/each}
          </div>
        </div>
      {:else}
        <div class="flex flex-wrap items-center gap-2 rounded-md border divider bg-white/[.015] px-3 py-2">
          <span class="badge text-violet-300">{kindInfo.label}</span>
          <span class="font-mono text-px9 text-zinc-500">{router?.upstream}</span>
          <span class="ml-auto font-mono text-px8 text-zinc-700">{router?.id}</span>
        </div>
      {/if}

      <label>
        <span class="field-label flex items-center gap-1.5">Router name (model_name)<InfoTooltip text="Nama yang dipanggil client, mis. smart-router. Tidak boleh sama dengan model group biasa." /></span>
        <input class="input text-px11" placeholder="e.g. smart-router" aria-label="Router name" bind:value={name} autocomplete="off" />
      </label>

      {#if kind === "complexity"}
        <div class="space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p class="text-px11 font-medium text-zinc-200">Tier models</p>
              <p class="muted mt-0.5 text-px9">Complexity router mengklasifikasikan request ke salah satu tier di bawah.</p>
            </div>
            <div class="flex items-center gap-2">
              <select class="select h-8 max-w-[220px] text-px10" bind:value={quickTierModel} aria-label="Quick fill model">
                <option value="">Quick fill semua tier…</option>
                {#each modelOptions as model (model)}<option value={model}>{model}</option>{/each}
              </select>
              <button type="button" class="btn btn-sm" onclick={fillAllTiers} disabled={!quickTierModel}>Apply</button>
            </div>
          </div>
          {#each TIERS as tier (tier)}
            <div class="rounded-lg border divider p-3">
              <div class="mb-2 flex items-start justify-between gap-2">
                <div>
                  <p class="font-mono text-px9 font-medium text-zinc-300">{tier}</p>
                  <p class="mt-0.5 text-px8 text-zinc-600">{TIER_HINTS[tier]}</p>
                </div>
                <span class="text-px8 text-zinc-600">{tiers[tier]?.length ?? 0} model</span>
              </div>
              <ModelMultiSelect value={tiers[tier] ?? []} options={modelOptions} onChange={(models) => addTierModel(tier, models)} addLabel={`Add ${tier} model`} />
            </div>
          {/each}
          {#if Object.keys(otherTiers).length}
            <p class="text-px8 text-zinc-600">Tier custom juga tersimpan: {Object.keys(otherTiers).join(", ")}. Edit lewat config tambahan jika perlu.</p>
          {/if}
          <label>
            <span class="field-label flex items-center gap-1.5">Default model (fallback)<InfoTooltip text="Dipakai jika classifier gagal atau tidak yakin. Ditulis ke litellm_params.complexity_router_default_model." /></span>
            <select class="select text-px11" aria-label="Default model" bind:value={defaultModel}>
              <option value="">Auto — model pertama dari tier</option>
              {#each unique([...defaultOptions, defaultModel].filter(Boolean)) as model (model)}<option value={model}>{model}</option>{/each}
            </select>
          </label>
        </div>
      {:else if kind === "semantic"}
        <div class="space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-px11 font-medium text-zinc-200">Semantic routes</p>
              <p class="muted mt-0.5 text-px9 leading-relaxed">Setiap route memakai nama model group sebagai tujuan. Utterances adalah contoh kalimat yang memicu route tersebut.</p>
            </div>
            <button type="button" class="btn btn-sm" onclick={addRoute}><Plus size={11} />Route</button>
          </div>
          {#each semanticRoutes as route, index (index)}
            <div class="space-y-2 rounded-lg border divider p-3">
              <div class="flex items-center gap-2">
                <select class="select flex-1 text-px10" bind:value={route.name} aria-label={`Route ${index + 1} target model`}>
                  <option value="">Pilih model tujuan…</option>
                  {#each unique([...modelOptions, route.name].filter(Boolean)) as model (model)}<option value={model}>{model}</option>{/each}
                </select>
                <button type="button" class="btn btn-icon btn-sm border-transparent bg-transparent text-zinc-600 hover:text-red-300" onclick={() => removeRoute(index)} aria-label={`Remove route ${index + 1}`}><Trash2 size={11} /></button>
              </div>
              <textarea class="input min-h-[64px] text-px10" placeholder="Satu contoh kalimat per baris" bind:value={route.utterances} aria-label={`Route ${index + 1} utterances`}></textarea>
              <input class="input text-px10" placeholder="Deskripsi route (opsional)" bind:value={route.description} aria-label={`Route ${index + 1} description`} />
            </div>
          {/each}
          <div class="grid gap-3 sm:grid-cols-2">
            <label>
              <span class="field-label flex items-center gap-1.5">Default model<InfoTooltip text="Fallback jika tidak ada route yang cocok. Ditulis ke litellm_params.auto_router_default_model." /></span>
              <select class="select text-px11" aria-label="Default model" bind:value={defaultModel}>
                <option value="">Pilih model…</option>
                {#each unique([...modelOptions, defaultModel].filter(Boolean)) as model (model)}<option value={model}>{model}</option>{/each}
              </select>
            </label>
            <label>
              <span class="field-label flex items-center gap-1.5">Embedding model<InfoTooltip text="Model embedding yang terdaftar di proxy. Ditulis ke litellm_params.auto_router_embedding_model." /></span>
              <input class="input font-mono text-px11" list="auto-router-embedding-options" placeholder="e.g. openai/text-embedding-3-small" aria-label="Embedding model" bind:value={embeddingModel} />
              <datalist id="auto-router-embedding-options">{#each modelOptions as model (model)}<option value={model}></option>{/each}</datalist>
            </label>
          </div>
        </div>
      {:else if kind === "adaptive" || kind === "quality"}
        <div class="space-y-3">
          <div>
            <p class="text-px11 font-medium text-zinc-200">Candidate models</p>
            <p class="muted mt-0.5 text-px9 leading-relaxed">
              {kind === "adaptive"
                ? "Router belajar memilih model dari daftar ini berdasarkan kualitas dan biaya. Setiap model sebaiknya punya model_info.adaptive_router_preferences."
                : "Router memilih model berdasarkan quality tier. Setiap model wajib punya model_info.litellm_routing_preferences.quality_tier."}
            </p>
          </div>
          <ModelMultiSelect value={availableModels} options={modelOptions} onChange={(models) => (availableModels = models)} addLabel="Add candidate model" />
          <label>
            <span class="field-label flex items-center gap-1.5">Default model (opsional)<InfoTooltip text="Fallback jika config tidak menghasilkan model. Ditulis ke parameter default router." /></span>
            <select class="select text-px11" aria-label="Default model" bind:value={defaultModel}>
              <option value="">Tidak ada fallback eksplisit</option>
              {#each unique([...availableModels, defaultModel].filter(Boolean)) as model (model)}<option value={model}>{model}</option>{/each}
            </select>
          </label>
        </div>
      {:else}
        <div class="space-y-3">
          <div>
            <p class="text-px11 font-medium text-zinc-200">Switchyard config</p>
            <p class="muted mt-0.5 text-px9 leading-relaxed">Objective JSON untuk <span class="font-mono">switchyard_router_config</span>. Minimal berisi <span class="font-mono">models.capable</span> dan <span class="font-mono">models.efficient</span> yang berbeda. Judge/classifier hanya jika dikonfigurasi lengkap.</p>
          </div>
          <textarea class="input min-h-[240px] font-mono text-px9 leading-relaxed" spellcheck="false" bind:value={extraConfig} aria-label="Switchyard config JSON"></textarea>
        </div>
      {/if}

      {#if kind !== "switchyard"}
        <details class="rounded-md border divider">
          <summary class="cursor-pointer px-3 py-2 text-px9 text-zinc-500">Config tambahan (JSON) — classifier, keyword, weights, dll.</summary>
          <div class="border-t divider p-2.5">
            <textarea class="input min-h-[120px] font-mono text-px9 leading-relaxed" spellcheck="false" bind:value={extraConfig} aria-label="Additional router config JSON"></textarea>
            <p class="mt-1.5 text-px8 leading-relaxed text-zinc-600">Field di sini digabung ke config router. Field yang dikelola form di atas akan ditimpa oleh nilai form.</p>
          </div>
        </details>
      {/if}

      <details class="rounded-md border divider">
        <summary class="cursor-pointer px-3 py-2 text-px9 text-zinc-500">Request preview</summary>
        <div class="border-t divider p-2.5">
          <div class="mb-2 flex justify-end">
            <button type="button" class="btn btn-sm" onclick={copyPreview}>{#if copied}<Check size={11} />Copied{:else}<Copy size={11} />Copy JSON{/if}</button>
          </div>
          <pre class="max-h-[38vh] overflow-auto rounded-md border divider bg-black/20 p-3 font-mono text-px8 leading-relaxed text-zinc-400">{preview}</pre>
        </div>
      </details>
    </div>

    <div class="border-t divider px-4 py-3 sm:px-5">
      {#if error}<p class="rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 text-red-300">{error}</p>{/if}
    </div>

    <footer class="flex flex-col-reverse gap-2 border-t divider px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
      <button type="button" class="btn" onclick={onClose} disabled={busy}>Cancel</button>
      <button class="btn btn-primary" type="submit" disabled={busy}>
        {#if busy}<span class="h-3 w-3 animate-spin rounded-full border border-black/30 border-t-black"></span>Saving…
        {:else if router}<Save size={12} />Save auto router
        {:else}<Plus size={12} />Create auto router{/if}
      </button>
    </footer>
  </form>
</Modal>

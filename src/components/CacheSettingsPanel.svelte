<script lang="ts">
  import { onMount } from "svelte";
  import { Database, RefreshCw, RotateCcw, Save, Trash2, Zap } from "@lucide/svelte";
  import type { ConnectionConfig } from "../types";
  import { flushCache, getCacheSettings, saveCacheSettings, testCacheConnection } from "../lib/litellm";
  import type { CacheSettingsField, CacheSettingsPayload, CacheTestResult } from "../lib/settingsTypes";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";
  import SettingsField from "./SettingsField.svelte";

  let {
    config,
    modelNames,
    onReload,
    onNotify,
  }: {
    config: ConnectionConfig;
    modelNames: string[];
    onReload: () => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  const REDACTED = "***REDACTED***";
  const SECRET_NAMES = new Set(["password", "sentinel_password", "url"]);
  const GROUPS = [
    {
      id: "connection",
      label: "Connection",
      names: ["redis_type", "url", "host", "port", "db", "username", "password", "ssl", "namespace", "ttl", "max_connections"],
    },
    {
      id: "cluster",
      label: "Cluster / Sentinel",
      names: ["redis_startup_nodes", "sentinel_nodes", "service_name", "sentinel_password"],
    },
    {
      id: "semantic",
      label: "Semantic cache",
      names: ["similarity_threshold", "redis_semantic_cache_embedding_model", "semantic_cache_scope"],
    },
  ];
  const ADVANCED_NAMES = [
    "gcp_service_account", "gcp_ssl_ca_certs", "ssl_cert_reqs", "ssl_check_hostname",
    "aws_iam_auth", "aws_iam_user_name", "aws_iam_cache_name", "aws_iam_region", "aws_iam_serverless",
  ];
  const GROUPED_NAMES = new Set([...GROUPS.flatMap((group) => group.names), ...ADVANCED_NAMES]);
  const URL_OVERRIDDEN = new Set(["host", "port", "db", "username", "password"]);

  type DraftValue = string | boolean;

  let fields = $state<CacheSettingsField[]>([]);
  let currentValues = $state<Record<string, unknown>>({});
  let storedSecrets = $state<Record<string, boolean>>({});
  let draft = $state<Record<string, DraftValue>>({});
  let original = $state<Record<string, DraftValue>>({});
  let loading = $state(false);
  let testing = $state(false);
  let saving = $state(false);
  let flushing = $state(false);
  let error = $state("");
  let testResult = $state<CacheTestResult | null>(null);
  let confirmSaveOpen = $state(false);
  let confirmFlushOpen = $state(false);
  let pendingPayload = $state<Record<string, unknown>>({});
  let pendingNames = $state<string[]>([]);
  let urlCleared = $state(false);

  const urlStored = $derived(Boolean(storedSecrets.url));
  const urlDraft = $derived(String(draft.url ?? "").trim());
  const urlMode = $derived((urlStored && !urlCleared) || urlDraft !== "");
  const fieldByName = $derived(new Map(fields.map((field) => [field.field_name, field])));
  const groupedFields = $derived(
    GROUPS.map((group) => ({
      ...group,
      items: group.names
        .map((name) => fieldByName.get(name))
        .filter((field): field is CacheSettingsField => Boolean(field)),
    })),
  );
  const advancedFields = $derived.by(() => {
    const ordered = ADVANCED_NAMES.map((name) => fieldByName.get(name)).filter((field): field is CacheSettingsField => Boolean(field));
    const extra = fields.filter((field) => !GROUPED_NAMES.has(field.field_name));
    return [...ordered, ...extra];
  });

  const isSecret = (name: string) => SECRET_NAMES.has(name) || Boolean(storedSecrets[name]);

  const isJsonType = (type: string) => {
    const kind = type.toLowerCase();
    return kind === "dictionary" || kind === "list";
  };

  const toDraft = (raw: unknown): DraftValue => {
    if (raw === null || raw === undefined) return "";
    if (typeof raw === "boolean") return raw;
    if (typeof raw === "object") {
      try { return JSON.stringify(raw, null, 2); } catch { return String(raw); }
    }
    return String(raw);
  };

  const resetFrom = (payload: CacheSettingsPayload) => {
    const nextFields = Array.isArray(payload.fields) ? payload.fields : [];
    const values = payload.current_values && typeof payload.current_values === "object" ? payload.current_values : {};
    const nextDraft: Record<string, DraftValue> = {};
    const nextOriginal: Record<string, DraftValue> = {};
    const nextSecrets: Record<string, boolean> = {};
    for (const field of nextFields) {
      const raw = values[field.field_name] ?? field.field_value ?? field.field_default ?? null;
      const secretField = SECRET_NAMES.has(field.field_name);
      if (secretField || raw === REDACTED) {
        nextSecrets[field.field_name] = raw !== null && raw !== undefined && raw !== "";
        nextDraft[field.field_name] = "";
        nextOriginal[field.field_name] = "";
        continue;
      }
      const value = toDraft(raw);
      nextDraft[field.field_name] = value;
      nextOriginal[field.field_name] = value;
    }
    fields = nextFields;
    currentValues = values;
    storedSecrets = nextSecrets;
    draft = nextDraft;
    original = nextOriginal;
    urlCleared = false;
    error = "";
    testResult = null;
  };

  const load = async (announce = false, afterSave = false) => {
    loading = true;
    error = "";
    try {
      const raw = await getCacheSettings(config);
      resetFrom((raw && typeof raw === "object" ? raw : {}) as CacheSettingsPayload);
      if (announce) onNotify("Cache settings refreshed", "success");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Failed to load cache settings";
      error = afterSave ? `Saved, but could not refresh cache settings: ${message}` : message;
      onNotify(error, "error");
    } finally {
      loading = false;
    }
  };

  onMount(() => { load(); });

  const normalizedJson = (text: string) => {
    if (!text.trim()) return "";
    try { return JSON.stringify(JSON.parse(text)); } catch { return null; }
  };

  const isDirty = (field: CacheSettingsField) => {
    const current = draft[field.field_name];
    const before = original[field.field_name];
    if (typeof current === "boolean" || typeof before === "boolean") return current !== before;
    if (isJsonType(field.field_type)) {
      const left = normalizedJson(String(current ?? ""));
      const right = normalizedJson(String(before ?? ""));
      if (left === null || right === null) return String(current ?? "") !== String(before ?? "");
      return left !== right;
    }
    return String(current ?? "") !== String(before ?? "");
  };

  const changedFields = $derived(fields.filter(isDirty));
  const changeCount = $derived(changedFields.length + (urlCleared && !changedFields.some((field) => field.field_name === "url") ? 1 : 0));

  const parseField = (field: CacheSettingsField, raw: DraftValue): unknown => {
    const kind = field.field_type.toLowerCase();
    const label = field.ui_field_name || field.field_name;
    if (kind === "boolean") return raw === true || raw === "true";
    if (kind === "integer" || kind === "float") {
      const text = String(raw).trim();
      if (!text) throw new Error(`${label} wajib berisi angka.`);
      const number = Number(text);
      if (!Number.isFinite(number)) throw new Error(`${label} harus berupa angka.`);
      if (kind === "integer" && !Number.isInteger(number)) throw new Error(`${label} harus berupa integer.`);
      return number;
    }
    if (kind === "dictionary" || kind === "list") {
      const text = String(raw).trim();
      if (!text) throw new Error(`${label} harus berisi JSON valid.`);
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { throw new Error(`${label} bukan JSON yang valid.`); }
      if (kind === "dictionary" && (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))) {
        throw new Error(`${label} harus berupa object JSON.`);
      }
      if (kind === "list" && !Array.isArray(parsed)) throw new Error(`${label} harus berupa array JSON.`);
      return parsed;
    }
    return String(raw);
  };

  const collectChanges = () => {
    const payload: Record<string, unknown> = { type: "redis" };
    const names: string[] = [];
    const urlModeActive = urlMode;
    for (const field of fields) {
      const name = field.field_name;
      if (name === "redis_type") continue;
      if (URL_OVERRIDDEN.has(name) && urlModeActive) continue;
      if (name === "url") {
        if (urlDraft !== "") {
          payload.url = urlDraft;
          names.push("url");
        } else if (urlCleared) {
          payload.url = "";
          names.push("url");
        }
        continue;
      }
      const dirty = isDirty(field);
      const raw = draft[name];
      if (isSecret(name)) {
        if (dirty && String(raw ?? "") !== "") {
          payload[name] = String(raw);
          names.push(name);
        }
        continue;
      }
      const stored = Object.prototype.hasOwnProperty.call(currentValues, name)
        && currentValues[name] !== null && currentValues[name] !== undefined && currentValues[name] !== "";
      if (!dirty && !stored) continue;
      payload[name] = parseField(field, raw);
      if (dirty) names.push(name);
    }
    const fieldNames = new Set(fields.map((field) => field.field_name));
    for (const [name, value] of Object.entries(currentValues)) {
      if (fieldNames.has(name) || name === "type" || name === "redis_type") continue;
      if (SECRET_NAMES.has(name) || value === REDACTED || value === null || value === undefined || value === "") continue;
      payload[name] = value;
    }
    return { payload, names };
  };

  const testConnection = async () => {
    if (testing) return;
    testing = true;
    error = "";
    testResult = null;
    try {
      const { payload } = collectChanges();
      const result = await testCacheConnection(config, payload);
      testResult = result;
      if (result.status === "success") onNotify("Cache connection OK", "success");
      else onNotify(result.message || result.error || "Cache connection failed", "error");
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Failed to test cache connection";
      onNotify(error, "error");
    } finally {
      testing = false;
    }
  };

  const prepareSave = () => {
    error = "";
    try {
      const { payload, names } = collectChanges();
      if (!names.length) return;
      pendingPayload = payload;
      pendingNames = names;
      confirmSaveOpen = true;
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Invalid cache setting";
      onNotify(error, "error");
    }
  };

  const closeSaveModal = () => {
    if (saving) return;
    confirmSaveOpen = false;
    pendingPayload = {};
    pendingNames = [];
  };

  const confirmSave = async () => {
    if (saving) return;
    saving = true;
    error = "";
    let saved = false;
    try {
      await saveCacheSettings(config, pendingPayload);
      saved = true;
      onNotify("Cache settings saved", "success");
      confirmSaveOpen = false;
      for (const name of pendingNames) original[name] = draft[name] ?? original[name];
      pendingPayload = {};
      pendingNames = [];
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Failed to save cache settings";
      onNotify(error, "error");
    } finally {
      saving = false;
    }
    if (!saved) return;
    await load(false, true);
    onReload().catch(() => undefined);
  };

  const confirmFlush = async () => {
    if (flushing) return;
    flushing = true;
    error = "";
    try {
      await flushCache(config);
      onNotify("Cache flushed", "success");
      confirmFlushOpen = false;
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Failed to flush cache";
      onNotify(error, "error");
    } finally {
      flushing = false;
    }
  };

  const resetChanges = () => {
    draft = { ...original };
    urlCleared = false;
    error = "";
    testResult = null;
  };
</script>

<section class="stagger-in panel overflow-hidden">
  <div class="flex flex-wrap items-center justify-between gap-2 border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
    <div class="flex items-center gap-1.5">
      <h3 class="text-px11 font-medium">Response cache</h3>
      <InfoTooltip text="GET/POST /cache/settings, POST /cache/settings/test, POST /cache/flushall." />
      {#if changeCount}<span class="badge border-amber-400/15 text-amber-300">{changeCount} berubah</span>{/if}
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button class="btn btn-sm" onclick={() => load(true)} disabled={loading || saving || testing}><RefreshCw size={11} class={loading ? "animate-spin" : ""} />Reload</button>
      <button class="btn btn-sm" onclick={resetChanges} disabled={!changeCount || saving}><RotateCcw size={11} />Reset</button>
      <button class="btn btn-sm" onclick={testConnection} disabled={loading || testing || saving}><Zap size={11} />{testing ? "Testing…" : "Test"}</button>
      <button class="btn btn-primary btn-sm" onclick={prepareSave} disabled={!changeCount || saving || testing}><Save size={11} />Save</button>
      <button class="btn btn-sm btn-danger" onclick={() => (confirmFlushOpen = true)} disabled={flushing || saving}><Trash2 size={11} />Flush</button>
    </div>
  </div>

  {#if error}<div class="border-b border-red-400/10 bg-red-400/[.04] px-3 py-2 text-px10 text-red-300 sm:px-4">{error}</div>{/if}
  {#if testResult}
    <div class={`border-b px-3 py-2 text-px10 sm:px-4 ${testResult.status === "success" ? "border-emerald-400/10 bg-emerald-400/[.04] text-emerald-300" : "border-red-400/10 bg-red-400/[.04] text-red-300"}`}>
      {testResult.message || testResult.error || (testResult.status === "success" ? "Cache connection OK" : "Cache connection failed")}
    </div>
  {/if}

  {#if loading && !fields.length}
    <div class="p-4 text-px10 text-zinc-500">Loading cache settings…</div>
  {:else if fields.length}
    <div class="space-y-4 p-3 sm:p-4">
      {#each groupedFields as group (group.id)}
        {#if group.items.length}
          <div>
            <p class="mb-2 text-px9 font-semibold uppercase tracking-wider text-zinc-500">{group.label}</p>
            {#if group.id === "connection" && urlStored && !urlCleared && !urlDraft}
              <div class="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-amber-400/10 bg-amber-400/[.025] px-3 py-2 text-px9 text-amber-200/80">
                <span>Stored Redis URL aktif; host/port/db/username/password diabaikan sampai URL dihapus.</span>
                <button type="button" class="btn btn-sm" onclick={() => { urlCleared = true; draft.url = ""; }}>Switch to host/port</button>
              </div>
            {/if}
            {#if group.id === "connection" && urlCleared}
              <div class="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-amber-400/10 bg-amber-400/[.025] px-3 py-2 text-px9 text-amber-200/80">
                <span>URL tersimpan akan dihapus saat disimpan.</span>
                <button type="button" class="btn btn-sm" onclick={() => (urlCleared = false)}>Cancel switch</button>
              </div>
            {/if}
            <div class="grid gap-3 sm:grid-cols-2">
              {#each group.items as field (field.field_name)}
                <SettingsField
                  label={field.ui_field_name || field.field_name}
                  fieldName={field.field_name}
                  type={field.field_type}
                  description={field.field_name === "redis_type" ? "Derived from connection mode (read-only)." : field.field_description || ""}
                  defaultValue={field.field_default}
                  options={field.options}
                  modelOptions={modelNames}
                  bind:value={draft[field.field_name]}
                  secret={isSecret(field.field_name)}
                  disabled={saving || field.field_name === "redis_type" || (urlMode && URL_OVERRIDDEN.has(field.field_name))}
                  idPrefix="cache"
                />
              {/each}
            </div>
          </div>
        {/if}
      {/each}

      {#if advancedFields.length}
        <details class="group border-t divider pt-3">
          <summary class="flex cursor-pointer list-none items-center gap-2 text-px10 font-medium text-zinc-300">
            Advanced settings
            <span class="text-px9 text-zinc-600">({advancedFields.length})</span>
          </summary>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            {#each advancedFields as field (field.field_name)}
              <SettingsField
                label={field.ui_field_name || field.field_name}
                fieldName={field.field_name}
                type={field.field_type}
                description={field.field_description || ""}
                defaultValue={field.field_default}
                options={field.options}
                modelOptions={modelNames}
                bind:value={draft[field.field_name]}
                secret={isSecret(field.field_name)}
                disabled={saving}
                idPrefix="cache"
              />
            {/each}
          </div>
        </details>
      {/if}
    </div>
  {:else}
    <EmptyState icon={Database} title="No cache settings" description="Endpoint /cache/settings tidak mengembalikan field atau belum tersedia untuk role ini.">
      <button class="btn btn-sm" onclick={() => load(true)} disabled={loading}><RefreshCw size={11} />Load cache settings</button>
    </EmptyState>
  {/if}

  <Modal open={confirmSaveOpen} onClose={closeSaveModal} title="Save cache settings?" description="POST /cache/settings; cache di-reinitialize live." width="max-w-md">
    <div class="space-y-3 p-4 sm:p-5">
      <p class="text-px10 leading-relaxed text-zinc-400">Cache akan di-reinitialize dengan konfigurasi baru. Field yang berubah:</p>
      <div class="inset-panel flex flex-wrap gap-1.5 p-3">
        {#each pendingNames as name (name)}<code class="rounded bg-white/[.04] px-1.5 py-0.5 font-mono text-px9 text-zinc-300">{name}</code>{/each}
      </div>
      <div class="flex justify-end gap-2">
        <button class="btn btn-sm" onclick={closeSaveModal} disabled={saving}>Cancel</button>
        <button class="btn btn-primary btn-sm" onclick={confirmSave} disabled={saving}>{saving ? "Saving…" : "Save cache settings"}</button>
      </div>
    </div>
  </Modal>

  <Modal open={confirmFlushOpen} onClose={() => !flushing && (confirmFlushOpen = false)} title="Flush response cache?" description="POST /cache/flushall menghapus semua entry cache." width="max-w-md">
    <div class="space-y-3 p-4 sm:p-5">
      <p class="text-px10 leading-relaxed text-zinc-400">Semua entry response cache di Redis akan dihapus. Tindakan ini tidak bisa dibatalkan.</p>
      <div class="flex justify-end gap-2">
        <button class="btn btn-sm" onclick={() => (confirmFlushOpen = false)} disabled={flushing}>Cancel</button>
        <button class="btn btn-danger btn-sm" onclick={confirmFlush} disabled={flushing}>{flushing ? "Flushing…" : "Flush cache"}</button>
      </div>
    </div>
  </Modal>
</section>

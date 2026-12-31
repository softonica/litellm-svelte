<script lang="ts">
  import { onMount } from "svelte";
  import { RefreshCw, RotateCcw, Save } from "@lucide/svelte";
  import type { ConnectionConfig, RouterField } from "../types";
  import { getRouterSettings, updateRouterSettings } from "../lib/litellm";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";
  import SettingsField from "./SettingsField.svelte";

  let {
    fields,
    config,
    onReload,
    onNotify,
  }: {
    fields: RouterField[];
    config: ConnectionConfig;
    onReload: () => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  type DraftValue = string | boolean;

  let routerFields = $state<RouterField[]>([]);
  let draft = $state<Record<string, DraftValue>>({});
  let original = $state<Record<string, DraftValue>>({});
  let loading = $state(false);
  let saving = $state(false);
  let error = $state("");
  let confirmOpen = $state(false);
  let pendingPayload = $state<Record<string, unknown>>({});
  let pendingNames = $state<string[]>([]);

  const isJsonType = (type: string) => {
    const kind = type.toLowerCase();
    return kind === "dictionary" || kind === "list";
  };

  const toDraft = (field: RouterField): DraftValue => {
    const raw = field.fieldValue ?? field.fieldDefault;
    if (raw === null || raw === undefined) return "";
    if (typeof raw === "boolean") return raw;
    if (typeof raw === "object") {
      try { return JSON.stringify(raw, null, 2); } catch { return String(raw); }
    }
    return String(raw);
  };

  const resetFrom = (list: RouterField[]) => {
    routerFields = list;
    const next: Record<string, DraftValue> = {};
    for (const field of list) next[field.fieldName] = toDraft(field);
    original = { ...next };
    draft = { ...next };
    error = "";
  };

  const normalizedJson = (text: string) => {
    if (!text.trim()) return "";
    try { return JSON.stringify(JSON.parse(text)); } catch { return null; }
  };

  const isDirty = (field: RouterField) => {
    const current = draft[field.fieldName];
    const before = original[field.fieldName];
    if (typeof current === "boolean" || typeof before === "boolean") return current !== before;
    if (isJsonType(field.fieldType)) {
      const left = normalizedJson(String(current ?? ""));
      const right = normalizedJson(String(before ?? ""));
      if (left === null || right === null) return String(current ?? "") !== String(before ?? "");
      return left !== right;
    }
    return String(current ?? "") !== String(before ?? "");
  };

  const changedFields = $derived(routerFields.filter(isDirty));

  const load = async (announce = false) => {
    loading = true;
    error = "";
    try {
      const list = await getRouterSettings(config);
      resetFrom(list);
      if (announce) onNotify("Router settings refreshed", "success");
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Failed to load router settings";
      onNotify(error, "error");
    } finally {
      loading = false;
    }
  };

  onMount(() => {
    if (fields.length) resetFrom(fields);
    else load();
  });

  const parseField = (field: RouterField, raw: DraftValue): unknown => {
    const kind = field.fieldType.toLowerCase();
    if (kind === "boolean") return raw === true || raw === "true";
    if (kind === "integer" || kind === "float") {
      const text = String(raw).trim();
      if (!text) throw new Error(`${field.uiFieldName} wajib berisi angka.`);
      const number = Number(text);
      if (!Number.isFinite(number)) throw new Error(`${field.uiFieldName} harus berupa angka.`);
      if (kind === "integer" && !Number.isInteger(number)) throw new Error(`${field.uiFieldName} harus berupa integer.`);
      return number;
    }
    if (kind === "dictionary" || kind === "list") {
      const text = String(raw).trim();
      if (!text) throw new Error(`${field.uiFieldName} harus berisi JSON valid.`);
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { throw new Error(`${field.uiFieldName} bukan JSON yang valid.`); }
      if (kind === "dictionary" && (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))) {
        throw new Error(`${field.uiFieldName} harus berupa object JSON.`);
      }
      if (kind === "list" && !Array.isArray(parsed)) throw new Error(`${field.uiFieldName} harus berupa array JSON.`);
      return parsed;
    }
    return String(raw);
  };

  const prepareSave = () => {
    error = "";
    try {
      const payload: Record<string, unknown> = {};
      const names: string[] = [];
      for (const field of changedFields) {
        payload[field.fieldName] = parseField(field, draft[field.fieldName]);
        names.push(field.fieldName);
      }
      if (!names.length) return;
      pendingPayload = payload;
      pendingNames = names;
      confirmOpen = true;
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Invalid router setting";
      onNotify(error, "error");
    }
  };

  const closeConfirm = () => {
    if (saving) return;
    confirmOpen = false;
    pendingPayload = {};
    pendingNames = [];
  };

  const confirmSave = async () => {
    if (saving) return;
    saving = true;
    error = "";
    let saved = false;
    try {
      await updateRouterSettings(config, pendingPayload);
      saved = true;
      onNotify("Router settings saved", "success");
      confirmOpen = false;
      for (const name of pendingNames) original[name] = draft[name] ?? original[name];
      pendingPayload = {};
      pendingNames = [];
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Failed to save router settings";
      onNotify(error, "error");
    } finally {
      saving = false;
    }
    if (!saved) return;
    try {
      const list = await getRouterSettings(config);
      resetFrom(list);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Failed to refresh router settings";
      error = `Saved, but could not refresh router settings: ${message}`;
      onNotify(error, "error");
    }
    onReload().catch(() => undefined);
  };

  const resetChanges = () => {
    draft = { ...original };
    error = "";
  };
</script>

<section class="stagger-in panel overflow-hidden">
  <div class="flex flex-wrap items-center justify-between gap-2 border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
    <div class="flex items-center gap-1.5">
      <h3 class="text-px11 font-medium">Router settings</h3>
      <InfoTooltip text="Read-only metadata dari GET /router/settings; simpan perubahan via POST /config/update." />
      {#if changedFields.length}<span class="badge border-amber-400/15 text-amber-300">{changedFields.length} berubah</span>{/if}
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button class="btn btn-sm" onclick={() => load(true)} disabled={loading || saving}><RefreshCw size={11} class={loading ? "animate-spin" : ""} />Refresh</button>
      <button class="btn btn-sm" onclick={resetChanges} disabled={!changedFields.length || saving}><RotateCcw size={11} />Reset</button>
      <button class="btn btn-primary btn-sm" onclick={prepareSave} disabled={!changedFields.length || saving}><Save size={11} />Save</button>
    </div>
  </div>

  {#if error}<div class="border-b border-red-400/10 bg-red-400/[.04] px-3 py-2 text-px10 text-red-300 sm:px-4">{error}</div>{/if}

  {#if routerFields.length}
    <div class="grid gap-3 p-3 sm:grid-cols-2 sm:p-4">
      {#each routerFields as field (field.fieldName)}
        <SettingsField
          label={field.uiFieldName}
          fieldName={field.fieldName}
          type={field.fieldType}
          description={field.fieldDescription}
          defaultValue={field.fieldDefault}
          options={field.options}
          bind:value={draft[field.fieldName]}
          disabled={saving}
          idPrefix="router"
        />
      {/each}
    </div>
  {:else}
    <EmptyState icon={RefreshCw} title="No router settings" description="Endpoint /router/settings tidak mengembalikan field atau belum tersedia untuk role ini.">
      <button class="btn btn-sm" onclick={() => load(true)} disabled={loading}><RefreshCw size={11} />Load settings</button>
    </EmptyState>
  {/if}

  <Modal open={confirmOpen} onClose={closeConfirm} title="Save router settings?" description="POST /config/update dengan hanya field yang berubah." width="max-w-md">
    <div class="space-y-3 p-4 sm:p-5">
      <p class="text-px10 leading-relaxed text-zinc-400">Perubahan berlaku global ke router LiteLLM. Field yang akan dikirim:</p>
      <div class="inset-panel flex flex-wrap gap-1.5 p-3">
        {#each pendingNames as name (name)}<code class="rounded bg-white/[.04] px-1.5 py-0.5 font-mono text-px9 text-zinc-300">{name}</code>{/each}
      </div>
      <div class="flex justify-end gap-2">
        <button class="btn btn-sm" onclick={closeConfirm} disabled={saving}>Cancel</button>
        <button class="btn btn-primary btn-sm" onclick={confirmSave} disabled={saving}>{saving ? "Saving…" : "Save router settings"}</button>
      </div>
    </div>
  </Modal>
</section>

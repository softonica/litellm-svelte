<script lang="ts">
  import { Plus, Trash2 } from "@lucide/svelte";
  import type { ParamDefinition, ParamGroup } from "../lib/modelParams";
  import InfoTooltip from "./InfoTooltip.svelte";
  import ParamValueInput from "./ParamValueInput.svelte";

  let {
    entries,
    onChange,
    definitions,
    groups,
    exclude = [],
    allowRemove = true,
    onInvalidChange,
    addLabel = "Add parameter",
  }: {
    entries: Record<string, unknown>;
    onChange: (entries: Record<string, unknown>) => void;
    definitions: ParamDefinition[];
    groups: ParamGroup[];
    exclude?: string[];
    allowRemove?: boolean;
    onInvalidChange?: (invalid: boolean) => void;
    addLabel?: string;
  } = $props();

  let pickKey = $state("");
  let customKey = $state("");
  let customError = $state("");
  let invalidKeys = $state<string[]>([]);

  const excluded = $derived(new Set(exclude));
  const defsByKey = $derived(new Map(definitions.map((definition) => [definition.key, definition])));
  const presentKeys = $derived(Object.keys(entries).filter((key) => !excluded.has(key)));
  const customKeys = $derived(
    presentKeys.filter((key) => !defsByKey.has(key)).sort((a, b) => a.localeCompare(b)),
  );
  const availableDefinitions = $derived(
    definitions.filter((definition) => !excluded.has(definition.key) && !(definition.key in entries)),
  );

  function definitionsFor(groupId: string): ParamDefinition[] {
    return definitions.filter(
      (definition) => definition.group === groupId && !excluded.has(definition.key) && definition.key in entries,
    );
  }

  function groupHasRows(groupId: string): boolean {
    if (groupId === "custom") return customKeys.length > 0;
    return definitionsFor(groupId).length > 0;
  }

  function customKeysFor(groupId: string): string[] {
    return groupId === "custom" ? customKeys : [];
  }

  function availableFor(groupId: string): ParamDefinition[] {
    return availableDefinitions.filter((definition) => definition.group === groupId);
  }

  function setValue(key: string, value: unknown) {
    const next: Record<string, unknown> = { ...entries };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onChange(next);
  }

  function addPicked() {
    if (!pickKey || pickKey in entries) return;
    onChange({ ...entries, [pickKey]: undefined });
    pickKey = "";
  }

  function addCustom() {
    const key = customKey.trim();
    customError = "";
    if (!key) return;
    if (!/^[A-Za-z0-9_.-]+$/.test(key)) {
      customError = "Gunakan huruf, angka, titik, garis bawah, atau strip.";
      return;
    }
    if (excluded.has(key)) {
      customError = "Parameter ini sudah punya field khusus di atas.";
      return;
    }
    if (key in entries) {
      customError = "Parameter sudah ada di daftar.";
      return;
    }
    onChange({ ...entries, [key]: undefined });
    customKey = "";
  }

  function reportValidity(key: string, valid: boolean) {
    const known = invalidKeys.includes(key);
    if (valid && known) {
      invalidKeys = invalidKeys.filter((item) => item !== key);
      onInvalidChange?.(invalidKeys.length > 0);
    } else if (!valid && !known) {
      invalidKeys = [...invalidKeys, key];
      onInvalidChange?.(true);
    }
  }

  function removeKey(key: string) {
    const next: Record<string, unknown> = { ...entries };
    delete next[key];
    onChange(next);
    if (invalidKeys.includes(key)) {
      invalidKeys = invalidKeys.filter((item) => item !== key);
      onInvalidChange?.(invalidKeys.length > 0);
    }
  }
</script>

<div class="space-y-3">
  <div class="flex flex-col gap-2 sm:flex-row">
    <select class="select h-8 flex-1 text-px10" bind:value={pickKey} aria-label={addLabel}>
      <option value="">{addLabel}…</option>
      {#each groups as group (group.id)}
        {#if availableFor(group.id).length}
          <optgroup label={group.label}>
            {#each availableFor(group.id) as definition (definition.key)}
              <option value={definition.key}>{definition.label} · {definition.key}</option>
            {/each}
          </optgroup>
        {/if}
      {/each}
    </select>
    <button type="button" class="btn btn-sm" onclick={addPicked} disabled={!pickKey}><Plus size={11} />Add</button>
  </div>

  <details class="rounded-md border divider">
    <summary class="cursor-pointer px-3 py-2 text-px9 text-zinc-500">Tambah key custom / provider-specific…</summary>
    <div class="border-t divider p-2.5">
      <div class="flex flex-col gap-2 sm:flex-row">
        <input class="input h-8 flex-1 font-mono text-px10" placeholder="mis. my_provider_param" aria-label="Custom parameter key" bind:value={customKey} />
        <button type="button" class="btn btn-sm" onclick={addCustom} disabled={!customKey.trim()}><Plus size={11} />Add custom</button>
      </div>
      {#if customError}<p class="mt-2 text-px8 text-red-300">{customError}</p>{/if}
    </div>
  </details>

  {#each groups as group (group.id)}
    {#if groupHasRows(group.id)}
      <section class="overflow-hidden rounded-lg border divider">
        <header class="border-b divider bg-white/[.015] px-3 py-2">
          <p class="text-px9 font-medium text-zinc-400">{group.label}</p>
        </header>
        <div class="divide-y divide-white/[.045]">
          {#each customKeysFor(group.id) as key (key)}
            <div class="grid gap-2 px-3 py-2.5 sm:grid-cols-12 sm:items-start">
              <div class="min-w-0 sm:col-span-5">
                <p class="flex items-center gap-1 font-mono text-px9 text-zinc-300">
                  <span class="truncate">{key}</span>
                  <InfoTooltip text="Parameter custom. Nilai mendukung teks, angka, boolean, array, atau object JSON." label={`About ${key}`} />
                </p>
                <p class="mt-0.5 text-px8 text-zinc-600">Custom parameter</p>
              </div>
              <div class="min-w-0 sm:col-span-6">
                <ParamValueInput kind="auto" value={entries[key]} onChange={(value) => setValue(key, value)} onValidity={(valid) => reportValidity(key, valid)} />
              </div>
              <div class="sm:col-span-1 sm:text-right">
                {#if allowRemove}
                  <button type="button" class="btn btn-icon btn-sm border-transparent bg-transparent text-zinc-600 hover:text-red-300" onclick={() => removeKey(key)} aria-label={`Remove ${key}`}><Trash2 size={11} /></button>
                {/if}
              </div>
            </div>
          {/each}
          {#each definitionsFor(group.id) as definition (definition.key)}
            <div class="grid gap-2 px-3 py-2.5 sm:grid-cols-12 sm:items-start">
              <div class="min-w-0 sm:col-span-5">
                <p class="flex items-center gap-1 font-mono text-px9 text-zinc-300">
                  <span class="truncate">{definition.key}</span>
                  <InfoTooltip text={definition.hint} label={`About ${definition.key}`} />
                </p>
                <p class="mt-0.5 text-px8 text-zinc-600">{definition.label}</p>
              </div>
              <div class="min-w-0 sm:col-span-6">
                <ParamValueInput
                  kind={definition.kind}
                  value={entries[definition.key]}
                  onChange={(value) => setValue(definition.key, value)}
                  onValidity={(valid) => reportValidity(definition.key, valid)}
                  placeholder={definition.placeholder}
                  options={definition.options}
                />
              </div>
              <div class="sm:col-span-1 sm:text-right">
                {#if allowRemove}
                  <button type="button" class="btn btn-icon btn-sm border-transparent bg-transparent text-zinc-600 hover:text-red-300" onclick={() => removeKey(definition.key)} aria-label={`Remove ${definition.key}`}><Trash2 size={11} /></button>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </section>
    {/if}
  {/each}

  {#if !presentKeys.length}
    <p class="rounded-md border border-dashed divider px-3 py-4 text-center text-px9 text-zinc-600">Belum ada parameter tambahan. Pilih dari daftar di atas atau tambahkan key custom.</p>
  {/if}
</div>

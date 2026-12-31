<script lang="ts">
  import InfoTooltip from "./InfoTooltip.svelte";

  let {
    label,
    fieldName,
    type,
    description = "",
    defaultValue = null,
    options = null,
    modelOptions = [],
    value = $bindable(""),
    secret = false,
    disabled = false,
    placeholder = "",
    idPrefix = "setting",
  }: {
    label: string;
    fieldName: string;
    type: string;
    description?: string;
    defaultValue?: unknown;
    options?: string[] | null;
    modelOptions?: string[];
    value?: string | boolean;
    secret?: boolean;
    disabled?: boolean;
    placeholder?: string;
    idPrefix?: string;
  } = $props();

  const id = $derived(`${idPrefix}-${fieldName}`);
  const kind = $derived(type.toLowerCase());
  const isBoolean = $derived(kind === "boolean");
  const isJson = $derived(kind === "dictionary" || kind === "list");
  const isNumber = $derived(kind === "integer" || kind === "float");
  const isModelSelect = $derived(type === "Models_Select");
  const hasOptions = $derived(Array.isArray(options) && options.length > 0);
  const selectOptions = $derived.by(() => {
    const list = hasOptions ? [...(options || [])] : [];
    const current = typeof value === "string" ? value : "";
    if (current && !list.includes(current)) list.unshift(current);
    return list;
  });
  const defaultLabel = $derived.by(() => {
    if (defaultValue === null || defaultValue === undefined) return "unset";
    if (typeof defaultValue === "object") {
      try { return JSON.stringify(defaultValue); } catch { return String(defaultValue); }
    }
    return String(defaultValue);
  });
  const inputPlaceholder = $derived(secret ? placeholder || "Stored secret — leave blank to keep" : placeholder);
</script>

<div class="min-w-0">
  <div class="mb-1 flex min-w-0 items-center justify-between gap-2">
    <label for={id} class="flex min-w-0 items-center gap-1.5 text-px10 font-medium text-zinc-200">
      <span class="truncate">{label}</span>
      {#if description}<InfoTooltip text={description} />{/if}
    </label>
    <code class="hidden truncate font-mono text-px8 text-zinc-600 sm:block">{fieldName}</code>
  </div>

  {#if isBoolean}
    <select
      {id}
      class="select h-8 text-px10"
      value={String(value === true)}
      onchange={(event) => (value = event.currentTarget.value === "true")}
      {disabled}
    >
      <option value="true">true</option>
      <option value="false">false</option>
    </select>
  {:else if isModelSelect}
    <select
      {id}
      class="select h-8 text-px10"
      value={typeof value === "string" ? value : ""}
      onchange={(event) => (value = event.currentTarget.value)}
      {disabled}
    >
      <option value="">Default</option>
      {#each modelOptions as model (model)}<option value={model}>{model}</option>{/each}
      {#if typeof value === "string" && value && !modelOptions.includes(value)}<option value={value}>{value}</option>{/if}
    </select>
  {:else if hasOptions}
    <select
      {id}
      class="select h-8 text-px10"
      value={typeof value === "string" ? value : ""}
      onchange={(event) => (value = event.currentTarget.value)}
      {disabled}
    >
      {#if !selectOptions.length}<option value="">Default</option>{/if}
      {#each selectOptions as option (option)}<option value={option}>{option}</option>{/each}
    </select>
  {:else if isJson}
    <textarea
      {id}
      class="textarea min-h-[76px] font-mono text-px9 leading-relaxed"
      spellcheck="false"
      value={typeof value === "string" ? value : ""}
      placeholder={kind === "list" ? "[]" : "{}"}
      oninput={(event) => (value = event.currentTarget.value)}
      {disabled}
    ></textarea>
  {:else if isNumber}
    <input
      {id}
      class="input h-8 font-mono text-px10"
      type="number"
      step={kind === "integer" ? "1" : "any"}
      value={typeof value === "string" ? value : ""}
      {placeholder}
      oninput={(event) => (value = event.currentTarget.value)}
      {disabled}
    />
  {:else}
    <input
      {id}
      class="input h-8 font-mono text-px10"
      type={secret ? "password" : "text"}
      autocomplete="off"
      value={typeof value === "string" ? value : ""}
      placeholder={inputPlaceholder}
      oninput={(event) => (value = event.currentTarget.value)}
      {disabled}
    />
  {/if}

  <p class="mt-1 truncate text-px8 text-zinc-600" title={defaultLabel}>default: {defaultLabel}</p>
</div>

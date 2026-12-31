<script lang="ts">
  import type { ParamKind } from "../lib/modelParams";
  import JsonValueInput from "./JsonValueInput.svelte";

  let {
    kind = "text",
    value,
    onChange,
    onValidity,
    placeholder = "",
    options = [],
  }: {
    kind?: ParamKind | "auto";
    value: unknown;
    onChange: (value: unknown) => void;
    onValidity?: (valid: boolean) => void;
    placeholder?: string;
    options?: string[];
  } = $props();

  function formatScalar(raw: unknown): string {
    if (raw === undefined || raw === null) return "";
    if (kind === "stringList") return Array.isArray(raw) ? raw.map(String).join("\n") : String(raw);
    if (kind === "pricePerMillion") {
      const number = Number(raw);
      if (!Number.isFinite(number)) return "";
      const perMillion = Number((number * 1_000_000).toFixed(6));
      return String(perMillion);
    }
    if (kind === "auto") {
      if (typeof raw === "string") return raw;
      try { return JSON.stringify(raw); } catch { return String(raw); }
    }
    return String(raw);
  }

  let focused = $state(false);
  // svelte-ignore state_referenced_locally
  let text = $state(formatScalar(value));
  let error = $state("");
  // svelte-ignore state_referenced_locally
  let lastExternal = $state(formatScalar(value));

  $effect(() => {
    const external = formatScalar(value);
    if (!focused && external !== lastExternal) {
      lastExternal = external;
      text = external;
      error = "";
      onValidity?.(true);
    }
  });

  type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

  function parse(raw: string): Parsed {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: undefined };

    if (kind === "stringList") {
      const items = raw.split("\n").map((item) => item.trim()).filter(Boolean);
      return { ok: true, value: items.length ? items : undefined };
    }
    if (kind === "pricePerMillion") {
      const number = Number(trimmed);
      return Number.isFinite(number) && number >= 0
        ? { ok: true, value: number / 1_000_000 }
        : { ok: false, error: "Harga harus angka ≥ 0." };
    }
    if (kind === "number" || kind === "integer") {
      const number = Number(trimmed);
      if (!Number.isFinite(number)) return { ok: false, error: "Nilai harus angka." };
      if (kind === "integer" && !Number.isInteger(number)) return { ok: false, error: "Nilai harus bilangan bulat." };
      return { ok: true, value: number };
    }
    if (kind === "numberOrEnv") {
      if (trimmed.startsWith("os.environ/")) return { ok: true, value: trimmed };
      const number = Number(trimmed);
      return Number.isFinite(number) && number >= 0
        ? { ok: true, value: number }
        : { ok: false, error: "Gunakan detik (angka) atau os.environ/NAMA." };
    }
    if (kind === "auto") {
      const numeric = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed);
      const structured = /^[\[{"]/.test(trimmed) || /^(true|false|null)$/i.test(trimmed) || numeric;
      if (!structured) return { ok: true, value: raw };
      try {
        return { ok: true, value: JSON.parse(trimmed) };
      } catch {
        return { ok: false, error: "JSON tidak valid. Bungkus teks dengan tanda kutip." };
      }
    }
    return { ok: true, value: raw };
  }

  function handleInput() {
    const result = parse(text);
    if (result.ok) {
      error = "";
      onValidity?.(true);
      onChange(result.value);
    } else {
      error = result.error;
      onValidity?.(false);
    }
  }

  function handleBlur() {
    focused = false;
    const result = parse(text);
    if (result.ok) {
      text = formatScalar(result.value);
      lastExternal = text;
      error = "";
      onValidity?.(true);
    }
  }

  function scalarType(): string {
    return kind === "password" ? "password" : "text";
  }

  function scalarInputMode(): "numeric" | "decimal" | "text" {
    if (kind === "integer") return "numeric";
    if (kind === "number" || kind === "pricePerMillion") return "decimal";
    return "text";
  }
</script>

{#if kind === "boolean"}
  <select
    class="select text-px10"
    value={value === true ? "true" : value === false ? "false" : ""}
    onchange={(event) => onChange((event.currentTarget as HTMLSelectElement).value === "true" ? true : (event.currentTarget as HTMLSelectElement).value === "false" ? false : undefined)}
  >
    <option value="">Not set</option>
    <option value="true">true</option>
    <option value="false">false</option>
  </select>
{:else if kind === "select"}
  <select
    class="select text-px10"
    value={typeof value === "string" ? value : ""}
    onchange={(event) => onChange((event.currentTarget as HTMLSelectElement).value || undefined)}
  >
    <option value="">Not set</option>
    {#each options as option (option)}<option value={option}>{option}</option>{/each}
    {#if typeof value === "string" && value && !options.includes(value)}<option value={value}>{value}</option>{/if}
  </select>
{:else if kind === "json" || (kind === "auto" && value !== null && typeof value === "object")}
  <JsonValueInput value={value} onChange={onChange} onValidity={onValidity} rows={3} placeholder={placeholder || "{}"} />
{:else if kind === "stringList"}
  <div>
    <textarea
      class={`textarea font-mono text-px10 ${error ? "border-red-400/40" : ""}`}
      rows={3}
      value={text}
      oninput={(event) => { text = (event.currentTarget as HTMLTextAreaElement).value; handleInput(); }}
      onfocus={() => (focused = true)}
      onblur={handleBlur}
      spellcheck="false"
      placeholder={placeholder || "Satu nilai per baris"}
    ></textarea>
    {#if error}<p class="mt-1 text-px8 text-red-300">{error}</p>{/if}
  </div>
{:else}
  <div>
    <input
      class={`input font-mono text-px10 ${error ? "border-red-400/40" : ""}`}
      type={scalarType()}
      inputmode={scalarInputMode()}
      value={text}
      oninput={(event) => { text = (event.currentTarget as HTMLInputElement).value; handleInput(); }}
      onfocus={() => (focused = true)}
      onblur={handleBlur}
      spellcheck="false"
      autocomplete={kind === "password" ? "new-password" : "off"}
      placeholder={placeholder}
    />
    {#if error}<p class="mt-1 text-px8 text-red-300">{error}</p>{/if}
  </div>
{/if}

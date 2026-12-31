<script lang="ts">
  let {
    value,
    onChange,
    onValidity,
    rows = 3,
    placeholder = "{}",
  }: {
    value: unknown;
    onChange: (value: unknown) => void;
    onValidity?: (valid: boolean) => void;
    rows?: number;
    placeholder?: string;
  } = $props();

  function format(raw: unknown): string {
    if (raw === undefined) return "";
    try {
      return JSON.stringify(raw, null, 2);
    } catch {
      return String(raw);
    }
  }

  let focused = $state(false);
  // svelte-ignore state_referenced_locally
  let text = $state(format(value));
  let error = $state("");
  // svelte-ignore state_referenced_locally
  let lastExternal = $state(format(value));

  $effect(() => {
    const external = format(value);
    if (!focused && external !== lastExternal) {
      lastExternal = external;
      text = external;
      error = "";
      onValidity?.(true);
    }
  });

  function handleInput() {
    if (!text.trim()) {
      error = "";
      onValidity?.(true);
      onChange(undefined);
      return;
    }
    try {
      const parsed = JSON.parse(text);
      error = "";
      onValidity?.(true);
      onChange(parsed);
    } catch {
      error = "JSON tidak valid";
      onValidity?.(false);
    }
  }
</script>

<div>
  <textarea
    class={`textarea font-mono text-px10 ${error ? "border-red-400/40" : ""}`}
    {rows}
    bind:value={text}
    oninput={handleInput}
    onfocus={() => (focused = true)}
    onblur={() => (focused = false)}
    spellcheck="false"
    {placeholder}
  ></textarea>
  {#if error}<p class="mt-1 text-px8 text-red-300">{error}</p>{/if}
</div>

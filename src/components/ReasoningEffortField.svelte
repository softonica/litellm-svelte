<script lang="ts">
  import { Brain } from "@lucide/svelte";
  import InfoTooltip from "./InfoTooltip.svelte";

  type Level = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

  const LEVELS: { value: Level; label: string; hint: string }[] = [
    { value: "none", label: "none", hint: "Matikan reasoning — model menjawab tanpa thinking budget." },
    { value: "minimal", label: "minimal", hint: "Reasoning minimal, latensi hampir instan." },
    { value: "low", label: "low", hint: "Reasoning singkat — cocok untuk chat cepat." },
    { value: "medium", label: "medium", hint: "Keseimbangan kedalaman dan kecepatan." },
    { value: "high", label: "high", hint: "Reasoning mendalam — default kebanyakan model." },
    { value: "xhigh", label: "xhigh", hint: "Di atas high — keluarga Qwen/GLM terbaru." },
    { value: "max", label: "max", hint: "Batas maksimum yang diterima provider." },
  ];

  let {
    info,
    onPatch,
    disabled = false,
  }: {
    info: Record<string, unknown>;
    onPatch: (patch: Record<string, unknown>) => void;
    disabled?: boolean;
  } = $props();

  const LEVEL_ORDER = LEVELS.map((level) => level.value);

  const enabled = $derived(
    info.supports_reasoning === true ||
      (Array.isArray(info.reasoning_effort_levels) && info.supports_reasoning !== false),
  );

  const levels = $derived.by(() => {
    const raw = info.reasoning_effort_levels;
    if (!Array.isArray(raw)) return [] as Level[];
    const declared = raw.filter((value): value is Level => typeof value === "string" && LEVEL_ORDER.includes(value as Level));
    return LEVEL_ORDER.filter((value) => declared.includes(value));
  });

  const defaultLevel = $derived(typeof info.default_reasoning_effort === "string" ? info.default_reasoning_effort : "");
  const rounding = $derived(typeof info.reasoning_effort_rounding === "string" ? info.reasoning_effort_rounding : "");
  /** LiteLLM only types default_reasoning_effort up to xhigh — max stays a request-only level. */
  const defaultOptions = $derived(levels.filter((level) => level !== "max"));

  function fallbackDefault(next: Level[]): string | undefined {
    const selectable = next.filter((level) => level !== "max");
    if (selectable.includes("high")) return "high";
    return selectable.length ? selectable[selectable.length - 1] : undefined;
  }

  function setEnabled(next: boolean) {
    if (!next) {
      onPatch({
        supports_reasoning: false,
        reasoning_effort_levels: [],
        default_reasoning_effort: null,
        reasoning_effort_rounding: null,
      });
      return;
    }
    const seed = levels.length ? levels : (["low", "high"] as Level[]);
    onPatch({
      supports_reasoning: true,
      reasoning_effort_levels: seed,
      default_reasoning_effort: defaultLevel && defaultLevel !== "max" && seed.includes(defaultLevel as Level) ? defaultLevel : fallbackDefault(seed),
    });
  }

  function toggleLevel(level: Level) {
    const next = levels.includes(level)
      ? levels.filter((item) => item !== level)
      : LEVEL_ORDER.filter((item) => item === level || levels.includes(item));
    const patch: Record<string, unknown> = { supports_reasoning: true, reasoning_effort_levels: next };
    if (!defaultLevel || defaultLevel === "max" || !next.includes(defaultLevel as Level)) {
      patch.default_reasoning_effort = fallbackDefault(next);
    }
    onPatch(patch);
  }

  function setDefault(value: string) {
    onPatch({ default_reasoning_effort: value || undefined });
  }

  function setRounding(value: string) {
    onPatch({ reasoning_effort_rounding: value || undefined });
  }
</script>

<section class={["rounded-lg border divider p-3", disabled && "opacity-60"]}>
  <div class="flex items-start justify-between gap-3">
    <div class="flex min-w-0 items-start gap-2">
      <span class="grid h-6 w-6 flex-none place-items-center rounded-md bg-violet-400/10 text-violet-300"><Brain size={13} /></span>
      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <p class="text-px10 font-medium text-zinc-200">Reasoning effort</p>
          <InfoTooltip text="Level yang diterima deployment ini. Klien memilih salah satu lewat parameter reasoning_effort; level yang tidak didaftarkan akan di-drop (drop_params) atau dibulatkan ke level terdekat." />
        </div>
      </div>
    </div>
    <label class="flex flex-none cursor-pointer items-center gap-2">
      <input type="checkbox" class="accent-violet-500" checked={enabled} disabled={disabled} onchange={(event) => setEnabled(event.currentTarget.checked)} />
      <span class="flex items-center gap-1 text-px9 text-zinc-400">{enabled ? "Aktif" : "Nonaktif"}{#if !enabled}<InfoTooltip text="Nonaktif: supports_reasoning=false, parameter reasoning_effort dari klien tidak diteruskan ke provider." label="About reasoning effort" />{/if}</span>
    </label>
  </div>

  {#if enabled}
    <div class="mt-3 flex flex-wrap gap-1.5">
      {#each LEVELS as level (level.value)}
        {const active = $derived(levels.includes(level.value))}
        <button
          type="button"
          class={`h-[24px] rounded-full border px-2 font-mono text-px9 transition-colors ${active ? "border-violet-400/40 bg-violet-400/10 text-violet-200" : "border-white/10 bg-white/[.02] text-zinc-500 hover:border-white/20 hover:text-zinc-300"}`}
          title={level.hint}
          aria-pressed={active}
          {disabled}
          onclick={() => toggleLevel(level.value)}
        >{level.label}</button>
      {/each}
    </div>

    <div class="mt-3 grid grid-cols-2 gap-2">
      <label class="block">
        <span class="field-label">Default level</span>
        <select class="select text-px10" value={defaultLevel} {disabled} onchange={(event) => setDefault(event.currentTarget.value)}>
          <option value="">Provider default</option>
          {#each defaultOptions as level (level)}
            <option value={level}>{level}</option>
          {/each}
        </select>
      </label>
      <label class="block">
        <span class="field-label">Pembulatan level</span>
        <select class="select text-px10" value={rounding} {disabled} onchange={(event) => setRounding(event.currentTarget.value)}>
          <option value="">Global (up)</option>
          <option value="up">up</option>
          <option value="down">down</option>
        </select>
      </label>
    </div>

    <p class="mt-2 text-px8 leading-relaxed text-zinc-600">
      {#if levels.length}
        <span class="font-mono text-zinc-400">reasoning_effort_levels</span> = {levels.join(", ")}
        {#if defaultLevel}<span class="text-zinc-700">·</span> default <span class="font-mono text-zinc-400">{defaultLevel}</span>{/if}
      {:else}
        <span class="text-amber-300/80">Belum ada level dipilih — model group tidak akan menerima reasoning_effort.</span>
      {/if}
    </p>
  {/if}
</section>

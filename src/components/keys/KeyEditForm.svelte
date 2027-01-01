<script lang="ts">
  import { untrack, type Component } from "svelte";
  import { Gauge, KeyRound, Save, SlidersHorizontal, TimerReset } from "@lucide/svelte";
  import type { KeyRecord, Team } from "../../types";
  import { dateLabel } from "../../lib/format";
  import {
    buildKeyPatch,
    durationToExpires,
    editValuesFromRecord,
    validateEditValues,
    type KeyEditValues,
  } from "../../lib/keyEdit";

  let {
    record,
    teams,
    saving,
    error,
    onSubmit,
    onCancel,
    onDirtyChange,
  }: {
    record: KeyRecord;
    teams: Team[];
    saving: boolean;
    error: string;
    onSubmit: (patch: Record<string, unknown>) => void;
    onCancel: () => void;
    /** Optional unsaved-change reporting for the shell's leave guard. */
    onDirtyChange?: (dirty: boolean) => void;
  } = $props();

  /** Snapshot of the record the form opened with; every dirty check compares against it. */
  const initial: KeyEditValues = untrack(() => editValuesFromRecord(record));
  const uid = $props.id();
  const durationListId = `${uid}-key-durations`;

  // List fields are edited as comma separated text, so they live outside `values`
  // and are folded back into a complete `KeyEditValues` by `current`.
  let values = $state<KeyEditValues>({ ...initial });
  let modelsText = $state(initial.models.join(", "));
  let ipsText = $state(initial.allowedIps.join(", "));
  let tagsText = $state(initial.tags.join(", "));
  let submitError = $state("");

  function listFromText(text: string): string[] {
    return text
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "");
  }

  const current = $derived<KeyEditValues>({
    ...values,
    models: listFromText(modelsText),
    allowedIps: listFromText(ipsText),
    tags: listFromText(tagsText),
  });

  const errors = $derived.by(() => {
    const base = validateEditValues(current);
    // Unchecking "Never expires" on a key with no expiry must not send a no-op patch.
    if (initial.neverExpire && !current.neverExpire && current.duration.trim() === "") {
      return {
        ...base,
        duration: "Enter a duration like 30d, 24h, or 1mo, or keep Never expires checked.",
      };
    }
    return base;
  });
  const hasErrors = $derived(Object.keys(errors).length > 0);

  /** Invalid metadata still counts as a change, so a leave guard keeps prompting. */
  const dirty = $derived.by(() => {
    try {
      return Object.keys(buildKeyPatch(initial, current)).length > 0;
    } catch {
      return true;
    }
  });

  let reportedDirty = false;
  $effect(() => {
    const next = dirty;
    if (next === reportedDirty) return;
    reportedDirty = next;
    onDirtyChange?.(next);
  });

  const modelsCleared = $derived(values.keyType === "management");
  const showExtraRoutes = $derived(values.keyType !== "management");

  const expiryHint = $derived.by(() => {
    if (values.neverExpire) return "The key will not expire.";
    const text = values.duration.trim();
    if (text === "") {
      if (errors.duration) return "";
      return initial.neverExpire ? "" : "Leave empty to keep the current expiry.";
    }
    if (errors.duration) return "";
    const expires = durationToExpires(text);
    return expires === null ? "" : `Expires ${dateLabel(expires, true)}`;
  });

  function changeType(next: string): void {
    // The proxy keeps stale model grants on a management key, so the input clears as it disables.
    if (next === "management") modelsText = "";
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (saving || hasErrors) return;
    submitError = "";
    let patch: Record<string, unknown>;
    try {
      patch = buildKeyPatch(initial, current);
    } catch (reason) {
      submitError = reason instanceof Error ? reason.message : "Unable to build the update";
      return;
    }
    // Nothing changed: close edit mode instead of sending an empty request.
    if (Object.keys(patch).length === 0) {
      onCancel();
      return;
    }
    onSubmit(patch);
  }
</script>

{#snippet errorText(message: string)}
  {#if message}<p class="mt-1 text-px9 text-red-300">{message}</p>{/if}
{/snippet}

{#snippet heading(Icon: Component<any>, title: string)}
  <h2 class="mb-3 flex items-center gap-2 text-px11 font-semibold tracking-tight text-zinc-200">
    <span class="text-zinc-500"><Icon size={13} /></span>{title}
  </h2>
{/snippet}

<form class="grid gap-3" onsubmit={submit} data-testid="key-edit-form">
  <section class="panel p-3 sm:p-4">
    {@render heading(KeyRound, "Key")}
    <div class="grid gap-3 sm:grid-cols-2">
      <label class="min-w-0 sm:col-span-2">
        <span class="field-label">Key alias</span>
        <input class="input text-px11" placeholder="No alias" bind:value={values.keyAlias} />
        <span class="mt-1 block text-px9 text-zinc-600">Leave empty to clear the alias.</span>
      </label>
      <label class="min-w-0 sm:col-span-2">
        <span class="field-label">Models</span>
        <input
          class="input text-px11"
          placeholder="all-team-models"
          disabled={modelsCleared}
          bind:value={modelsText}
        />
        <span class="mt-1 block text-px9 text-zinc-600">
          Comma separated. Empty means every proxy model; <span class="font-mono">all-team-models</span> means every team model.
        </span>
      </label>
      <label class="min-w-0">
        <span class="field-label">Key type</span>
        <select class="select text-px11" bind:value={values.keyType} onchange={(event) => changeType(event.currentTarget.value)}>
          <option value="default">default</option>
          <option value="llm_api">llm_api</option>
          <option value="management">management</option>
        </select>
        <span class="mt-1 block text-px9 text-zinc-600">A management key cannot hold model access.</span>
        {@render errorText(errors.keyType)}
      </label>
      {#if showExtraRoutes}
        <label class="min-w-0">
          <span class="field-label">Extra routes</span>
          <input class="input text-px11" placeholder="e.g. /rerank" bind:value={values.extraRoutes} />
          <span class="mt-1 block text-px9 text-zinc-600">Comma separated routes kept on top of the key type.</span>
        </label>
      {/if}
    </div>
  </section>

  <section class="panel p-3 sm:p-4">
    {@render heading(Gauge, "Limits and access")}
    <div class="grid gap-3 sm:grid-cols-2">
      <label class="min-w-0 sm:col-span-2">
        <span class="field-label">Allowed IPs</span>
        <input class="input text-px11" placeholder="10.0.0.0/8, 192.168.1.4" bind:value={ipsText} />
        <span class="mt-1 block text-px9 text-zinc-600">Comma separated IPv4/IPv6 addresses or CIDR blocks. Empty allows every address.</span>
        {@render errorText(errors.allowedIps)}
      </label>
      <label class="min-w-0">
        <span class="field-label">Max budget (USD)</span>
        <input class="input text-px11" inputmode="decimal" placeholder="No limit" bind:value={values.maxBudget} />
        {@render errorText(errors.maxBudget)}
      </label>
      <label class="min-w-0">
        <span class="field-label">Soft budget (USD)</span>
        <input class="input text-px11" inputmode="decimal" placeholder="No soft limit" bind:value={values.softBudget} />
        {@render errorText(errors.softBudget)}
      </label>
      <label class="min-w-0 sm:col-span-2">
        <span class="field-label">Budget reset</span>
        <input class="input text-px11" list={durationListId} placeholder="30d" bind:value={values.budgetDuration} />
        <span class="mt-1 block text-px9 text-zinc-600">1h, 24h, 7d, 30d, 1mo. Empty means the budget never resets.</span>
        {@render errorText(errors.budgetDuration)}
      </label>
      <label class="min-w-0">
        <span class="field-label">Tokens per minute (TPM)</span>
        <input class="input text-px11" inputmode="numeric" placeholder="No limit" bind:value={values.tpmLimit} />
        {@render errorText(errors.tpmLimit)}
      </label>
      <label class="min-w-0">
        <span class="field-label">Requests per minute (RPM)</span>
        <input class="input text-px11" inputmode="numeric" placeholder="No limit" bind:value={values.rpmLimit} />
        {@render errorText(errors.rpmLimit)}
      </label>
      <label class="min-w-0">
        <span class="field-label">Tokens per day (TPD)</span>
        <input class="input text-px11" inputmode="numeric" placeholder="No limit" bind:value={values.tpdLimit} />
        {@render errorText(errors.tpdLimit)}
      </label>
      <label class="min-w-0">
        <span class="field-label">Max parallel requests</span>
        <input class="input text-px11" inputmode="numeric" placeholder="No limit" bind:value={values.maxParallel} />
        {@render errorText(errors.maxParallel)}
      </label>
      <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 sm:col-span-2">
        <label class="flex items-center gap-2 text-px10 text-zinc-300">
          <input type="checkbox" class="accent-violet-500" bind:checked={values.throttleOnBudget} />
          Throttle on budget
        </label>
        <label class="flex items-center gap-2 text-px10 text-zinc-300">
          <input type="checkbox" class="accent-violet-500" bind:checked={values.promptCaching} />
          Prompt caching
        </label>
      </div>
    </div>
    <datalist id={durationListId}>
      {#each ["1h", "24h", "7d", "30d", "1mo"] as option (option)}<option value={option}></option>{/each}
    </datalist>
  </section>

  <section class="panel p-3 sm:p-4">
    {@render heading(SlidersHorizontal, "Tags and metadata")}
    <div class="grid gap-3 sm:grid-cols-2">
      <label class="min-w-0 sm:col-span-2">
        <span class="field-label">Tags</span>
        <input class="input text-px11" placeholder="production, web" bind:value={tagsText} />
        <span class="mt-1 block text-px9 text-zinc-600">Comma separated tags.</span>
      </label>
      <label class="min-w-0 sm:col-span-2">
        <span class="field-label">Team</span>
        <select class="select text-px11" bind:value={values.teamId}>
          <option value="">No team</option>
          {#each teams as team (team.id)}
            <option value={team.id}>{team.alias || team.id}</option>
          {/each}
        </select>
      </label>
      <label class="min-w-0 sm:col-span-2">
        <span class="field-label">Metadata</span>
        <textarea class="textarea font-mono text-px10" rows="7" spellcheck="false" placeholder={'{}'} bind:value={values.metadata}></textarea>
        <span class="mt-1 block text-px9 text-zinc-600">
          JSON object. A changed text replaces the whole object, so keep the keys you want to keep.
        </span>
        {@render errorText(errors.metadata)}
      </label>
    </div>
  </section>

  <section class="panel p-3 sm:p-4">
    {@render heading(TimerReset, "Expiry and rotation")}
    <div class="grid gap-3 sm:grid-cols-2">
      <label class="min-w-0 sm:col-span-2">
        <span class="field-label">Expiry</span>
        <input
          class="input text-px11"
          list={durationListId}
          placeholder="e.g. 30d"
          disabled={values.neverExpire}
          bind:value={values.duration}
        />
        <span class="mt-1 block text-px9 text-zinc-600">{expiryHint}</span>
        {@render errorText(errors.duration)}
      </label>
      <label class="flex items-center gap-2 text-px10 text-zinc-300 sm:col-span-2">
        <input
          type="checkbox"
          class="accent-violet-500"
          bind:checked={values.neverExpire}
          onchange={(event) => { if (event.currentTarget.checked) values.duration = ""; }}
        />
        Never expires
      </label>
      <label class="flex items-center gap-2 text-px10 text-zinc-300 sm:col-span-2">
        <input type="checkbox" class="accent-violet-500" bind:checked={values.autoRotate} />
        Auto rotate this key
      </label>
      <label class="min-w-0 sm:col-span-2">
        <span class="field-label">Rotation interval</span>
        <input class="input text-px11" placeholder="e.g. 90d" bind:value={values.rotationInterval} />
        <span class="mt-1 block text-px9 text-zinc-600">Used only while auto rotation is on.</span>
        {@render errorText(errors.rotationInterval)}
      </label>
    </div>
  </section>

  <div class="panel sticky bottom-0 z-10 px-3 py-2.5 sm:px-4">
    {#if error || submitError}
      <p class="mb-2 break-words rounded-md border border-red-400/20 bg-red-400/[.06] px-2.5 py-2 text-px10 text-red-300" role="status">{error || submitError}</p>
    {/if}
    <div class="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
      <p class="m-0 text-px9 text-zinc-600 sm:mr-auto">
        {hasErrors ? "Fix the highlighted fields before saving." : "Only changed fields are sent to LiteLLM."}
      </p>
      <button type="button" class="btn" onclick={onCancel} disabled={saving}>Cancel</button>
      <button type="submit" class="btn btn-primary" disabled={saving || hasErrors}>
        <Save size={12} />{saving ? "Saving…" : "Save changes"}
      </button>
    </div>
  </div>
</form>

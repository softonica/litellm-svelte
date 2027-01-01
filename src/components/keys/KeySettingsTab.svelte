<script lang="ts">
  import { Copy, Pencil, SlidersHorizontal } from "@lucide/svelte";
  import type { ApiKey, DashboardData, KeyRecord, Team } from "../../types";
  import { accessSummary } from "../../lib/analytics";
  import { copyText, dateLabel, middleTruncate, money } from "../../lib/format";
  import BudgetMeter from "./BudgetMeter.svelte";
  import KeyEditForm from "./KeyEditForm.svelte";

  let {
    keyItem,
    record,
    data,
    canEdit,
    lastRegeneratedAt = null,
    onDirtyChange,
    onSave,
    onNotify,
  }: {
    keyItem: ApiKey;
    record: KeyRecord;
    data: DashboardData;
    canEdit: boolean;
    /** Regenerate timestamp from this session only; never persisted (Task 7). */
    lastRegeneratedAt?: string | null;
    onDirtyChange?: (dirty: boolean) => void;
    onSave: (patch: Record<string, unknown>) => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  let editing = $state(false);
  let saving = $state(false);
  let saveError = $state("");

  function asRecord(value: unknown): Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  }

  function textValue(value: unknown): string {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return "";
  }

  function numberValue(value: unknown): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function positiveNumber(value: unknown): number | null {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  function stringList(value: unknown): string[] {
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
  }

  function timeValue(value: unknown): number | null {
    const text = textValue(value);
    if (!text) return null;
    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? parsed : null;
  }

  const metadata = $derived(asRecord(record.metadata));
  const team = $derived<Team | undefined>(
    record.team_id ? data.teams.find((item) => item.id === record.team_id) : undefined,
  );

  const keyAlias = $derived(textValue(record.key_alias));
  const keyName = $derived(textValue(record.key_name) || keyItem.keyName);
  const teamLabel = $derived(team?.alias || textValue(record.team_id));
  const project = $derived(textValue(metadata.project) || textValue(record.project_id));
  const organization = $derived(textValue(record.organization_id));
  const createdAt = $derived(textValue(record.created_at));
  const regeneratedAt = $derived(textValue(lastRegeneratedAt));
  const expiresAt = $derived(timeValue(record.expires));
  const expiresText = $derived(
    expiresAt === null
      ? "Never"
      : `${dateLabel(textValue(record.expires), true)}${expiresAt <= Date.now() ? " (expired)" : ""}`,
  );
  const promptCaching = $derived(
    record.enable_prompt_caching === true || metadata.enable_prompt_caching === true,
  );
  const autoRotate = $derived(record.auto_rotate === true);
  const rotationInterval = $derived(textValue(record.rotation_interval));
  const nextRotation = $derived(timeValue(record.next_rotation_at) ?? timeValue(record.key_rotation_at));

  const spend = $derived(numberValue(record.spend ?? keyItem.spend));
  const totalSpend = $derived(numberValue(record.total_spend));
  const budgetLimit = $derived(positiveNumber(record.max_budget));
  const budgetDuration = $derived(textValue(record.budget_duration));
  const budgetResetAt = $derived(textValue(record.budget_reset_at));

  const limitText = (value: number | null): string => (value === null ? "No limit" : value.toLocaleString("en-US"));
  const rpm = $derived(positiveNumber(record.rpm_limit));
  const tpm = $derived(positiveNumber(record.tpm_limit));
  const tpd = $derived(positiveNumber(record.tpd_limit));
  const parallel = $derived(positiveNumber(record.max_parallel_requests));
  const rateLimits = $derived([
    { label: "RPM", value: rpm },
    { label: "TPM", value: tpm },
    { label: "TPD", value: tpd },
    { label: "Parallel", value: parallel },
  ].filter((row) => row.value !== null));

  const access = $derived(accessSummary(record));
  const tags = $derived(stringList(record.tags).length ? stringList(record.tags) : stringList(metadata.tags));
  const allowedRoutes = $derived(stringList(record.allowed_routes));
  const metadataFieldCount = $derived(Object.keys(metadata).length);

  async function copy(value: string, label: string): Promise<void> {
    if (await copyText(value)) onNotify(label, "success");
  }

  function openEdit(): void {
    saveError = "";
    editing = true;
    onDirtyChange?.(false);
  }

  function closeEdit(): void {
    editing = false;
    saveError = "";
    onDirtyChange?.(false);
  }

  async function save(patch: Record<string, unknown>): Promise<void> {
    saving = true;
    saveError = "";
    try {
      await onSave(patch);
      editing = false;
      // The patch is persisted: the shell must stop treating the form as dirty.
      onDirtyChange?.(false);
    } catch (error) {
      // A rejected `/key/update` keeps the form open with the backend message inline.
      saveError = error instanceof Error ? error.message : "Unable to update key";
    } finally {
      saving = false;
    }
  }
</script>

{#snippet fact(label: string)}
  <p class="filter-label mb-0">{label}</p>
{/snippet}

{#if editing}
  <KeyEditForm
    {record}
    teams={data.teams}
    {saving}
    error={saveError}
    onSubmit={(patch) => { void save(patch); }}
    onCancel={closeEdit}
    onDirtyChange={(next) => onDirtyChange?.(next)}
  />
{:else}
  <section class="panel p-3 sm:p-4" data-testid="key-settings">
    <div class="mb-3 flex items-center gap-2">
      <h2 class="flex min-w-0 flex-1 items-center gap-2 text-px11 font-semibold tracking-tight text-zinc-200">
        <span class="text-zinc-500"><SlidersHorizontal size={13} /></span>Settings
      </h2>
      {#if canEdit}
        <button type="button" class="btn btn-sm" onclick={openEdit}><Pencil size={11} />Edit</button>
      {/if}
    </div>

    <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      <div class="min-w-0">
        {@render fact("Key ID")}
        <button
          type="button"
          class="mt-1 flex max-w-full items-center gap-1 font-mono text-px10 text-zinc-300 transition-colors hover:text-zinc-100"
          title={keyItem.id}
          aria-label={`Copy key ID ${keyItem.id}`}
          onclick={() => { void copy(keyItem.id, "Key ID copied"); }}
        ><span class="truncate">{middleTruncate(keyItem.id)}</span><Copy size={9} /></button>
      </div>

      <div class="min-w-0">
        {@render fact("Key alias")}
        {#if keyAlias}
          <button
            type="button"
            class="mt-1 flex max-w-full items-center gap-1 text-px10 text-zinc-300 transition-colors hover:text-zinc-100"
            title={keyAlias}
            aria-label={`Copy key alias ${keyAlias}`}
            onclick={() => { void copy(keyAlias, "Key alias copied"); }}
          ><span class="truncate">{keyAlias}</span><Copy size={9} /></button>
        {:else}
          <p class="mt-1 text-px10 text-zinc-500">No alias</p>
        {/if}
      </div>

      <div class="min-w-0">
        {@render fact("Key name")}
        {#if keyName}
          <p class="mt-1 truncate font-mono text-px10 text-zinc-300" title={keyName}>{keyName}</p>
          <p class="mt-0.5 text-px9 text-zinc-600">Display name from LiteLLM, not the secret.</p>
        {:else}
          <p class="mt-1 text-px10 text-zinc-500">—</p>
        {/if}
      </div>

      <div class="min-w-0">
        {@render fact("Team")}
        <p class="mt-1 truncate text-px10 text-zinc-300" title={teamLabel || "No team"}>{teamLabel || "No team"}</p>
      </div>

      <div class="min-w-0">
        {@render fact("Project")}
        <p class="mt-1 truncate text-px10 text-zinc-300" title={project || "Unassigned"}>{project || "Unassigned"}</p>
      </div>

      <div class="min-w-0">
        {@render fact("Organization")}
        <p class="mt-1 truncate text-px10 text-zinc-300" title={organization || "—"}>{organization || "—"}</p>
      </div>

      <div class="min-w-0">
        {@render fact("Created at")}
        <p class="mt-1 text-px10 text-zinc-300">{createdAt ? dateLabel(createdAt, true) : "—"}</p>
      </div>

      <div class="min-w-0">
        {@render fact("Last regenerated")}
        <p class="mt-1 text-px10 text-zinc-300">{regeneratedAt ? dateLabel(regeneratedAt, true) : "Not in this session"}</p>
      </div>

      <div class="min-w-0">
        {@render fact("Expires")}
        <p class="mt-1 text-px10 text-zinc-300">{expiresText}</p>
      </div>

      <div class="min-w-0">
        {@render fact("Prompt caching")}
        <p class="mt-1 text-px10 text-zinc-300">{promptCaching ? "On" : "Off"}</p>
      </div>

      <div class="min-w-0">
        {@render fact("Auto rotation")}
        <p class="mt-1 text-px10 text-zinc-300">
          {#if autoRotate}
            On{rotationInterval ? `, every ${rotationInterval}` : ""}
          {:else}
            Off
          {/if}
        </p>
        <p class="mt-0.5 text-px9 text-zinc-600">
          {nextRotation === null ? "No rotation scheduled." : `Next ${dateLabel(textValue(record.next_rotation_at) || textValue(record.key_rotation_at), true)}`}
        </p>
      </div>

      <div class="min-w-0">
        {@render fact("Spend")}
        <p class="mt-1 text-px12 font-semibold tabular text-zinc-100">{money(spend, true)}</p>
        <p class="mt-0.5 text-px9 text-zinc-600">Lifetime {money(totalSpend, true)}</p>
      </div>

      <div class="min-w-0 sm:col-span-2">
        {@render fact("Budget")}
        <div class="mt-1.5">
          <BudgetMeter
            label="Key budget"
            {spend}
            limit={budgetLimit}
            duration={budgetDuration || null}
            resetAt={budgetResetAt || null}
          />
        </div>
      </div>

      <div class="min-w-0">
        {@render fact("Rate limits")}
        {#if rateLimits.length}
          <ul class="m-0 mt-1 list-none p-0">
            {#each rateLimits as row (row.label)}
              <li class="text-px10 text-zinc-300"><span class="text-zinc-500">{row.label}</span> {limitText(row.value)}</li>
            {/each}
          </ul>
        {:else}
          <p class="mt-1 text-px10 text-zinc-500">No rate limits</p>
        {/if}
      </div>

      <div class="min-w-0">
        {@render fact("Model access")}
        {#if access.mode === "list"}
          <div class="mt-1 flex flex-wrap gap-1">
            {#each access.models as model (model)}
              <span class="badge max-w-[220px] truncate text-zinc-300" title={model}>{model}</span>
            {/each}
          </div>
        {:else if access.mode === "all-team"}
          <p class="mt-1 text-px10 text-zinc-400">Every model the <span class="text-zinc-200">{teamLabel || "team"}</span> team can use</p>
        {:else}
          <p class="mt-1 text-px10 text-zinc-400">Every model the proxy serves</p>
        {/if}
      </div>

      <div class="min-w-0">
        {@render fact("Tags")}
        {#if tags.length}
          <div class="mt-1 flex flex-wrap gap-1">
            {#each tags as tag (tag)}<span class="badge text-zinc-300">{tag}</span>{/each}
          </div>
        {:else}
          <p class="mt-1 text-px10 text-zinc-500">No tags</p>
        {/if}
      </div>

      <div class="min-w-0">
        {@render fact("Allowed routes")}
        <p class={`mt-1 break-words font-mono text-px9 ${allowedRoutes.length ? "text-zinc-300" : "text-zinc-500"}`}>
          {allowedRoutes.length ? allowedRoutes.join(", ") : "No route restriction"}
        </p>
      </div>

      <div class="min-w-0 sm:col-span-2">
        {@render fact("Metadata")}
        {#if metadataFieldCount}
          <p class="mt-1 text-px10 text-zinc-300">{metadataFieldCount} {metadataFieldCount === 1 ? "field" : "fields"}</p>
          <details class="mt-1">
            <summary class="cursor-pointer text-px9 text-violet-300 hover:text-violet-200">View JSON</summary>
            <pre class="inset-panel mt-1.5 max-h-56 overflow-auto p-2 text-px8 leading-relaxed text-zinc-300">{JSON.stringify(metadata, null, 2)}</pre>
          </details>
        {:else}
          <p class="mt-1 text-px10 text-zinc-500">No metadata</p>
        {/if}
      </div>
    </div>
  </section>
{/if}

<script lang="ts">
  import type { Component } from "svelte";
  import {
    ArrowRight,
    Ban,
    Bell,
    Bot,
    CircleExclamationPoint,
    Clock,
    CornerDownRight,
    Database,
    Gauge,
    Info,
    Lock,
    ScrollText,
    Search,
    Server,
    Settings,
    Shield,
    Sparkles,
    Wallet,
  } from "@lucide/svelte";
  import type { ApiKey, AppliedBudget, KeyRecord, Team } from "../../types";
  import { accessSummary, hasRateLimits, missingSections, rotationState } from "../../lib/analytics";
  import { dateLabel, money, relativeTime } from "../../lib/format";
  import BudgetMeter from "./BudgetMeter.svelte";

  let {
    keyItem,
    record,
    budgets,
    team,
    onOpenActivity,
    onUnblock,
  }: {
    keyItem: ApiKey;
    record: KeyRecord;
    budgets: AppliedBudget[];
    team?: Team;
    onOpenActivity: () => void;
    onUnblock?: () => void;
  } = $props();

  const now = Date.now();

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

  /** Positive limits of the first map that carries them; zero and null mean "no limit". */
  function limitMap(...values: unknown[]): [string, number][] {
    const rows = new Map<string, number>();
    values.forEach((value) => {
      Object.entries(asRecord(value)).forEach(([name, raw]) => {
        const limit = positiveNumber(raw);
        if (limit !== null && !rows.has(name)) rows.set(name, limit);
      });
    });
    return [...rows.entries()];
  }

  function timeValue(value: unknown): number | null {
    const text = textValue(value);
    if (!text) return null;
    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function capitalize(value: string): string {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  function scopeLabel(scope: AppliedBudget["scope"]): string {
    if (scope === "Key") return "Key budget";
    if (scope === "Team") return "Team budget";
    if (scope === "Team member") return "Team member budget";
    return "User budget";
  }

  function ownerPhrase(budget: AppliedBudget): string {
    if (budget.scope === "Key") return "the key budget";
    if (budget.scope === "Team") return `the ${budget.name} team budget`;
    if (budget.scope === "Team member") return `the team member budget for ${budget.name}`;
    return `the user budget for ${budget.name}`;
  }

  function resetSentence(budget: AppliedBudget): string {
    if (budget.resetAt) return `Resets ${dateLabel(budget.resetAt, true)}.`;
    if (budget.duration) return `Resets every ${budget.duration}.`;
    return "Does not reset.";
  }

  function limitText(value: number | null): string {
    return value === null ? "No limit" : value.toLocaleString("en-US");
  }

  function budgetAlertRows(value: unknown): { threshold: number; emails: string }[] {
    return Object.entries(asRecord(value))
      .flatMap(([thresholdText, recipients]) => {
        const threshold = Number(thresholdText);
        if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) return [];
        const emails = Array.isArray(recipients)
          ? stringList(recipients)
          : typeof recipients === "string"
            ? recipients.split(",").map((email) => email.trim()).filter(Boolean)
            : [];
        return emails.length ? [{ threshold, emails: emails.join(", ") }] : [];
      })
      .sort((a, b) => a.threshold - b.threshold);
  }

  const metadata = $derived(asRecord(record.metadata));
  const permission = $derived(asRecord(record.object_permission));
  const blocked = $derived(record.blocked === true);
  const createdBy = $derived(textValue(record.created_by));
  const throttlesOnBudget = $derived(metadata.throttle_on_budget_exceeded === true);
  const rotation = $derived(rotationState(record));

  const spend = $derived(numberValue(record.spend ?? keyItem.spend));
  const totalSpend = $derived(numberValue(record.total_spend));
  const lifetimeNeedsBackfill = $derived(totalSpend < spend);
  const budgetResetAt = $derived(textValue(record.budget_reset_at));
  const budgetDuration = $derived(textValue(record.budget_duration));
  const hasOwnBudget = $derived(positiveNumber(record.max_budget) !== null);
  const periodLabel = $derived(budgetResetAt ? "This period" : "Spend");
  const periodHint = $derived(
    budgetResetAt
      ? `Resets ${dateLabel(budgetResetAt, true)}`
      : budgetDuration
        ? `Resets every ${budgetDuration}`
        : hasOwnBudget
          ? "Never resets."
          : "Never resets. No budget on this key.",
  );
  const createdAt = $derived(textValue(record.created_at));

  const measured = $derived(
    budgets.flatMap((budget) => {
      const limit = positiveNumber(budget.limit);
      return limit === null ? [] : [{ budget, limit, remaining: Math.max(0, limit - budget.spend) }];
    }),
  );
  const tightest = $derived(
    measured.length
      ? measured.reduce((least, next) => (next.remaining < least.remaining ? next : least))
      : null,
  );
  const tightestThrottles = $derived(tightest ? tightest.budget.scope === "Key" && throttlesOnBudget : false);
  const usedUpAlert = $derived(
    budgets.find((budget) => {
      const limit = positiveNumber(budget.limit);
      return limit !== null
        && budget.spend >= limit
        && !(budget.scope === "Key" && throttlesOnBudget);
    }) ?? null,
  );

  function isUsedUp(budget: AppliedBudget): boolean {
    const limit = positiveNumber(budget.limit);
    return limit !== null && budget.spend >= limit;
  }

  function rowThrottles(budget: AppliedBudget): boolean {
    return budget.scope === "Key" && throttlesOnBudget;
  }

  const lastRotated = $derived(textValue(record.last_rotation_at));
  const updatedAt = $derived(textValue(record.updated_at));
  const lastActive = $derived(textValue(record.last_active));
  const expires = $derived(timeValue(record.expires));
  const expiresSoon = $derived(expires !== null && expires - now <= 7 * 86400000);
  const updatedShown = $derived(Boolean(updatedAt) && updatedAt !== createdAt);
  const nextRotation = $derived(
    timeValue(record.next_rotation_at) ?? timeValue(record.key_rotation_at),
  );
  const rotationInterval = $derived(textValue(record.rotation_interval));
  const autoRotate = $derived(record.auto_rotate === true);
  const trailDot = "bg-zinc-600";
  const activeDot = $derived(lastActive ? "bg-emerald-400" : "border border-dashed border-zinc-600");
  const rotationDot = $derived(
    rotation === "warn"
      ? "bg-amber-400"
      : rotation === "ok"
        ? "border border-zinc-500"
        : "border border-dashed border-zinc-600",
  );

  const rpm = $derived(positiveNumber(record.rpm_limit));
  const tpm = $derived(positiveNumber(record.tpm_limit));
  const tpd = $derived(positiveNumber(record.tpd_limit));
  const parallel = $derived(positiveNumber(record.max_parallel_requests));
  const perModel = $derived.by(() => {
    const rpmLimits = new Map(limitMap(metadata.model_rpm_limit, record.model_rpm_limit));
    const tpmLimits = new Map(limitMap(metadata.model_tpm_limit, record.model_tpm_limit));
    return [...new Set([...rpmLimits.keys(), ...tpmLimits.keys()])].map((name) => ({
      name,
      rpm: rpmLimits.get(name) ?? null,
      tpm: tpmLimits.get(name) ?? null,
    }));
  });
  const perTag = $derived(
    limitMap(metadata.tag_rpm_limit, record.tag_rpm_limit).map(([tag, limit]) => ({ tag, limit })),
  );

  const access = $derived(accessSummary(record));
  const teamLabel = $derived(team?.alias || textValue(record.team_id));
  const mcpServers = $derived(stringList(permission.mcp_servers));
  const mcpGroups = $derived(stringList(permission.mcp_access_groups));
  const mcpToolsets = $derived(stringList(permission.mcp_toolsets));
  const mcpMode = $derived(
    mcpServers.includes("no-mcp-servers")
      ? "blocked"
      : mcpServers.includes("all-proxy-mcpservers")
        ? "all-proxy"
        : mcpServers.length || mcpGroups.length || mcpToolsets.length
          ? "list"
          : "none",
  );
  const mcpList = $derived(
    mcpServers.filter((server) => server !== "no-mcp-servers" && server !== "all-proxy-mcpservers"),
  );
  const vectorStores = $derived(stringList(permission.vector_stores));
  const agents = $derived(stringList(permission.agents));
  const agentGroups = $derived(stringList(permission.agent_access_groups));
  const searchTools = $derived(stringList(permission.search_tools));
  const skills = $derived(stringList(permission.skills));

  const guardrails = $derived([...stringList(record.guardrails), ...stringList(metadata.guardrails)]);
  const policies = $derived([...stringList(record.policies), ...stringList(metadata.policies)]);
  const showGuardrails = $derived(guardrails.length > 0 || policies.length > 0);
  const integrations = $derived.by(() =>
    (Array.isArray(metadata.logging) ? metadata.logging : []).map((integration) => {
      const row = asRecord(integration);
      return {
        name: textValue(row.callback_name) || "Callback",
        type: textValue(row.callback_type) || "success_and_failure",
        params: Object.keys(asRecord(row.callback_vars)).length,
      };
    }),
  );
  const disabledCallbacks = $derived([
    ...stringList(record.litellm_disabled_callbacks),
    ...stringList(metadata.litellm_disabled_callbacks),
  ]);
  const showLogging = $derived(integrations.length > 0 || disabledCallbacks.length > 0);

  const tags = $derived(
    stringList(metadata.tags).length ? stringList(metadata.tags) : stringList(record.tags),
  );
  const allowedRoutes = $derived(stringList(record.allowed_routes));
  const passThroughRoutes = $derived(stringList(metadata.allowed_passthrough_routes));
  const prompts = $derived(
    stringList(metadata.prompts).length ? stringList(metadata.prompts) : stringList(record.prompts),
  );
  const promptCaching = $derived(
    record.enable_prompt_caching === true || metadata.enable_prompt_caching === true,
  );
  const estimatedTokens = $derived(positiveNumber(metadata.default_estimated_output_tokens));
  const estimatedPerModel = $derived(limitMap(metadata.default_estimated_output_tokens_per_model));
  const routerSettings = $derived(asRecord(record.router_settings));
  const routerFieldCount = $derived(
    Object.values(routerSettings).filter((value) => value !== null && value !== undefined).length,
  );
  const hasRouterSettings = $derived(routerFieldCount > 0);
  const displayMetadata = $derived(
    Object.fromEntries(
      Object.entries(metadata).filter(([name]) => name !== "logging" && name !== "tags"),
    ),
  );
  const metadataFieldCount = $derived(Object.keys(displayMetadata).length);
  const hasOtherSettings = $derived(
    tags.length > 0
    || allowedRoutes.length > 0
    || passThroughRoutes.length > 0
    || prompts.length > 0
    || promptCaching
    || estimatedTokens !== null
    || estimatedPerModel.length > 0
    || hasRouterSettings
    || metadataFieldCount > 0,
  );

  const alertRows = $derived(budgetAlertRows(metadata.max_budget_alert_emails));
  const fallbacks = $derived(
    Object.entries(asRecord(record.budget_fallbacks))
      .map(([model, targets]) => ({ model, targets: stringList(targets) }))
      .filter((row) => row.targets.length > 0),
  );

  const missing = $derived(missingSections(record));
  const missingLabel = $derived(missing.map(capitalize).join(", "));
</script>

{#snippet heading(Icon: Component<any>, title: string)}
  <h2 class="flex items-center gap-2 text-px11 font-semibold tracking-tight text-zinc-200">
    <span class="text-zinc-500"><Icon size={13} /></span>{title}
  </h2>
{/snippet}

{#snippet fact(label: string)}
  <p class="filter-label mb-0">{label}</p>
{/snippet}

<div class="grid gap-3">
  {#if blocked}
    <div class="flex flex-wrap items-start gap-3 rounded-lg border border-amber-400/25 bg-amber-400/[.055] p-3">
      <Ban size={14} class="mt-0.5 flex-none text-amber-300" />
      <div class="min-w-0 flex-1">
        <p class="text-px11 font-medium text-amber-200">This key is blocked</p>
        <p class="mt-0.5 text-px10 text-amber-200/70">Requests with this key fail until someone unblocks it.</p>
      </div>
      {#if onUnblock}
        <button type="button" class="btn btn-sm border-amber-400/30 bg-amber-400/10 text-amber-100 hover:bg-amber-400/20 hover:text-amber-50" onclick={onUnblock}>Unblock</button>
      {/if}
    </div>
  {/if}

  {#if usedUpAlert}
    <div class="flex flex-wrap items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/[.055] p-3">
      <CircleExclamationPoint size={14} class="mt-0.5 flex-none text-red-300" />
      <div class="min-w-0 flex-1">
        <p class="text-px11 font-medium text-red-200">{capitalize(ownerPhrase(usedUpAlert))} is used up</p>
        <p class="mt-0.5 text-px10 text-red-200/70">
          Requests with this key fail until it resets. {money(usedUpAlert.spend, true)} of {money(positiveNumber(usedUpAlert.limit) ?? 0, true)} spent. {resetSentence(usedUpAlert)}
        </p>
      </div>
      {#if usedUpAlert.scope !== "Key"}
        <a class="btn btn-sm" href="/budgets">Open {usedUpAlert.scope === "User" ? "user" : "team"}</a>
      {/if}
    </div>
  {/if}

  <section class="panel p-3 sm:p-4">
    <div class="mb-3 flex flex-wrap items-start justify-between gap-2">
      {@render heading(Wallet, "Spend")}
      <button type="button" class="btn btn-sm" onclick={onOpenActivity}>Open activity <ArrowRight size={11} /></button>
    </div>

    <div class="grid gap-4 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
      <div class="grid content-start gap-3">
        <div>
          <p class="filter-label mb-0">{periodLabel}</p>
          <p class="mt-1 text-px17 font-semibold tabular text-zinc-100">{money(spend, true)}</p>
          <p class="mt-0.5 text-px9 text-zinc-500">{periodHint}</p>
        </div>
        <div>
          <p class="flex items-center gap-1 text-px9 text-zinc-500">
            Lifetime
            {#if lifetimeNeedsBackfill}
              <span class="inline-flex cursor-help text-zinc-600" title="Lifetime spend is lower than this period's spend because older usage has not been backfilled yet."><Info size={10} /></span>
            {/if}
          </p>
          <p class="mt-1 text-px12 font-semibold tabular text-zinc-200">{money(totalSpend, true)}</p>
          {#if createdAt && !lifetimeNeedsBackfill}
            <p class="text-px9 text-zinc-600">Since {dateLabel(createdAt, true)}</p>
          {/if}
        </div>
      </div>

      <div class="min-w-0">
        <p class="filter-label mb-0">Can still spend</p>
        {#if tightest}
          <div class="mt-1 flex flex-wrap items-baseline gap-2">
            <span class={`text-px17 font-semibold tabular ${tightest.remaining === 0 ? "text-red-300" : "text-zinc-100"}`}>{money(tightest.remaining, true)}</span>
            {#if tightest.remaining === 0}
              {#if tightestThrottles}
                <span class="badge text-amber-300">Throttled</span>
              {:else}
                <span class="badge text-red-300">Blocking requests</span>
              {/if}
            {/if}
          </div>
          <p class="mt-0.5 text-px10 text-zinc-400">
            {#if tightest.remaining === 0}
              {capitalize(ownerPhrase(tightest.budget))} is used up
            {:else}
              before {ownerPhrase(tightest.budget)} {tightestThrottles ? "throttles" : "blocks"} this key
            {/if}
            <span class="text-zinc-600">, {money(tightest.budget.spend, true)} of {money(tightest.limit, true)}</span>
          </p>
          <div class="mt-2">
            <BudgetMeter
              label="Spend used"
              spend={tightest.budget.spend}
              limit={tightest.limit}
              duration={tightest.budget.duration}
              resetAt={tightest.budget.resetAt}
            />
          </div>
        {:else}
          <div class="inset-panel mt-1 flex min-h-[68px] items-center px-3 py-2 text-px10 text-zinc-500">
            No budget limits this key, so nothing stops its spend.
          </div>
        {/if}
      </div>
    </div>

    <div class="mt-4 border-t divider pt-3">
      <div class="mb-2 flex items-center gap-2">
        <span class="filter-label mb-0">Applied budgets</span>
        <span class="badge tabular">{budgets.length}</span>
      </div>
      {#if budgets.length}
        <ul class="m-0 list-none p-0">
          {#each budgets as budget (budget.scope)}
            <li class="border-t divider py-2.5 first:border-t-0 first:pt-0">
              <div class="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(220px,300px)] sm:items-center sm:gap-4">
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <span class="truncate text-px10 font-medium text-zinc-200" title={budget.name}>{budget.name}</span>
                  {#if isUsedUp(budget)}
                    {#if rowThrottles(budget)}
                      <span class="badge text-amber-300">Throttled</span>
                    {:else}
                      <span class="badge text-red-300">Blocking requests</span>
                    {/if}
                  {/if}
                </div>
                <BudgetMeter
                  label={rowThrottles(budget) ? `${scopeLabel(budget.scope)} · throttles instead of blocking` : scopeLabel(budget.scope)}
                  spend={budget.spend}
                  limit={budget.limit}
                  duration={budget.duration}
                  resetAt={budget.resetAt}
                />
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="m-0 text-px10 text-zinc-500">No budget applies to this key.</p>
      {/if}
    </div>

    {#if alertRows.length || fallbacks.length}
      <div class="mt-3 grid gap-2 border-t divider pt-3 text-px9 text-zinc-500 sm:grid-cols-2">
        {#if alertRows.length}
          <div class="flex items-start gap-2">
            <Bell size={12} class="mt-0.5 flex-none text-zinc-600" />
            <div class="min-w-0">
              Alerts on the key budget
              <ul class="m-0 mt-1 list-none p-0">
                {#each alertRows as row (row.threshold)}
                  <li>At <span class="tabular text-zinc-300">{row.threshold}%</span>, emails <span class="break-words text-zinc-300">{row.emails}</span></li>
                {/each}
              </ul>
            </div>
          </div>
        {/if}
        {#if fallbacks.length}
          <div class="flex items-start gap-2">
            <CornerDownRight size={12} class="mt-0.5 flex-none text-zinc-600" />
            <div class="min-w-0">
              When a model's own budget runs out
              <ul class="m-0 mt-1 list-none p-0">
                {#each fallbacks as row (row.model)}
                  <li><span class="text-zinc-300">{row.model}</span> falls back to <span class="break-words text-zinc-300">{row.targets.join(", ")}</span></li>
                {/each}
              </ul>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </section>

  <section class="panel p-3 sm:p-4">
    <div class="mb-3">{@render heading(Clock, "Lifecycle")}</div>
    <ol class="m-0 grid list-none grid-cols-2 gap-y-4 p-0 sm:grid-flow-col sm:auto-cols-fr sm:grid-cols-none">
      <li class="relative min-w-0 pt-4 pr-4">
        <span class={`absolute left-0 top-0 h-2 w-2 rounded-full ${trailDot}`}></span>
        <p class="text-px9 text-zinc-500">Created</p>
        <p class="mt-0.5 truncate text-px10 font-medium tabular text-zinc-200">{createdAt ? dateLabel(createdAt, true) : "—"}</p>
        {#if createdBy}<p class="truncate text-px9 text-zinc-600" title={createdBy}>by {createdBy}</p>{/if}
      </li>
      {#if lastRotated}
        <li class="relative min-w-0 pt-4 pr-4">
          <span class={`absolute left-0 top-0 h-2 w-2 rounded-full ${trailDot}`}></span>
          <p class="text-px9 text-zinc-500">Last rotated</p>
          <p class="mt-0.5 truncate text-px10 font-medium tabular text-zinc-200">{dateLabel(lastRotated, true)}</p>
        </li>
      {/if}
      {#if updatedShown}
        <li class="relative min-w-0 pt-4 pr-4">
          <span class={`absolute left-0 top-0 h-2 w-2 rounded-full ${trailDot}`}></span>
          <p class="text-px9 text-zinc-500">Last updated</p>
          <p class="mt-0.5 truncate text-px10 font-medium tabular text-zinc-200">{dateLabel(updatedAt, true)}</p>
        </li>
      {/if}
      <li class="relative min-w-0 pt-4 pr-4">
        <span class={`absolute left-0 top-0 h-2 w-2 rounded-full ${activeDot}`}></span>
        <p class="text-px9 text-zinc-500">Last used</p>
        <p class="mt-0.5 truncate text-px10 font-medium tabular text-zinc-200">{lastActive ? relativeTime(lastActive) : "Never"}</p>
      </li>
      <li class="relative min-w-0 pt-4 pr-4">
        <span class={`absolute left-0 top-0 h-2 w-2 rounded-full ${expiresSoon ? "bg-amber-400" : rotationDot}`}></span>
        <p class="text-px9 text-zinc-500">{expires !== null && expires <= now ? "Expired" : "Expires"}</p>
        <p class="mt-0.5 truncate text-px10 font-medium tabular text-zinc-200">{expires !== null ? dateLabel(textValue(record.expires), true) : "Never"}</p>
        {#if expires !== null && expires <= now}<p class="text-px9 text-amber-300">Requests with this key fail</p>{/if}
      </li>
      <li class="relative min-w-0 pt-4 pr-4">
        <span class={`absolute left-0 top-0 h-2 w-2 rounded-full ${rotationDot}`}></span>
        <p class="text-px9 text-zinc-500">Next rotation</p>
        <p class={`mt-0.5 truncate text-px10 font-medium tabular ${rotation === "moot" || rotation === "never" ? "text-zinc-500" : "text-zinc-200"}`}>
          {nextRotation !== null ? dateLabel(textValue(record.next_rotation_at) || textValue(record.key_rotation_at), true) : "Not scheduled yet"}
        </p>
        {#if rotation === "moot" && nextRotation !== null}
          <p class="text-px9 text-zinc-600">after the key expires</p>
        {:else if rotationInterval && autoRotate}
          <p class="text-px9 text-zinc-600">every {rotationInterval}</p>
        {/if}
      </li>
      {#if !autoRotate}
        <li class="relative min-w-0 pt-4 pr-4">
          <span class="absolute left-0 top-0 h-2 w-2 rounded-full border border-dashed border-zinc-600"></span>
          <p class="text-px9 text-zinc-500">Auto-rotation</p>
          <p class="mt-0.5 truncate text-px10 font-medium text-zinc-500">Off</p>
        </li>
      {/if}
    </ol>
  </section>

  {#if hasRateLimits(record)}
    <section class="panel p-3 sm:p-4">
      <div class="mb-3">{@render heading(Gauge, "Rate limits")}</div>
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {#each [{ label: "Requests per minute", value: rpm }, { label: "Tokens per minute", value: tpm }, { label: "Tokens per day", value: tpd }, { label: "Parallel requests", value: parallel }] as tile (tile.label)}
          <div class="inset-panel px-3 py-2">
            <p class="text-px9 text-zinc-500">{tile.label}</p>
            <p class={`mt-0.5 text-px12 font-semibold tabular ${tile.value === null ? "text-zinc-500" : "text-zinc-200"}`}>{limitText(tile.value)}</p>
          </div>
        {/each}
      </div>
      {#if perModel.length || perTag.length}
        <div class="mt-4 grid gap-4 border-t divider pt-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          {#if perModel.length}
            <div class="table-wrap">
              <p class="filter-label">Per model</p>
              <table class="data-table">
                <thead><tr><th>Model</th><th>RPM</th><th>TPM</th></tr></thead>
                <tbody>
                  {#each perModel as row (row.name)}
                    <tr>
                      <td class="font-medium text-zinc-300">{row.name}</td>
                      <td class={row.rpm === null ? "text-zinc-500" : "text-zinc-300"}>{limitText(row.rpm)}</td>
                      <td class={row.tpm === null ? "text-zinc-500" : "text-zinc-300"}>{limitText(row.tpm)}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
          {#if perTag.length}
            <div class="table-wrap">
              <p class="filter-label">Per tag</p>
              <table class="data-table">
                <thead><tr><th>Tag</th><th>RPM</th></tr></thead>
                <tbody>
                  {#each perTag as row (row.tag)}
                    <tr><td class="font-medium text-zinc-300">{row.tag}</td><td class="text-zinc-300">{limitText(row.limit)}</td></tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      {/if}
    </section>
  {/if}

  <section class="panel p-3 sm:p-4">
    <div class="mb-3">{@render heading(Lock, "Access")}</div>
    <div>
      <p class="filter-label mb-0">Models</p>
      {#if access.mode === "list"}
        <div class="mt-1 flex flex-wrap gap-1">
          {#each access.models as model (model)}
            <span class="badge max-w-[220px] truncate text-zinc-300" title={model}>{model}</span>
          {/each}
        </div>
      {:else}
        <p class="mt-1 text-px10 text-zinc-400">
          {#if access.mode === "all-team"}
            Every model the <span class="text-zinc-200">{teamLabel}</span> team can use
          {:else}
            Every model the proxy serves
          {/if}
          <span class="text-zinc-600">. No model list on this key.</span>
        </p>
      {/if}
    </div>

    <div class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-6 gap-y-4 border-t divider pt-3">
      {#if mcpMode !== "none"}
        <div class="min-w-0">
          <div class="flex items-center gap-1.5"><Server size={12} class="text-zinc-600" /><span class="text-px10 font-medium text-zinc-300">MCP servers</span></div>
          {#if mcpMode === "blocked"}
            <p class="mt-1 text-px10 text-zinc-400">No MCP servers allowed</p>
          {:else if mcpMode === "all-proxy"}
            <p class="mt-1 text-px10 text-zinc-400">Every MCP server on the proxy</p>
          {:else}
            {#if mcpList.length}
              <div class="mt-1 flex flex-wrap gap-1">
                {#each mcpList as server (server)}<span class="badge max-w-[200px] truncate text-zinc-300" title={server}>{server}</span>{/each}
              </div>
            {/if}
            {#if mcpToolsets.length}<p class="mt-1 text-px9 text-zinc-600">Toolsets {mcpToolsets.join(", ")}</p>{/if}
            {#if mcpGroups.length}<p class="mt-1 text-px9 text-zinc-600">Access groups {mcpGroups.join(", ")}</p>{/if}
          {/if}
        </div>
      {/if}
      {#if vectorStores.length}
        <div class="min-w-0">
          <div class="flex items-center gap-1.5"><Database size={12} class="text-zinc-600" /><span class="text-px10 font-medium text-zinc-300">Vector stores</span></div>
          <div class="mt-1 flex flex-wrap gap-1">
            {#each vectorStores as store (store)}<span class="badge max-w-[200px] truncate text-zinc-300" title={store}>{store}</span>{/each}
          </div>
        </div>
      {/if}
      {#if agents.length || agentGroups.length}
        <div class="min-w-0">
          <div class="flex items-center gap-1.5"><Bot size={12} class="text-zinc-600" /><span class="text-px10 font-medium text-zinc-300">Agents</span></div>
          {#if agents.length}
            <div class="mt-1 flex flex-wrap gap-1">
              {#each agents as agent (agent)}<span class="badge max-w-[200px] truncate text-zinc-300" title={agent}>{agent}</span>{/each}
            </div>
          {/if}
          {#if agentGroups.length}<p class="mt-1 text-px9 text-zinc-600">Access groups {agentGroups.join(", ")}</p>{/if}
        </div>
      {/if}
      <div class="min-w-0">
        <div class="flex items-center gap-1.5"><Search size={12} class="text-zinc-600" /><span class="text-px10 font-medium text-zinc-300">Search tools</span></div>
        {#if searchTools.length}
          <div class="mt-1 flex flex-wrap gap-1">
            {#each searchTools as tool (tool)}<span class="badge max-w-[200px] truncate text-zinc-300" title={tool}>{tool}</span>{/each}
          </div>
        {:else}
          <p class="mt-1 text-px10 text-zinc-400">All allowed</p>
        {/if}
      </div>
      {#if skills.length}
        <div class="min-w-0">
          <div class="flex items-center gap-1.5"><Sparkles size={12} class="text-zinc-600" /><span class="text-px10 font-medium text-zinc-300">Skills</span></div>
          <div class="mt-1 flex flex-wrap gap-1">
            {#each skills as skill (skill)}<span class="badge max-w-[200px] truncate text-zinc-300" title={skill}>{skill}</span>{/each}
          </div>
          <p class="mt-1 text-px9 text-zinc-600">Granted on this key. Grants from access groups are not listed here.</p>
        </div>
      {/if}
    </div>
  </section>

  {#if showGuardrails || showLogging}
    <div class="grid gap-3 lg:grid-cols-[repeat(auto-fit,minmax(min(360px,100%),1fr))]">
      {#if showGuardrails}
        <section class="panel p-3 sm:p-4">
          <div class="mb-3">{@render heading(Shield, "Guardrails")}</div>
          {#if guardrails.length}
            <div>
              <p class="filter-label mb-0">On this key</p>
              <div class="mt-1 flex flex-wrap gap-1">
                {#each guardrails as guardrail (guardrail)}<span class="badge text-zinc-300">{guardrail}</span>{/each}
              </div>
            </div>
          {/if}
          {#if policies.length}
            <div class="mt-3">
              <p class="filter-label mb-0">From policies</p>
              <div class="mt-1 flex flex-wrap gap-1">
                {#each policies as policy (policy)}<span class="badge text-zinc-300">{policy}</span>{/each}
              </div>
            </div>
          {/if}
          <p class="mt-3 border-t divider pt-3 text-px9 text-zinc-500">
            {#if metadata.disable_global_guardrails === true}
              <span class="badge text-amber-300">Global guardrails off</span> Proxy-wide guardrails skip this key.
            {:else}
              Global guardrails also run on this key.
            {/if}
          </p>
        </section>
      {/if}
      {#if showLogging}
        <section class="panel p-3 sm:p-4">
          <div class="mb-3">{@render heading(ScrollText, "Logging")}</div>
          {#if integrations.length}
            <div>
              <p class="filter-label mb-0">Integrations</p>
              <ul class="m-0 mt-1 list-none p-0">
                {#each integrations as row, index (index)}
                  <li class="flex flex-wrap items-center gap-x-2 text-px10">
                    <span class="font-medium text-zinc-200">{row.name}</span>
                    <span class="text-zinc-500">{row.type}{row.params ? `, ${row.params} parameters set` : ""}</span>
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
          <p class="mt-3 border-t divider pt-3 text-px9 text-zinc-500">
            {#if disabledCallbacks.length}
              Turned off for this key: <span class="break-words text-zinc-200">{disabledCallbacks.join(", ")}</span>
            {:else}
              No callbacks are turned off for this key.
            {/if}
          </p>
        </section>
      {/if}
    </div>
  {/if}

  <section class="panel p-3 sm:p-4">
    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      {@render heading(Settings, "Other settings")}
      <p class="text-px9 text-zinc-600">Only what is set on this key</p>
    </div>
    {#if hasOtherSettings}
      <div class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-6 gap-y-4">
        {#if tags.length}
          <div class="min-w-0">
            {@render fact("Tags")}
            <div class="mt-1 flex flex-wrap gap-1">{#each tags as tag (tag)}<span class="badge text-zinc-300">{tag}</span>{/each}</div>
          </div>
        {/if}
        {#if allowedRoutes.length}
          <div class="min-w-0">
            {@render fact("Allowed routes")}
            <p class="mt-1 break-words font-mono text-px9 text-zinc-300">{allowedRoutes.join(", ")}</p>
          </div>
        {/if}
        {#if passThroughRoutes.length}
          <div class="min-w-0">
            {@render fact("Pass-through routes")}
            <p class="mt-1 break-words font-mono text-px9 text-zinc-300">{passThroughRoutes.join(", ")}</p>
          </div>
        {/if}
        {#if prompts.length}
          <div class="min-w-0">
            {@render fact("Prompts")}
            <div class="mt-1 flex flex-wrap gap-1">{#each prompts as prompt (prompt)}<span class="badge text-zinc-300">{prompt}</span>{/each}</div>
          </div>
        {/if}
        {#if promptCaching}
          <div class="min-w-0">
            {@render fact("Prompt caching")}
            <p class="mt-1 text-px10 text-zinc-300">On</p>
          </div>
        {/if}
        {#if estimatedTokens !== null}
          <div class="min-w-0">
            {@render fact("Estimated output tokens")}
            <p class="mt-1 text-px10 text-zinc-300">{estimatedTokens.toLocaleString("en-US")} by default</p>
          </div>
        {/if}
        {#if hasRouterSettings}
          <div class="min-w-0">
            {@render fact("Router settings")}
            <p class="mt-1 text-px10 text-zinc-300">{routerFieldCount} fields</p>
            <details class="mt-1">
              <summary class="cursor-pointer text-px9 text-violet-300 hover:text-violet-200">View JSON</summary>
              <pre class="inset-panel mt-1.5 max-h-56 overflow-auto p-2 text-px8 leading-relaxed text-zinc-300">{JSON.stringify(routerSettings, null, 2)}</pre>
            </details>
          </div>
        {/if}
        {#if metadataFieldCount}
          <div class="min-w-0">
            {@render fact("Metadata")}
            <p class="mt-1 text-px10 text-zinc-300">{metadataFieldCount} fields</p>
            <details class="mt-1">
              <summary class="cursor-pointer text-px9 text-violet-300 hover:text-violet-200">View JSON</summary>
              <pre class="inset-panel mt-1.5 max-h-56 overflow-auto p-2 text-px8 leading-relaxed text-zinc-300">{JSON.stringify(displayMetadata, null, 2)}</pre>
            </details>
          </div>
        {/if}
      </div>
      {#if estimatedPerModel.length}
        <div class="table-wrap mt-4 max-w-[560px]">
          <p class="filter-label">Estimated output tokens per model</p>
          <table class="data-table">
            <thead><tr><th>Model</th><th>Tokens</th></tr></thead>
            <tbody>
              {#each estimatedPerModel as [model, tokens] (model)}
                <tr><td class="font-medium text-zinc-300">{model}</td><td class="text-zinc-300">{tokens.toLocaleString("en-US")}</td></tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    {:else}
      <p class="mt-3 text-px10 text-zinc-500">No extra settings on this key.</p>
    {/if}
  </section>

  {#if missing.length}
    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-lg border border-dashed border-zinc-700/70 px-3 py-2.5 text-px9 text-zinc-500" data-testid="key-not-set">
      <span class="font-medium text-zinc-400">Not set on this key</span>
      <span>{missingLabel}</span>
    </div>
  {/if}
</div>

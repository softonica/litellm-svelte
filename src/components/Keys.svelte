<script lang="ts">
  import { untrack } from "svelte";
  import { AlertTriangle, ArrowRight, Clipboard, Gauge, KeyRound, Plus, ShieldCheck } from "@lucide/svelte";
  import type { ConnectionConfig, DashboardData, RangeKey, RequestLog } from "../types";
  import type { NewKeyInput } from "../lib/litellm";
  import { keyStatistics } from "../lib/analytics";
  import { compactNumber, copyText, dateLabel, money, relativeTime } from "../lib/format";
  import CreateKeyModal from "./CreateKeyModal.svelte";
  import EmptyState from "./EmptyState.svelte";
  import FilterPanel from "./FilterPanel.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import HealthDot from "./HealthDot.svelte";
  import Modal from "./Modal.svelte";
  import RangeSelect from "./RangeSelect.svelte";
  import SearchField from "./SearchField.svelte";

  let {
    data,
    logs,
    range,
    onRangeChange,
    // `config` and `onReload` stay in the contract for the key-management flows added in later phases.
    config: _config,
    filters,
    onFiltersChange,
    onOpenKey,
    onCreateKey,
    onOpenBudgets,
    onReload: _onReload,
    onNotify,
  }: {
    data: DashboardData;
    logs: RequestLog[];
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    config: ConnectionConfig;
    filters: { q: string; status: string; env: string };
    onFiltersChange: (patch: Partial<{ q: string; status: string; env: string }>) => void;
    onOpenKey: (id: string) => void;
    onCreateKey: (input: NewKeyInput) => Promise<string | undefined>;
    onOpenBudgets: (id?: string) => void;
    onReload: () => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  let createOpen = $state(false);
  let createdSecret = $state<string | null>(null);
  let secretTitle = $state("Virtual key created");
  let searchDraft = $state(untrack(() => filters.q));
  let appliedQ = untrack(() => filters.q);

  // Filters live in the URL: the select values come from `filters`, the search box keeps a
  // local draft so typing stays responsive and is pushed to the URL once it differs.
  $effect(() => {
    if (filters.q === appliedQ) return;
    appliedQ = filters.q;
    searchDraft = filters.q;
  });
  $effect(() => {
    if (searchDraft === appliedQ) return;
    onFiltersChange({ q: searchDraft });
  });

  const keys = $derived(keyStatistics(data.keys, logs, false));
  const filtered = $derived(
    keys.filter((key) => {
      if (filters.status !== "all" && key.status !== filters.status) return false;
      if (filters.env !== "all" && key.environment !== filters.env) return false;
      const query = filters.q.toLowerCase();
      return !query || `${key.alias} ${key.team} ${key.project} ${key.userId} ${key.id}`.toLowerCase().includes(query);
    }),
  );
  const activeKeyFilters = $derived([filters.status !== "all", filters.env !== "all"].filter(Boolean).length);
  const clearKeyFilters = () => onFiltersChange({ status: "all", env: "all" });
  const active = $derived(keys.filter((key) => key.status === "active").length);
  const spend = $derived(keys.reduce((sum, key) => sum + key.spend, 0));
  const atRisk = $derived(keys.filter((key) => key.budget > 0 && key.spend / key.budget >= 0.8).length);
  const unrestricted = $derived(keys.filter((key) => !key.models.length).length);
  const modelNames = $derived(data.models.map((model) => model.name));
  const projectNames = $derived([...new Set(logs.map((log) => log.project))]);

  const summaryCards = $derived([
    { label: "Virtual keys", value: keys.length.toLocaleString(), hint: `${active} active credentials`, icon: KeyRound },
    { label: "Reported spend", value: money(spend, true), hint: "Across listed keys", icon: Gauge },
    { label: "Budget alerts", value: atRisk.toLocaleString(), hint: "At or above 80% used", icon: AlertTriangle },
    { label: "Access scope", value: `${unrestricted} unrestricted`, hint: "Keys with all models", icon: ShieldCheck },
  ]);

  const copy = async (value: string, message: string) => { if (await copyText(value)) onNotify(message, "success"); };
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <section class="stagger-in mb-2.5 grid grid-cols-2 gap-2.5 sm:mb-3 sm:gap-3 lg:grid-cols-4">
    {#each summaryCards as item, index (item.label)}
      {const Icon = $derived(item.icon)}
      <div class="panel p-3 sm:p-4" style={`--stagger:${index}`}>
        <div class="flex items-center justify-between gap-2">
          <p class="flex min-w-0 items-center gap-1.5 text-px9 text-zinc-500">
            <span class="truncate">{item.label}</span>
            <InfoTooltip text={item.hint} />
          </p>
          <Icon size={12} class="flex-none text-zinc-600" />
        </div>
        <p class="tabular mt-2 text-px15 font-medium tracking-tight text-zinc-100 sm:text-px17">{item.value}</p>
      </div>
    {/each}
  </section>

  <section class="stagger-in panel overflow-hidden" style="--stagger:1">
    <div class="flex flex-col gap-2 border-b divider p-2.5 sm:p-3 md:flex-row md:items-center">
      <SearchField bind:value={searchDraft} placeholder="Search alias, team, user or key ID…" class="flex-1 md:max-w-sm" />
      <div class="flex flex-wrap items-center gap-2 md:ml-auto">
        <InfoTooltip text="Click a row to open the key detail and every action for it." />
        <RangeSelect {range} {onRangeChange} widthClass="w-[140px]" />
        <button class="btn btn-primary h-8 text-px10" onclick={() => (createOpen = true)}><Plus size={12} />Create virtual key</button>
      </div>
    </div>
    <FilterPanel activeCount={activeKeyFilters} onReset={clearKeyFilters}>
      <label class="block">
        <span class="filter-label">Status</span>
        <select class="select h-8 text-px10" value={filters.status} onchange={(event) => onFiltersChange({ status: event.currentTarget.value })}>
          <option value="all">All statuses</option><option value="active">Active</option><option value="blocked">Blocked</option><option value="revoked">Revoked</option>
        </select>
      </label>
      <label class="block">
        <span class="filter-label">Environment</span>
        <select class="select h-8 text-px10" value={filters.env} onchange={(event) => onFiltersChange({ env: event.currentTarget.value })}>
          <option value="all">All environments</option><option value="Production">Production</option><option value="Staging">Staging</option>
        </select>
      </label>
    </FilterPanel>
    {#if filtered.length}
      <div class="table-wrap">
        <table class="data-table min-w-[1080px]">
          <thead>
            <tr><th>Key alias</th><th>Project / team</th><th>Model access</th><th>Spend / budget</th><th>Rate limits</th><th>Last used</th><th>Status</th></tr>
          </thead>
          <tbody>
            {#each filtered as key (key.id)}
              {const used = $derived(key.budget ? Math.min(100, (key.spend / key.budget) * 100) : 0)}
              <tr
                role="link"
                tabindex="0"
                aria-label={`Open key ${key.alias}`}
                class="cursor-pointer"
                onclick={() => onOpenKey(key.id)}
                onkeydown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onOpenKey(key.id);
                }}
              >
                <td>
                  <div class="flex items-center gap-2.5">
                    <span class="grid h-7 w-7 place-items-center rounded-md bg-violet-400/[.08] text-violet-300"><KeyRound size={12} /></span>
                    <div>
                      <p class="text-px105 font-medium text-zinc-200">{key.alias}</p>
                      {#if key.keyName}<p class="font-mono text-px8 text-zinc-600">{key.keyName}</p>{/if}
                    </div>
                  </div>
                </td>
                <td><p class="text-px10 text-zinc-300">{key.project}</p><p class="text-px8 text-zinc-600">{key.team} · {key.environment}</p></td>
                <td>
                  {#if key.models.length}
                    <div class="flex max-w-[190px] flex-wrap gap-1">
                      {#each key.models.slice(0, 2) as model (model)}<span class="badge max-w-[110px] truncate">{model}</span>{/each}
                      {#if key.models.length > 2}<span class="text-px9 text-zinc-500">+{key.models.length - 2}</span>{/if}
                    </div>
                  {:else}
                    <span class="badge text-amber-300">All models</span>
                  {/if}
                </td>
                <td>
                  <div class="w-32">
                    <div class="flex justify-between text-px9"><span class="text-zinc-300">{money(key.spend, true)}</span><span class="text-zinc-600">{key.budget ? money(key.budget) : "No limit"}</span></div>
                    {#if key.budget > 0}
                      <div class="progress-track mt-1.5"><div class={`progress-fill ${used >= 90 ? "bg-red-400" : used >= 80 ? "bg-amber-400" : ""}`} style={`width:${used}%`}></div></div>
                    {/if}
                  </div>
                </td>
                <td><p class="text-px9 text-zinc-400">{key.rpm ? `${key.rpm.toLocaleString()} RPM` : "No RPM limit"}</p><p class="text-px8 text-zinc-600">{key.tpm ? `${compactNumber(key.tpm, 1)} TPM` : "No TPM limit"}</p></td>
                <td><p class="text-px10 text-zinc-400">{relativeTime(key.lastUsed)}</p><p class="text-px8 text-zinc-600">Created {dateLabel(key.createdAt)}</p></td>
                <td><span class={`badge ${key.status === "active" ? "text-emerald-300" : key.status === "blocked" ? "text-amber-300" : "text-red-300"}`}><HealthDot status={key.status === "revoked" ? "unhealthy" : key.status} />{key.status}</span></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={KeyRound} title="No virtual keys found" description="Your role may not be allowed to list keys, or no key matches the current filters.">
        <button class="btn btn-primary btn-sm" onclick={() => (createOpen = true)}><Plus size={11} />Create key</button>
      </EmptyState>
    {/if}
    <div class="flex items-center justify-between border-t divider px-4 py-2.5 text-px9 text-zinc-600">
      <span>{data.keyTotal && data.keyTotal > keys.length ? `${filtered.length} visible · ${keys.length} of ${data.keyTotal} keys loaded` : `${filtered.length} of ${keys.length} keys`} · secrets are never retrievable after creation</span>
      <button class="flex items-center gap-1 text-zinc-400 hover:text-violet-300" onclick={() => onOpenBudgets()}>Manage budgets <ArrowRight size={9} /></button>
    </div>
  </section>

  <CreateKeyModal open={createOpen} onClose={() => (createOpen = false)} models={modelNames} projects={projectNames} teams={data.teams} users={data.users} onCreate={onCreateKey} onCreated={(secret) => { secretTitle = "Virtual key created"; createdSecret = secret; }} />

  <Modal open={Boolean(createdSecret)} onClose={() => (createdSecret = null)} title={secretTitle} description="Copy this secret now. LiteLLM only stores its hash and it cannot be shown again.">
    <div class="p-4 sm:p-5">
      <div class="rounded-lg border border-emerald-400/15 bg-emerald-400/[.035] p-3">
        <p class="mb-2 text-px9 font-medium text-emerald-300">New API secret</p>
        <code class="block break-all rounded-md bg-black/30 p-3 font-mono text-px10 text-zinc-200">{createdSecret}</code>
      </div>
      <button class="btn btn-primary mt-3 w-full" onclick={() => createdSecret && copy(createdSecret, "API secret copied")}><Clipboard size={12} />Copy API secret</button>
      <p class="muted mt-3 text-px9 leading-relaxed">Store it in a secret manager. Do not expose this value in client-side application code or commit it to source control.</p>
    </div>
  </Modal>
</div>

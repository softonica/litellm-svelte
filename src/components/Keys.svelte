<script lang="ts">
  import {
    AlertTriangle, ArrowRight, Clipboard, Copy, Gauge, KeyRound, Lock, Pencil, Plus,
    RefreshCw, ShieldCheck, Trash2, Unlock,
  } from "@lucide/svelte";
  import type { ApiKey, ConnectionConfig, DashboardData, RequestLog } from "../types";
  import type { KeyLimitsInput, NewKeyInput } from "../lib/litellm";
  import { blockKey, regenerateKey, resetKeySpend, unblockKey } from "../lib/litellm";
  import { keyStatistics } from "../lib/analytics";
  import { compactNumber, copyText, dateLabel, money, relativeTime } from "../lib/format";
  import CreateKeyModal from "./CreateKeyModal.svelte";
  import EditLimitsModal from "./EditLimitsModal.svelte";
  import EmptyState from "./EmptyState.svelte";
  import FilterPanel from "./FilterPanel.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import HealthDot from "./HealthDot.svelte";
  import Modal from "./Modal.svelte";
  import RangeSelect from "./RangeSelect.svelte";
  import SearchField from "./SearchField.svelte";
  import type { RangeKey } from "../types";

  let {
    data,
    logs,
    range,
    onRangeChange,
    config,
    onCreateKey,
    onRevokeKey,
    onUpdateKey,
    onOpenBudgets,
    onReload,
    onNotify,
  }: {
    data: DashboardData;
    logs: RequestLog[];
    range: RangeKey;
    onRangeChange: (range: RangeKey) => void;
    config: ConnectionConfig;
    onCreateKey: (input: NewKeyInput) => Promise<string | undefined>;
    onRevokeKey: (id: string) => Promise<void>;
    onUpdateKey: (id: string, limit: KeyLimitsInput) => Promise<void>;
    onOpenBudgets: (id?: string) => void;
    onReload: () => Promise<void>;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  let search = $state("");
  let status = $state("all");
  let environment = $state("all");
  let createOpen = $state(false);
  let createdSecret = $state<string | null>(null);
  let secretTitle = $state("Virtual key created");
  let revokeTarget = $state<ApiKey | null>(null);
  let editKey = $state<ApiKey | null>(null);
  let revoking = $state(false);
  let actionError = $state("");
  let busyKey = $state<string | null>(null);

  const keys = $derived(keyStatistics(data.keys, logs, false));
  const filtered = $derived(
    keys.filter((key) => {
      if (status !== "all" && key.status !== status) return false;
      if (environment !== "all" && key.environment !== environment) return false;
      const query = search.toLowerCase();
      return !query || `${key.alias} ${key.team} ${key.project} ${key.userId} ${key.id}`.toLowerCase().includes(query);
    }),
  );
  const activeKeyFilters = $derived([status !== "all", environment !== "all"].filter(Boolean).length);
  const clearKeyFilters = () => { status = "all"; environment = "all"; };
  const active = $derived(keys.filter((key) => key.status === "active").length);
  const spend = $derived(keys.reduce((sum, key) => sum + key.spend, 0));
  const atRisk = $derived(keys.filter((key) => key.budget > 0 && key.spend / key.budget >= 0.8).length);
  const unrestricted = $derived(keys.filter((key) => !key.models.length).length);
  const modelNames = $derived(data.models.map((model) => model.name));
  const projectNames = $derived([...new Set(data.logs.map((log) => log.project))]);

  const summaryCards = $derived([
    { label: "Virtual keys", value: keys.length.toLocaleString(), hint: `${active} active credentials`, icon: KeyRound },
    { label: "Reported spend", value: money(spend, true), hint: "Across listed keys", icon: Gauge },
    { label: "Budget alerts", value: atRisk.toLocaleString(), hint: "At or above 80% used", icon: AlertTriangle },
    { label: "Access scope", value: `${unrestricted} unrestricted`, hint: "Keys with all models", icon: ShieldCheck },
  ]);

  const revoke = async () => {
    if (!revokeTarget) return;
    revoking = true;
    actionError = "";
    try {
      await onRevokeKey(revokeTarget.id);
      revokeTarget = null;
    } catch (error) {
      actionError = error instanceof Error ? error.message : "Unable to revoke key";
    } finally {
      revoking = false;
    }
  };

  const toggleBlock = async (key: ApiKey) => {
    busyKey = key.id;
    try {
      if (key.status === "blocked") await unblockKey(config, key.id);
      else await blockKey(config, key.id);
      onNotify(key.status === "blocked" ? "Key unblocked on LiteLLM" : "Key blocked on LiteLLM", "success");
      await onReload();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Key action failed", "error");
    } finally {
      busyKey = null;
    }
  };

  const regenerate = async (key: ApiKey) => {
    busyKey = key.id;
    try {
      const result = await regenerateKey(config, key.id);
      const body = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
      const secret = [body.key, body.new_key, body.token].find((value): value is string => typeof value === "string" && value.length > 0);
      secretTitle = "Key regenerated";
      if (secret) createdSecret = secret;
      else onNotify("Key regenerated on LiteLLM", "success");
      await onReload();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Key regeneration failed", "error");
    } finally {
      busyKey = null;
    }
  };

  const resetSpend = async (key: ApiKey) => {
    busyKey = key.id;
    try {
      await resetKeySpend(config, key.id, 0);
      onNotify("Key spend reset to 0", "success");
      await onReload();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Reset spend failed", "error");
    } finally {
      busyKey = null;
    }
  };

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
      <SearchField bind:value={search} placeholder="Search alias, team, user or key ID…" class="flex-1 md:max-w-sm" />
      <div class="flex flex-wrap items-center gap-2 md:ml-auto">
        <InfoTooltip text="Management operations dikirim langsung ke LiteLLM (/key/*)." />
        <RangeSelect {range} {onRangeChange} widthClass="w-[140px]" />
        <button class="btn btn-primary h-8 text-px10" onclick={() => (createOpen = true)}><Plus size={12} />Create virtual key</button>
      </div>
    </div>
    <FilterPanel activeCount={activeKeyFilters} onReset={clearKeyFilters}>
      <label class="block">
        <span class="filter-label">Status</span>
        <select class="select h-8 text-px10" bind:value={status}>
          <option value="all">All statuses</option><option value="active">Active</option><option value="blocked">Blocked</option><option value="revoked">Revoked</option>
        </select>
      </label>
      <label class="block">
        <span class="filter-label">Environment</span>
        <select class="select h-8 text-px10" bind:value={environment}>
          <option value="all">All environments</option><option>Production</option><option>Staging</option>
        </select>
      </label>
    </FilterPanel>
    {#if filtered.length}
      <div class="table-wrap">
        <table class="data-table min-w-[1180px]">
          <thead>
            <tr><th>Key alias</th><th>Project / team</th><th>Model access</th><th>Spend / budget</th><th>Rate limits</th><th>Last used</th><th>Status</th><th class="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {#each filtered as key (key.id)}
              {const used = $derived(key.budget ? Math.min(100, (key.spend / key.budget) * 100) : 0)}
              <tr>
                <td>
                  <div class="flex items-center gap-2.5">
                    <span class="grid h-7 w-7 place-items-center rounded-md bg-violet-400/[.08] text-violet-300"><KeyRound size={12} /></span>
                    <div>
                      <p class="text-px105 font-medium text-zinc-200">{key.alias}</p>
                      <button onclick={() => copy(key.id, "Key ID copied")} class="flex items-center gap-1 font-mono text-px8 text-zinc-600 hover:text-zinc-300">{key.prefix}<Copy size={8} /></button>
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
                <td>
                  <div class="flex justify-end gap-1">
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Edit budget and rate limits" onclick={() => (editKey = key)} aria-label={`Edit ${key.alias}`} disabled={busyKey === key.id}><Pencil size={11} /></button>
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title={key.status === "blocked" ? "Unblock key" : "Block key"} onclick={() => toggleBlock(key)} aria-label={`${key.status === "blocked" ? "Unblock" : "Block"} ${key.alias}`} disabled={busyKey === key.id || key.status === "revoked"}>
                      {#if key.status === "blocked"}<Unlock size={11} />{:else}<Lock size={11} />{/if}
                    </button>
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Regenerate key" onclick={() => regenerate(key)} aria-label={`Regenerate ${key.alias}`} disabled={busyKey === key.id || key.status === "revoked"}><RefreshCw size={11} /></button>
                    <button class="btn btn-icon btn-sm border-transparent bg-transparent" title="Reset spend to 0" onclick={() => resetSpend(key)} aria-label={`Reset spend ${key.alias}`} disabled={busyKey === key.id}><Gauge size={11} /></button>
                    <button class="btn btn-icon btn-sm btn-danger border-transparent bg-transparent" title="Revoke key" disabled={key.status === "revoked"} onclick={() => { actionError = ""; revokeTarget = key; }} aria-label={`Revoke ${key.alias}`}><Trash2 size={11} /></button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <EmptyState icon={KeyRound} title="No virtual keys found" description="Role kamu mungkin tidak punya akses list keys, atau tidak ada key yang cocok dengan filter.">
        <button class="btn btn-primary btn-sm" onclick={() => (createOpen = true)}><Plus size={11} />Create key</button>
      </EmptyState>
    {/if}
    <div class="flex items-center justify-between border-t divider px-4 py-2.5 text-px9 text-zinc-600">
      <span>{data.keyTotal && data.keyTotal > keys.length ? `${filtered.length} visible · ${keys.length} of ${data.keyTotal} keys loaded` : `${filtered.length} of ${keys.length} keys`} · secrets are never retrievable after creation</span>
      <button class="flex items-center gap-1 text-zinc-400 hover:text-violet-300" onclick={() => onOpenBudgets()}>Manage budgets <ArrowRight size={9} /></button>
    </div>
  </section>

  <CreateKeyModal open={createOpen} onClose={() => (createOpen = false)} models={modelNames} projects={projectNames} teams={data.teams} users={data.users} onCreate={onCreateKey} onCreated={(secret) => { secretTitle = "Virtual key created"; createdSecret = secret; }} />

  <EditLimitsModal keyItem={editKey} source="live" onClose={() => (editKey = null)} onSave={onUpdateKey} />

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

  <Modal open={Boolean(revokeTarget)} onClose={() => !revoking && (revokeTarget = null)} title="Revoke virtual key?" description="Applications using this credential will immediately lose access after proxy caches expire." width="max-w-md">
    <div class="p-4 sm:p-5">
      <div class="inset-panel p-3">
        <p class="text-px11 font-medium text-zinc-200">{revokeTarget?.alias}</p>
        <p class="mt-1 font-mono text-px9 text-zinc-600">{revokeTarget?.prefix}</p>
      </div>
      {#if actionError}<p class="mt-3 rounded-md bg-red-400/[.06] p-2 text-px10 text-red-300">{actionError}</p>{/if}
      <p class="muted mt-3 text-px10 leading-relaxed">This action cannot be undone. Spend logs remain available for auditing.</p>
      <div class="mt-4 flex flex-col-reverse gap-2 sm:mt-5 sm:flex-row sm:justify-end">
        <button class="btn" onclick={() => (revokeTarget = null)} disabled={revoking}>Cancel</button>
        <button class="btn btn-danger" onclick={revoke} disabled={revoking}><Trash2 size={12} />{revoking ? "Revoking…" : "Revoke key"}</button>
      </div>
    </div>
  </Modal>
</div>

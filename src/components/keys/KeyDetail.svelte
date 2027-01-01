<script lang="ts">
  import { ArrowLeft, CircleExclamationPoint, KeyRound, RefreshCw } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { ApiKey, ConnectionConfig, DashboardData, KeyRecord, User } from "../../types";
  import { reload, updateKey } from "#lib/app.svelte.ts";
  import { appliedBudgets, keyStatus } from "../../lib/analytics";
  import {
    apiKeyFromRecord,
    blockKey,
    deleteVirtualKeys,
    fetchKeyInfo,
    fetchUserInfo,
    LiteLLMError,
    resetKeySpend,
    unblockKey,
    withKeyIdentifier,
    type UserInfo,
  } from "../../lib/litellm";
  import { copyText, middleTruncate } from "../../lib/format";
  import type { KeyTab } from "../../lib/keyUrl";
  import EmptyState from "../EmptyState.svelte";
  import KeyActionModal from "./KeyActionModal.svelte";
  import RegenerateKeyModal from "./RegenerateKeyModal.svelte";
  import KeyDetailHeader from "./KeyDetailHeader.svelte";
  import KeyActivityTab from "./KeyActivityTab.svelte";
  import KeyOverviewTab from "./KeyOverviewTab.svelte";
  import KeySettingsTab from "./KeySettingsTab.svelte";

  let {
    token,
    tab,
    data,
    config,
    canEdit = true,
    canDelete = true,
    onBack,
    onTabChange,
    onTokenChange,
    onNotify,
  }: {
    token: string;
    tab: KeyTab;
    data: DashboardData;
    config: ConnectionConfig;
    canEdit?: boolean;
    canDelete?: boolean;
    onBack: () => void;
    onTabChange: (tab: KeyTab) => void;
    /** Regenerate rewrites `?key=` in a later phase. */
    onTokenChange: (token: string) => void;
    onNotify: (message: string, tone?: "default" | "success" | "error") => void;
  } = $props();

  const tabs: { id: KeyTab; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "activity", label: "Activity" },
    { id: "settings", label: "Settings" },
  ];
  const uid = $props.id();

  /** Copy shown when the proxy has no key for the token in the URL. */
  const notFoundCopy = (value: string): string =>
    `LiteLLM returned no key for token ${middleTruncate(value)}. It may have been deleted, regenerated, or belong to a different account.`;
  const unsavedNotice = "You have unsaved changes to this key. Leave the key and discard them?";

  let record = $state<KeyRecord | null>(null);
  let loading = $state(false);
  let notFound = $state(false);
  let loadError = $state("");
  /** Token whose record has been resolved (from the list or `/key/info`), so it is fetched once. */
  let resolvedToken = $state<string | null>(null);
  /** Token the current `record` belongs to; a record from another token is never rendered. */
  let recordToken = $state<string | null>(null);
  let ownerInfo = $state<UserInfo | null>(null);
  let ownerLookup = $state<string | null>(null);
  /** The Settings tab's unsaved form state; the Escape guard and the Back button share it. */
  let editsDirty = $state(false);
  /** The header's action menu is open, so Escape closes it instead of leaving the key. */
  let headerMenuOpen = $state(false);
  /** Inline failures, each scoped to the token it was raised for; the header stays mounted. */
  let loadBanner = $state<{ token: string; message: string } | null>(null);
  let refreshBanner = $state<{ token: string; message: string } | null>(null);

  /** Guards against a stale record flashing under a new token while `/key/info` is in flight. */
  const currentRecord = $derived(recordToken === token ? record : null);
  const listKey = $derived(data.keys.find((item) => item.id === token || item.raw?.token === token) ?? null);
  const keyItem = $derived<ApiKey | null>(listKey ?? (currentRecord ? apiKeyFromRecord(currentRecord) : null));
  const team = $derived(currentRecord?.team_id ? data.teams.find((item) => item.id === currentRecord?.team_id) : undefined);
  const listedUser = $derived(currentRecord?.user_id ? data.users.find((item) => item.id === currentRecord?.user_id) : undefined);
  const owner = $derived(
    listedUser
      ? { id: listedUser.id, alias: listedUser.alias, email: listedUser.email }
      : ownerInfo
        ? { id: ownerInfo.userId, alias: ownerInfo.alias || ownerInfo.email || ownerInfo.userId, email: ownerInfo.email }
        : undefined,
  );
  /** A listed user carries its budget row; a deep-linked owner is adapted from `/v2/user/info`. */
  const user = $derived<User | undefined>(listedUser ?? (ownerInfo
    ? {
        id: ownerInfo.userId,
        alias: ownerInfo.alias || ownerInfo.userId,
        email: ownerInfo.email,
        role: "internal_user",
        spend: ownerInfo.spend,
        maxBudget: ownerInfo.maxBudget,
        teams: [],
        models: [],
        rpm: 0,
        tpm: 0,
        blocked: false,
        createdAt: "",
        raw: {},
      }
    : undefined));
  const budgets = $derived(keyItem ? appliedBudgets({ key: keyItem, record: currentRecord ?? undefined, team, user }) : []);
  const status = $derived(currentRecord ? keyStatus(currentRecord, budgets) : "active");

  /**
   * The failure panel for the token in the URL. A failure only describes the token
   * it was resolved for, so a late response never paints a different key; a token
   * that resolved with no record at all means the key is gone.
   */
  const failure = $derived.by((): { title: string; description: string } | null => {
    if (resolvedToken !== token) return null;
    if (notFound) return { title: "Key not found", description: notFoundCopy(token) };
    if (loadError) return { title: "Unable to load key", description: loadError };
    return loading ? null : { title: "Key not found", description: notFoundCopy(token) };
  });
  /** The form owns unsaved edits only while Settings is mounted; leaving the tab drops them. */
  const formDirty = $derived(tab === "settings" && editsDirty);
  /** The header owns the action menu; without it there is no menu for Escape to close. */
  const headerMounted = $derived(Boolean(keyItem && currentRecord));
  /** A banner only describes the key it was raised for; a refetch failure wins over a stale reload. */
  const bannerError = $derived(
    (loadBanner?.token === token ? loadBanner.message : "")
    || (refreshBanner?.token === token ? refreshBanner.message : ""),
  );

  /** Stores a record together with the token it belongs to, so the two never drift apart. */
  function setRecord(next: KeyRecord | null, owner: string): void {
    record = next;
    recordToken = owner;
  }

  /** Optimistic patch for the current token's record; the reload that follows confirms it. */
  function mergeRecord(patch: Partial<KeyRecord>): void {
    if (!record || recordToken !== token) return;
    record = { ...record, ...patch };
  }

  /**
   * Fetch the record for one token. A failure for a key that is already on screen
   * only raises the inline banner: the header and the last good data stay mounted.
   */
  async function load(target: string): Promise<void> {
    loading = true;
    notFound = false;
    loadError = "";
    if (loadBanner?.token === target) loadBanner = null;
    try {
      const result = await fetchKeyInfo(config, target);
      if (target !== token) return;
      // `/key/info` omits `token`/`token_id`; carry the URL token so the header, the
      // edit patch, the key actions and regenerate all address this key.
      setRecord(withKeyIdentifier(result.info, target), target);
      resolvedToken = target;
    } catch (error) {
      if (target !== token) return;
      resolvedToken = target;
      const message = error instanceof Error ? error.message : "Unable to load key";
      const gone = error instanceof LiteLLMError && error.status === 404;
      if (gone || !record || recordToken !== target) {
        setRecord(null, target);
        if (gone) notFound = true;
        else loadError = message;
      } else {
        loadBanner = { token: target, message };
      }
    } finally {
      if (target === token) loading = false;
    }
  }

  /**
   * `reload()` does not throw: it records the failure in `partialErrors` and keeps the
   * data it already had. Read that entry so the detail explains the stale numbers
   * inline instead of unmounting or relying on a toast that is already gone.
   */
  async function refreshData(): Promise<void> {
    const current = token;
    await reload();
    const entry = data.partialErrors.find((item) => item.startsWith("Auto refresh:"));
    refreshBanner = entry ? { token: current, message: entry.slice("Auto refresh:".length).trim() } : null;
  }

  // The list already carries the key; only a deep link to a key outside the loaded page needs `/key/info`.
  $effect(() => {
    const current = token;
    if (listKey) {
      resolvedToken = current;
      loading = false;
      notFound = false;
      loadError = "";
      // The list now carries a good record for this token, so a stale fetch failure is moot.
      // Read untracked: this clear must fire when the list resolves the token, not re-run the
      // effect on every banner change (a failed manual Retry would then never stay visible).
      untrack(() => {
        if (loadBanner?.token === current) loadBanner = null;
      });
      setRecord(listKey.raw, current);
      return;
    }
    // A different token is loading: keep the previous record unrendered until this one resolves.
    if (resolvedToken === current) return;
    void load(current);
  });

  // Owner name and inherited user budget; one lookup per user id, the list wins when it has the row.
  $effect(() => {
    const userId = currentRecord?.user_id ? String(currentRecord.user_id).trim() : "";
    if (!userId) {
      ownerInfo = null;
      ownerLookup = null;
      return;
    }
    if (data.users.some((item) => item.id === userId)) {
      ownerInfo = null;
      return;
    }
    if (ownerLookup === userId) return;
    ownerLookup = userId;
    // No cleanup flag: setting `ownerLookup` re-runs this effect, so the guard is the id itself.
    void fetchUserInfo(config, userId)
      .then((info) => { if (ownerLookup === userId) ownerInfo = info; })
      .catch(() => { if (ownerLookup === userId) ownerInfo = null; });
  });

  /** One Retry for both failure paths: refetch this key and refresh the dashboard data. */
  const retry = (): void => {
    void (async () => {
      await load(token);
      await refreshData();
    })();
  };
  const copy = async (value: string, label: string) => {
    if (await copyText(value)) onNotify(label, "success");
  };

  /** Stable setter for the header's menu state, so its report effect does not re-run per render. */
  const reportMenu = (open: boolean): void => {
    headerMenuOpen = open;
  };

  /** Unsaved edits are confirmed away, so Escape and the header's Back never lose them silently. */
  function leave(): void {
    if (formDirty && !window.confirm(unsavedNotice)) return;
    onBack();
  }

  /** Leaving Settings drops the unsaved form, so a stale dirty flag cannot block the leave guard. */
  function changeTab(next: KeyTab): void {
    if (next !== "settings") editsDirty = false;
    onTabChange(next);
  }

  function focusTab(id: KeyTab): void {
    document.getElementById(`${uid}-tab-${id}`)?.focus({ preventScroll: true });
  }

  /** Arrow/Home/End move between tabs and keep focus on the newly selected tab button. */
  function onTabKeydown(event: KeyboardEvent, index: number): void {
    const last = tabs.length - 1;
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const next = event.key === "Home"
      ? 0
      : event.key === "End"
        ? last
        : step === 0
          ? -1
          : (index + step + tabs.length) % tabs.length;
    if (next < 0) return;
    event.preventDefault();
    const target = tabs[next];
    changeTab(target.id);
    focusTab(target.id);
  }

  type KeyAction = "block" | "unblock" | "reset" | "delete";
  /** Which confirmation dialog is open; `null` means none. */
  let action = $state<KeyAction | null>(null);
  let actionBusy = $state(false);
  let actionError = $state("");
  let regenerateOpen = $state(false);
  /** Snapshot of the record at open time, so a reload cannot blank the dialog mid-flight. */
  let regenerateRecord = $state<KeyRecord | null>(null);
  /** Regenerate timestamp from this session only, passed to Settings and never persisted. */
  let lastRegeneratedAt = $state<string | null>(null);

  $effect(() => {
    // A dialog or the header's action menu owns Escape while either is open; the shell only
    // leaves when nothing is stacked. The menu flag comes from the header itself, so Escape
    // closes the menu instead of also navigating away (the header also stops propagation).
    const dialogOpen = regenerateOpen || Boolean(action);
    const menuOpen = headerMenuOpen;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (dialogOpen || menuOpen) return;
      leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The header reports its menu; clear the flag when the header itself is gone, so a menu
  // that closed by unmounting can never leave Escape permanently ignored.
  $effect(() => {
    if (!headerMounted) headerMenuOpen = false;
  });

  const blocked = $derived(currentRecord?.blocked === true || status === "blocked");

  const actionCopy = $derived.by((): { title: string; description: string; confirmLabel: string; tone: "default" | "danger" } => {
    // A key can have a display name and no alias, so name it rather than saying "this key".
    const name = keyItem?.alias || keyItem?.keyName || "this key";
    if (action === "block") {
      return {
        title: "Block this key?",
        description: `Requests made with ${name} will be rejected until you unblock it. The key itself is kept.`,
        confirmLabel: "Block key",
        tone: "default",
      };
    }
    if (action === "unblock") {
      return {
        title: "Unblock this key?",
        description: `Requests made with ${name} will be accepted again as soon as the proxy acknowledges the change.`,
        confirmLabel: "Unblock key",
        tone: "default",
      };
    }
    if (action === "reset") {
      return {
        title: "Reset key spend?",
        description: "Sets the recorded spend for this key back to $0 so its budget meter starts fresh. Spend in the logs is not deleted.",
        confirmLabel: "Reset spend",
        tone: "danger",
      };
    }
    if (action === "delete") {
      return {
        title: "Delete this key?",
        description: `Permanently removes ${name} from the proxy. Every client still using it will fail, and this cannot be undone.`,
        confirmLabel: "Delete key",
        tone: "danger",
      };
    }
    return { title: "", description: "", confirmLabel: "", tone: "default" };
  });

  function openAction(next: KeyAction): void {
    action = next;
    actionError = "";
    actionBusy = false;
  }

  function closeAction(): void {
    if (actionBusy) return;
    action = null;
    actionError = "";
  }

  function openRegenerate(): void {
    if (!currentRecord) return;
    regenerateRecord = currentRecord;
    regenerateOpen = true;
  }

  function closeRegenerate(): void {
    regenerateOpen = false;
    regenerateRecord = null;
  }

  /**
   * Block/unblock/reset/delete all confirm first and share the same modal error surface.
   * Success writes the change into local state and then refreshes the dashboard data.
   */
  async function runAction(): Promise<void> {
    const target = keyItem;
    const kind = action;
    if (!target || !kind) return;
    actionBusy = true;
    actionError = "";
    try {
      if (kind === "block") {
        await blockKey(config, target.id);
        mergeRecord({ blocked: true });
        onNotify("Key blocked", "success");
      } else if (kind === "unblock") {
        await unblockKey(config, target.id);
        mergeRecord({ blocked: false });
        onNotify("Key unblocked", "success");
      } else if (kind === "reset") {
        await resetKeySpend(config, target.id, 0);
        mergeRecord({ spend: 0 });
        onNotify("Key spend reset", "success");
      } else {
        await deleteVirtualKeys(config, [target.id]);
        onNotify("Key deleted", "success");
        action = null;
        onBack();
        await refreshData();
        return;
      }
      action = null;
      await refreshData();
    } catch (error) {
      // The backend message stays verbatim inside the dialog; the dialog stays open for a retry.
      actionError = error instanceof Error ? error.message : "Unable to update key";
    } finally {
      actionBusy = false;
    }
  }

  /**
   * Regenerate keeps the one-time secret inside `RegenerateKeyModal`; the shell only
   * follows a new token id and refreshes. When the id is unchanged the record is
   * refetched directly, so a new expiry appears without waiting for the list reload.
   */
  function handleRegenerated(result: { secret: string | null; tokenId: string | null }): void {
    const current = token;
    lastRegeneratedAt = new Date().toISOString();
    onNotify("Key regenerated", "success");
    if (result.tokenId && result.tokenId !== current) onTokenChange(result.tokenId);
    void (async () => {
      await refreshData();
      // The key id did not change: refetch this record so a new expiry shows up immediately.
      if (!result.tokenId || result.tokenId === current) await load(current);
    })();
  }

  /**
   * Saves through `/key/update` and merges the proxy's record into local state, so
   * Overview and Settings show the change before the reload finishes. A rejected
   * update is rethrown for the form's inline error.
   */
  const saveEdits = async (patch: Record<string, unknown>): Promise<void> => {
    if (!keyItem) return;
    const response = await updateKey(keyItem.id, patch);
    mergeRecord(response);
  };
</script>

{#if keyItem && currentRecord}
  <KeyDetailHeader
    {keyItem}
    {status}
    {owner}
    {canEdit}
    {canDelete}
    onBack={leave}
    onCopy={copy}
    onRegenerate={openRegenerate}
    onToggleBlock={() => openAction(blocked ? "unblock" : "block")}
    onResetSpend={() => openAction("reset")}
    onDelete={() => openAction("delete")}
    onMenuOpenChange={reportMenu}
  />

  <div class="mx-auto max-w-[1500px] px-2.5 pb-4 sm:px-4 lg:px-5">
    {#if bannerError}
      <div class="mb-2.5 flex flex-wrap items-start gap-2 rounded-md border border-amber-400/25 bg-amber-400/[.06] px-2.5 py-2 text-px10 leading-relaxed text-amber-200" role="alert">
        <span class="mt-0.5 flex-none"><CircleExclamationPoint size={12} /></span>
        <span class="min-w-0 flex-1 break-words"><span class="font-medium">Could not refresh this key.</span> {bannerError}</span>
        <button type="button" class="btn btn-sm" onclick={retry}><RefreshCw size={11} />Retry</button>
      </div>
    {/if}
    <div class="tabs-scroll gap-1 border-b divider pb-2" role="tablist" aria-label="Key detail sections">
      {#each tabs as item, index (item.id)}
        <button
          type="button"
          role="tab"
          id={`${uid}-tab-${item.id}`}
          aria-selected={tab === item.id}
          aria-controls={`${uid}-panel`}
          tabindex={tab === item.id ? 0 : -1}
          class={`flex h-8 flex-none items-center gap-1.5 rounded-md px-2.5 text-px10 transition-colors ${tab === item.id ? "bg-active text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`}
          onclick={(event) => {
            changeTab(item.id);
            // Pointer clicks in some browsers do not focus buttons; keep focus on the tab.
            event.currentTarget.focus({ preventScroll: true });
          }}
          onkeydown={(event) => onTabKeydown(event, index)}
        >{item.label}</button>
      {/each}
    </div>
    <div id={`${uid}-panel`} role="tabpanel" aria-labelledby={`${uid}-tab-${tab}`} class="mt-3">
      {#if tab === "overview"}
        <KeyOverviewTab
          {keyItem}
          record={currentRecord}
          {budgets}
          {team}
          onOpenActivity={() => changeTab("activity")}
          onUnblock={canEdit ? () => openAction("unblock") : undefined}
        />
      {:else if tab === "activity"}
        <KeyActivityTab {config} token={token} {onNotify} />
      {:else}
        <KeySettingsTab
          {keyItem}
          record={currentRecord}
          data={data}
          {canEdit}
          {lastRegeneratedAt}
          onSave={saveEdits}
          onDirtyChange={(next) => (editsDirty = next)}
          {onNotify}
        />
      {/if}
    </div>
  </div>
{:else if failure}
  <div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
    <button type="button" class="mb-2.5 flex items-center gap-1.5 text-px10 text-zinc-500 transition-colors hover:text-zinc-300" onclick={onBack}><ArrowLeft size={12} />Back to keys</button>
    <div class="panel">
      <EmptyState icon={KeyRound} title={failure.title} description={failure.description}>
        <div class="flex flex-col items-center gap-3">
          <p class="m-0 text-px9 text-zinc-500">
            Token <span class="font-mono text-zinc-300" title={token}>{middleTruncate(token)}</span>
          </p>
          <div class="flex flex-wrap items-center justify-center gap-2">
            <button type="button" class="btn btn-sm" onclick={retry}><RefreshCw size={11} />Retry</button>
            <button type="button" class="btn btn-sm" onclick={onBack}>Back to keys</button>
          </div>
        </div>
      </EmptyState>
    </div>
  </div>
{:else}
  <div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5" role="status" aria-busy="true">
    <span class="sr-only">Loading key…</span>
    <div class="skeleton mb-2.5 h-3 w-24"></div>
    <section class="panel p-3 sm:p-4">
      <div class="flex items-start gap-2.5">
        <div class="skeleton h-8 w-8 flex-none"></div>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <div class="skeleton h-4 w-56 max-w-full"></div>
            <div class="skeleton h-5 w-16"></div>
          </div>
          <div class="mt-2.5 flex flex-wrap gap-x-3 gap-y-1.5">
            {#each [0, 1, 2, 3] as index (index)}<div class="skeleton h-4 w-24"></div>{/each}
          </div>
        </div>
        <div class="skeleton h-8 w-32 flex-none"></div>
        <div class="skeleton h-8 w-8 flex-none"></div>
      </div>
    </section>
    <div class="mt-3 flex gap-1 border-b divider pb-2">
      {#each [0, 1, 2] as index (index)}<div class="skeleton h-8 w-20"></div>{/each}
    </div>
    <div class="mt-3 grid gap-3 sm:grid-cols-2">
      {#each [0, 1, 2, 3] as index (index)}
        <div class="panel p-3 sm:p-4">
          <div class="skeleton h-3 w-28"></div>
          <div class="skeleton mt-2 h-5 w-32"></div>
          <div class="skeleton mt-3 h-2.5 w-full"></div>
          <div class="skeleton mt-1.5 h-2.5 w-2/3"></div>
        </div>
      {/each}
    </div>
  </div>
{/if}

<RegenerateKeyModal
  open={regenerateOpen}
  record={regenerateRecord ?? {}}
  {config}
  onClose={closeRegenerate}
  onRegenerated={handleRegenerated}
/>

<KeyActionModal
  open={Boolean(action)}
  title={actionCopy.title}
  description={actionCopy.description}
  confirmLabel={actionCopy.confirmLabel}
  tone={actionCopy.tone}
  busy={actionBusy}
  error={actionError}
  onClose={closeAction}
  onConfirm={() => { void runAction(); }}
/>

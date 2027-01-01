<script lang="ts">
  import { ArrowLeft, Copy, Gauge, KeyRound, Lock, LockOpen, MoreHorizontal, RefreshCw, Trash2 } from "@lucide/svelte";
  import type { ApiKey, KeyStatus } from "../../types";
  import { middleTruncate } from "../../lib/format";
  import HealthDot from "../HealthDot.svelte";

  let {
    keyItem,
    status,
    owner,
    canEdit = true,
    canDelete = true,
    onBack,
    onCopy,
    onRegenerate,
    onToggleBlock,
    onResetSpend,
    onDelete,
    onMenuOpenChange,
  }: {
    keyItem: ApiKey;
    status: KeyStatus;
    owner?: { id: string; alias: string; email: string };
    canEdit?: boolean;
    canDelete?: boolean;
    onBack: () => void;
    onCopy: (value: string, label: string) => void;
    onRegenerate?: () => void;
    onToggleBlock?: () => void;
    onResetSpend?: () => void;
    onDelete?: () => void;
    /** Reports the action menu state so the shell's Escape handler does not leave the page for it. */
    onMenuOpenChange?: (open: boolean) => void;
  } = $props();

  let menuOpen = $state(false);
  let menuRef = $state<HTMLDivElement | null>(null);

  // The action group only exists once a handler is passed (Task 7 wires them).
  const showRegenerate = $derived(Boolean(onRegenerate) && canEdit);
  const showBlock = $derived(Boolean(onToggleBlock) && canEdit);
  const showResetSpend = $derived(Boolean(onResetSpend) && canEdit);
  const showDelete = $derived(Boolean(onDelete) && canDelete);
  const hasActions = $derived(showRegenerate || showBlock || showResetSpend || showDelete);
  const blocked = $derived(status === "blocked");

  const statusTone = $derived(
    status === "active" ? "text-emerald-300" : status === "blocked" ? "text-amber-300" : "text-red-300",
  );
  const statusLabel = $derived(status === "overBudget" ? "Over budget" : status);
  const statusDot = $derived(status === "overBudget" || status === "expired" ? "unhealthy" : status);

  function textValue(value: unknown): string {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return "";
  }

  const raw = $derived(keyItem.raw ?? {});
  const ownerLabel = $derived(owner ? owner.alias || owner.email || owner.id : "");
  const ownerTitle = $derived(owner ? [owner.alias, owner.email, owner.id].filter(Boolean).join(" · ") : "");
  const teamLabel = $derived(textValue(raw.team_id) || (keyItem.team === "Default" ? "" : keyItem.team));
  const organization = $derived(textValue(raw.organization_id));
  const project = $derived(textValue(raw.metadata?.project) || textValue(raw.project_id));
  const projectLabel = $derived(project && project !== "Unassigned" ? project : "");
  const keyId = $derived(keyItem.id);

  $effect(() => {
    if (!menuOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (menuRef && !menuRef.contains(event.target as Node)) menuOpen = false;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      menuOpen = false;
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  });

  // One report per state change: the shell reads it so Escape closes the menu without leaving the key.
  $effect(() => {
    onMenuOpenChange?.(menuOpen);
  });

  const choose = (action?: () => void) => {
    menuOpen = false;
    action?.();
  };
</script>

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <button type="button" class="mb-2.5 flex items-center gap-1.5 text-px10 text-zinc-500 transition-colors hover:text-zinc-300" onclick={onBack}>
    <ArrowLeft size={12} />Back to keys
  </button>

  <section class="stagger-in panel p-3 sm:p-4">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-start">
      <div class="min-w-0 flex-1">
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <span class="grid h-8 w-8 flex-none place-items-center rounded-md bg-violet-400/[.08] text-violet-300"><KeyRound size={14} /></span>
          <h1 class="min-w-0 truncate text-px15 font-semibold tracking-tight text-zinc-100 sm:text-px17">{keyItem.alias}</h1>
          <button type="button" class="btn btn-icon btn-sm border-transparent bg-transparent text-zinc-500 hover:text-zinc-200" aria-label={`Copy key alias ${keyItem.alias}`} title="Copy key alias" onclick={() => onCopy(keyItem.alias, "Key alias copied")}><Copy size={11} /></button>
          <span class={`badge ${statusTone}`}><HealthDot status={statusDot} />{statusLabel}</span>
        </div>

        <div class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-px9 text-zinc-500">
          {#if owner}
            <button type="button" class="flex min-w-0 items-center gap-1 text-zinc-400 transition-colors hover:text-zinc-200" title={`${ownerTitle} · click to copy the user ID`} aria-label={`Copy owner user ID ${owner.id}`} onclick={() => onCopy(owner.id, "Owner user ID copied")}>
              <span class="truncate">{ownerLabel}</span>
            </button>
          {/if}
          {#if teamLabel}
            <span class="badge" title="Team ID">{teamLabel}</span>
          {/if}
          {#if organization}
            <span class="badge" title="Organization ID">Org {organization}</span>
          {/if}
          {#if projectLabel}
            <span class="badge" title="Project">{projectLabel}</span>
          {/if}
          {#if keyItem.keyName}
            <span class="badge font-mono" title="key_name: LiteLLM display name, not the secret">{keyItem.keyName}</span>
          {/if}
          <button type="button" class="flex min-w-0 items-center gap-1 font-mono text-zinc-500 transition-colors hover:text-zinc-300" title={keyId} aria-label={`Copy key ID ${keyId}`} onclick={() => onCopy(keyId, "Key ID copied")}>
            <span>{middleTruncate(keyId)}</span><Copy size={9} />
          </button>
        </div>
      </div>

      {#if hasActions}
        <div class="flex flex-none flex-wrap items-center gap-2">
          {#if showRegenerate}
            <button type="button" class="btn h-8 border-violet-400/30 bg-violet-400/10 text-px10 text-violet-200 hover:bg-violet-400/20 hover:text-violet-100" onclick={() => onRegenerate?.()}>
              <RefreshCw size={12} />Regenerate key
            </button>
          {/if}
          {#if showBlock || showResetSpend || showDelete}
            <div class="relative" bind:this={menuRef}>
              <button type="button" class="btn btn-icon" aria-label="More key actions" aria-haspopup="menu" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)}><MoreHorizontal size={14} /></button>
              {#if menuOpen}
                <div role="menu" aria-label="Key actions" class="modal-card absolute right-0 top-9 z-20 w-44 rounded-lg p-1">
                  {#if showBlock}
                    <button type="button" role="menuitem" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-px10 text-zinc-300 hover:bg-white/[.04] hover:text-zinc-100" onclick={() => choose(onToggleBlock)}>
                      {#if blocked}<LockOpen size={12} />Unblock key{:else}<Lock size={12} />Block key{/if}
                    </button>
                  {/if}
                  {#if showResetSpend}
                    <button type="button" role="menuitem" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-px10 text-zinc-300 hover:bg-white/[.04] hover:text-zinc-100" onclick={() => choose(onResetSpend)}>
                      <Gauge size={12} />Reset spend
                    </button>
                  {/if}
                  {#if showDelete}
                    <button type="button" role="menuitem" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-px10 text-red-300 hover:bg-red-400/[.08] hover:text-red-200" onclick={() => choose(onDelete)}>
                      <Trash2 size={12} />Delete key
                    </button>
                  {/if}
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  </section>
</div>

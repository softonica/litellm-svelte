<script lang="ts">
  import { Clipboard, RefreshCw } from "@lucide/svelte";
  import type { ConnectionConfig, KeyRecord } from "../../types";
  import { copyText, dateLabel } from "../../lib/format";
  import { durationToExpires } from "../../lib/keyEdit";
  import { regenerateKey, regenerateKeyBody } from "../../lib/litellm";
  import Modal from "../Modal.svelte";

  let {
    open,
    record,
    config,
    onClose,
    onRegenerated,
  }: {
    open: boolean;
    record: KeyRecord;
    config: ConnectionConfig;
    onClose: () => void;
    onRegenerated: (result: { secret: string | null; tokenId: string | null }) => void;
  } = $props();

  let alias = $state("");
  let duration = $state("");
  let busy = $state(false);
  let error = $state("");
  /** Returned once by `/key/{key}/regenerate`; lives in this component only, never in storage. */
  let secret = $state<string | null>(null);
  let done = $state(false);
  let copied = $state(false);

  const keyToken = $derived(String(record.token_id || record.token || record.key || "").trim());
  const currentExpiry = $derived(textValue(record.expires));
  const trimmedDuration = $derived(duration.trim());
  const nextExpiry = $derived(trimmedDuration ? durationToExpires(trimmedDuration) : null);
  const expiryPreview = $derived(
    !trimmedDuration
      ? currentExpiry
        ? `The current expiry (${dateLabel(currentExpiry, true)}) is kept.`
        : "The key keeps its current expiry."
      : nextExpiry
        ? `New expiry ${dateLabel(nextExpiry, true)}.`
        : "Use a duration like 30d, 24h, or 1mo.",
  );

  function textValue(value: unknown): string {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return "";
  }

  // Opening (or reopening) the dialog always starts from a clean form; a close wipes the one-time secret.
  $effect(() => {
    if (!open) {
      secret = null;
      done = false;
      copied = false;
      return;
    }
    alias = textValue(record.key_alias);
    duration = "";
    busy = false;
    error = "";
    secret = null;
    done = false;
    copied = false;
  });

  /** Never keeps the returned secret once the dialog is dismissed. */
  function close(): void {
    if (busy) return;
    secret = null;
    done = false;
    copied = false;
    error = "";
    onClose();
  }

  async function confirm(): Promise<void> {
    if (busy) return;
    if (!keyToken) {
      error = "This key has no token to regenerate.";
      return;
    }
    if (trimmedDuration && !nextExpiry) {
      error = "Duration must look like 30d, 24h, or 1mo.";
      return;
    }
    busy = true;
    error = "";
    try {
      const result = await regenerateKey(config, keyToken, regenerateKeyBody({ keyAlias: alias, duration }));
      secret = result.secret;
      done = true;
      copied = false;
      onRegenerated({ secret: result.secret, tokenId: result.tokenId });
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Unable to regenerate key";
    } finally {
      busy = false;
    }
  }

  async function copySecret(): Promise<void> {
    if (!secret) return;
    copied = await copyText(secret);
  }
</script>

<Modal
  {open}
  onClose={close}
  title={done ? "Store the new key secret" : "Regenerate key"}
  width="max-w-md"
>
  {#if done}
    <div class="space-y-3 p-4 sm:p-5">
      {#if secret}
        <div class="rounded-lg border border-emerald-400/15 bg-emerald-400/[.035] p-3">
          <p class="mb-2 text-px9 font-medium text-emerald-300">New API secret</p>
          <code class="block break-all rounded-md bg-black/30 p-3 font-mono text-px10 text-zinc-200">{secret}</code>
        </div>
        <button type="button" class="btn btn-primary w-full" onclick={() => { void copySecret(); }}>
          <Clipboard size={12} />{copied ? "Copied to clipboard" : "Copy API secret"}
        </button>
        <p class="muted text-px9 leading-relaxed">LiteLLM stores only the hash; this cannot be shown again.</p>
      {:else}
        <p class="rounded-md border border-amber-400/10 bg-amber-400/[.04] p-2.5 text-px10 leading-relaxed text-amber-200/80">
          LiteLLM regenerated the key but did not return the new secret. Read it from the proxy or regenerate again.
        </p>
      {/if}
      <div class="flex justify-end">
        <button type="button" class="btn btn-sm" onclick={close}>Done</button>
      </div>
    </div>
  {:else}
    <form onsubmit={(event) => { event.preventDefault(); void confirm(); }}>
      <div class="space-y-3 p-4 sm:p-5">
        <p class="text-px10 leading-relaxed text-zinc-400">
          Regenerating replaces the secret for this key. The old secret stops working immediately, so every client using it must switch to the new one.
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="min-w-0">
            <span class="field-label">Key alias</span>
            <input class="input text-px11" placeholder="Keep current alias" bind:value={alias} disabled={busy} />
          </label>
          <label class="min-w-0">
            <span class="field-label">Expiry duration</span>
            <input class="input text-px11" list="regenerate-durations" placeholder="Keep current expiry" bind:value={duration} disabled={busy} />
            <datalist id="regenerate-durations">
              <option value="30d"></option>
              <option value="24h"></option>
              <option value="1mo"></option>
              <option value="7d"></option>
            </datalist>
          </label>
        </div>
        <p class="text-px9 text-zinc-500">{expiryPreview}</p>
        {#if error}
          <p role="alert" class="rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 leading-relaxed text-red-300">{error}</p>
        {/if}
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-sm" onclick={close} disabled={busy}>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm" disabled={busy}>
            <RefreshCw size={12} class={busy ? "animate-spin" : ""} />{busy ? "Regenerating…" : "Regenerate key"}
          </button>
        </div>
      </div>
    </form>
  {/if}
</Modal>

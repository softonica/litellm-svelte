<script lang="ts">
  import Modal from "../Modal.svelte";

  let {
    open,
    title,
    description,
    confirmLabel,
    tone = "default",
    busy = false,
    error = "",
    onClose,
    onConfirm,
  }: {
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    tone?: "default" | "danger";
    busy?: boolean;
    error?: string;
    onClose: () => void;
    onConfirm: () => void;
  } = $props();
</script>

<Modal {open} onClose={() => !busy && onClose()} {title} width="max-w-md">
  <div class="space-y-3 p-4 sm:p-5">
    <p class="text-px10 leading-relaxed text-zinc-400">{description}</p>
    {#if error}
      <p role="alert" class="rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 leading-relaxed text-red-300">{error}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <button type="button" class="btn btn-sm" onclick={onClose} disabled={busy}>Cancel</button>
      <button
        type="button"
        class={`btn btn-sm ${tone === "danger" ? "btn-danger" : "btn-primary"}`}
        onclick={onConfirm}
        disabled={busy}
      >{busy ? "Working…" : confirmLabel}</button>
    </div>
  </div>
</Modal>

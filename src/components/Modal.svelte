<script lang="ts">
  import { X } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import InfoTooltip from "./InfoTooltip.svelte";

  let {
    open = false,
    onClose,
    title,
    description,
    width = "max-w-lg",
    children,
  }: {
    open?: boolean;
    onClose: () => void;
    title: string;
    description?: string;
    width?: string;
    children?: Snippet;
  } = $props();

  $effect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = previous;
    };
  });
</script>

{#if open}
  <div
    class="modal-backdrop flex items-center justify-center p-2 sm:p-4"
    role="presentation"
    onmousedown={(event) => { if (event.target === event.currentTarget) onClose(); }}
  >
    <div role="dialog" aria-modal="true" aria-label={title} class={`modal-card max-h-[90vh] w-full overflow-y-auto rounded-lg sm:rounded-xl ${width}`}>
      <header class="sticky top-0 z-10 flex items-start justify-between gap-2 border-b divider bg-modal/95 px-4 py-3 backdrop-blur sm:px-5 sm:py-4">
        <div class="flex min-w-0 items-start gap-1.5">
          <h2 class="min-w-0 text-px13 font-semibold text-zinc-100 sm:text-px14">{title}</h2>
          {#if description}<InfoTooltip text={description} label="About this dialog" size={12} class="mt-0.5" />{/if}
        </div>
        <button class="btn btn-icon btn-sm -mr-1 -mt-1 border-transparent bg-transparent" onclick={onClose} aria-label="Close dialog"><X size={15} /></button>
      </header>
      {@render children?.()}
    </div>
  </div>
{/if}

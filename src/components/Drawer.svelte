<script lang="ts">
  import { X } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  let {
    open = false,
    onClose,
    title,
    subtitle,
    children,
  }: {
    open?: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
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
  <div class="modal-backdrop" role="presentation" onmousedown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" class="drawer-card modal-card absolute inset-y-0 right-0 flex w-full max-w-[540px] flex-col border-y-0 border-r-0">
      <header class="flex items-start justify-between gap-2 border-b divider px-4 py-3 sm:px-5 sm:py-4">
        <div class="min-w-0">
          <h2 class="truncate text-px13 font-semibold">{title}</h2>
          {#if subtitle}<p class="muted mt-1 truncate text-px10 sm:text-px11">{subtitle}</p>{/if}
        </div>
        <button class="btn btn-icon btn-sm border-transparent bg-transparent" onclick={onClose} aria-label="Close drawer"><X size={15} /></button>
      </header>
      <div class="flex-1 overflow-y-auto">{@render children?.()}</div>
    </div>
  </div>
{/if}

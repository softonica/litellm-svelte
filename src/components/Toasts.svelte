<script lang="ts">
  import { AlertCircle, Check, Info, X } from "@lucide/svelte";
  import type { ToastMessage } from "../types";
  let { items, dismiss }: { items: ToastMessage[]; dismiss: (id: number) => void } = $props();
</script>

<div class="pointer-events-none fixed bottom-3 right-3 z-[100] flex w-[calc(100%-24px)] max-w-sm flex-col gap-2 pb-[env(safe-area-inset-bottom)] sm:bottom-4 sm:right-4 sm:w-[calc(100%-32px)]">
  {#each items as toast (toast.id)}
    <div class="toast-enter pointer-events-auto flex items-start gap-3 rounded-lg border border-white/10 bg-overlay/95 p-3 shadow-2xl backdrop-blur">
      <span class={`mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-full ${toast.tone === "error" ? "bg-red-400/10 text-red-300" : toast.tone === "success" ? "bg-emerald-400/10 text-emerald-300" : "bg-violet-400/10 text-violet-300"}`}>
        {#if toast.tone === "error"}<AlertCircle size={12} />{:else if toast.tone === "success"}<Check size={12} />{:else}<Info size={12} />{/if}
      </span>
      <div class="min-w-0 flex-1">
        <p class="text-px11 font-medium text-zinc-100">{toast.title}</p>
        {#if toast.description}<p class="muted mt-0.5 break-words text-px10 leading-relaxed">{toast.description}</p>{/if}
      </div>
      <button class="subtle hover:text-zinc-200" onclick={() => dismiss(toast.id)} aria-label="Dismiss notification"><X size={13} /></button>
    </div>
  {/each}
</div>

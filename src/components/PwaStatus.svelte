<script lang="ts">
  import { RefreshCw, WifiOff, X } from "@lucide/svelte";
  import { applyUpdate, pwa } from "../lib/pwa.svelte";

  let { connected = false }: { connected?: boolean } = $props();
  let dismissed = $state(false);
</script>

{#if pwa.offline}
  <div class={`pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+12px)] z-[60] flex items-center gap-1.5 rounded-full border border-amber-400/15 bg-overlay/95 px-3 py-1.5 text-px9 text-amber-200 shadow-xl backdrop-blur ${connected ? "left-3 md:left-[calc(208px+12px)]" : "left-3"}`} role="status" aria-live="polite" aria-atomic="true">
    <WifiOff size={11} aria-hidden="true" />
    <span>Offline · data live tidak tersedia</span>
  </div>
{/if}

{#if pwa.updateReady && !dismissed}
  <div class="fixed right-3 top-[calc(env(safe-area-inset-top)+64px)] z-[60] w-[min(20rem,calc(100vw-1.5rem))] rounded-lg border border-white/10 bg-overlay/95 p-3 shadow-2xl backdrop-blur" role="status" aria-live="assertive" aria-atomic="true">
    <div class="flex items-start gap-2">
      <RefreshCw size={12} class="mt-0.5 flex-none text-violet-300" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <p class="text-px11 font-medium text-zinc-100">Versi baru tersedia</p>
        <p class="mt-0.5 text-px9 text-zinc-500">Muat ulang untuk memakai versi terbaru.</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button class="btn btn-primary btn-sm" onclick={applyUpdate}>Muat ulang</button>
          <button class="btn btn-sm" onclick={() => (dismissed = true)}>Nanti</button>
        </div>
      </div>
      <button class="subtle hover:text-zinc-200" onclick={() => (dismissed = true)} aria-label="Tutup pembaruan"><X size={13} aria-hidden="true" /></button>
    </div>
  </div>
{/if}

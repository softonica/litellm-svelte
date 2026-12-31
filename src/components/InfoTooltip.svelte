<script lang="ts">
  import { onDestroy } from "svelte";
  import { CircleHelp } from "@lucide/svelte";

  let {
    text,
    label = "More information",
    size = 11,
    class: className = "",
  }: {
    text: string;
    label?: string;
    size?: number;
    class?: string;
  } = $props();

  const id = $props.id();
  const GAP = 8;
  const MARGIN = 8;

  let trigger = $state<HTMLSpanElement | null>(null);
  let open = $state(false);
  let frame = 0;
  let tip: HTMLDivElement | null = null;

  function ensureTip(): HTMLDivElement {
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "info-tooltip";
      tip.id = id;
      tip.setAttribute("role", "tooltip");
      document.body.appendChild(tip);
    }
    return tip;
  }

  /**
   * Tempatkan tooltip di sisi dengan ruang cukup.
   * Prioritas kanan; jika mepet kanan pindah ke kiri, dan sebaliknya.
   * Posisi akhir selalu di-clamp agar tetap terlihat di viewport.
   */
  function position() {
    if (!trigger || !tip) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Sembunyikan jika trigger keluar dari viewport.
    if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
      hide();
      return;
    }

    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    const roomRight = vw - rect.right - MARGIN;
    const roomLeft = rect.left - MARGIN;

    let left: number;
    let top = 0;
    let beside = true;

    if (roomRight >= width + GAP) {
      // Tampil di kanan trigger.
      left = rect.right + GAP;
    } else if (roomLeft >= width + GAP) {
      // Mepet kanan: tampil di kiri trigger.
      left = rect.left - GAP - width;
    } else {
      // Tidak muat di kiri maupun kanan (mis. layar sempit):
      // tampil di bawah trigger, atau di atas bila bawah tidak cukup.
      beside = false;
      left = rect.left + rect.width / 2 - width / 2;
      top = rect.bottom + GAP;
      if (top + height > vh - MARGIN) top = rect.top - GAP - height;
    }

    left = Math.max(MARGIN, Math.min(left, vw - width - MARGIN));
    if (beside) top = rect.top + rect.height / 2 - height / 2;
    top = Math.max(MARGIN, Math.min(top, vh - height - MARGIN));

    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
    tip.style.visibility = "visible";
  }

  function show() {
    if (typeof document === "undefined" || !trigger) return;
    const el = ensureTip();
    el.textContent = text;
    el.style.visibility = "hidden";
    el.style.left = "0px";
    el.style.top = "0px";
    open = true;
    addListeners();
    cancelAnimationFrame(frame);
    // Dua frame agar ukuran tooltip sudah final sebelum diposisikan.
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(position);
    });
  }

  function hide() {
    open = false;
    if (tip) tip.style.visibility = "hidden";
    removeListeners();
    cancelAnimationFrame(frame);
  }

  const onScroll = () => { if (open) position(); };
  const onResize = () => { if (open) position(); };
  const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
  const onOutside = (event: PointerEvent) => {
    if (trigger?.contains(event.target as Node)) return;
    hide();
  };

  function addListeners() {
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("resize", onResize);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside, true);
  }

  function removeListeners() {
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("pointerdown", onOutside, true);
  }

  $effect(() => {
    if (open && tip) {
      text;
      tip.textContent = text;
    }
  });

  onDestroy(() => {
    removeListeners();
    cancelAnimationFrame(frame);
    tip?.remove();
    tip = null;
  });
</script>

<span
  bind:this={trigger}
  role="button"
  tabindex="0"
  aria-label={label}
  aria-describedby={open ? id : undefined}
  class={`-m-1 inline-flex flex-none cursor-help items-center p-1 align-middle text-zinc-600 transition-colors hover:text-zinc-300 focus-visible:text-zinc-300 ${className}`}
  onmouseenter={show}
  onmouseleave={hide}
  onfocus={show}
  onblur={hide}
  onclick={(event) => { event.preventDefault(); event.stopPropagation(); show(); }}
  onpointerdown={(event) => event.stopPropagation()}
  onkeydown={(event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      show();
    }
  }}
>
  <CircleHelp {size} />
</span>

<script lang="ts">
  import { page } from "$app/state";

  let { children } = $props();

  const tabs = [
    { href: "/models", label: "Deployed Models" },
    { href: "/models/auto-routers", label: "Auto-Routers" },
    { href: "/models/credentials", label: "LLM Credentials" },
    { href: "/models/pass-through", label: "Pass-Through Endpoints" },
    { href: "/models/health", label: "Health Status" },
    { href: "/models/settings", label: "Settings" },
  ];

  const cleanPath = $derived(page.url.pathname.replace(/\/+$/, "") || "/");
</script>

<div class="mx-auto max-w-[1500px] px-2.5 pt-2.5 sm:px-4 sm:pt-4 lg:px-5 lg:pt-5">
  <div class="tabs-scroll gap-1 border-b divider pb-2" aria-label="Model management sections">
    {#each tabs as tab (tab.href)}
      <a
        href={tab.href}
        class={`flex h-8 flex-none items-center gap-1.5 rounded-md px-2.5 text-px10 no-underline transition-colors ${cleanPath === tab.href ? "bg-active text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`}
        aria-current={cleanPath === tab.href ? "page" : undefined}
      >{tab.label}</a>
    {/each}
  </div>
</div>

{@render children()}

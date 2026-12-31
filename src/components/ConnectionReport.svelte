<script lang="ts">
  import { AlertTriangle, Check, CheckCircle2, XCircle } from "@lucide/svelte";
  import type { ConnectionDiagnostics } from "../lib/litellm";

  let { report }: { report: ConnectionDiagnostics } = $props();
</script>

<section class={`overflow-hidden rounded-lg border ${report.ready ? "border-emerald-400/15" : "border-red-400/15"}`}>
  <header class={`flex items-center gap-2 border-b px-3 py-2.5 ${report.ready ? "border-emerald-400/10 bg-emerald-400/[.035]" : "border-red-400/10 bg-red-400/[.035]"}`}>
    {#if report.ready}<CheckCircle2 size={13} class="text-emerald-300" />{:else}<XCircle size={13} class="text-red-300" />{/if}
    <div class="flex-1">
      <p class={`text-px10 font-medium ${report.ready ? "text-emerald-200" : "text-red-200"}`}>{report.ready ? "Authentication verified" : "Connection needs attention"}</p>
      <p class="mt-0.5 text-px8 text-zinc-500">Tested {new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(report.testedAt))} · no paid model request sent</p>
    </div>
    {#if report.ready}<span class="badge text-emerald-300">{report.modelsCount} models</span>{/if}
  </header>
  <div class="divide-y divide-white/[.045]">
    {#each report.checks as check (check.id)}
      <div class="flex items-start gap-2.5 px-3 py-2.5">
        <span class="mt-0.5 flex-none">
          {#if check.status === "success"}<Check size={12} class="text-emerald-400" />
          {:else if check.status === "warning"}<AlertTriangle size={12} class="text-amber-400" />
          {:else}<XCircle size={12} class="text-red-400" />{/if}
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center justify-between gap-1">
            <p class="text-px9 font-medium text-zinc-300">{check.label}</p>
            <code class="font-mono text-px8 text-zinc-600">{check.endpoint}</code>
          </div>
          <p class={`mt-0.5 break-words text-px9 leading-relaxed ${check.status === "error" ? "text-red-300/80" : check.status === "warning" ? "text-amber-200/70" : "text-zinc-500"}`}>{check.message}</p>
        </div>
      </div>
    {/each}
  </div>
  {#if report.ready && report.checks.some((check) => check.status !== "success")}
    <p class="border-t divider bg-amber-400/[.02] px-3 py-2 text-px8 leading-relaxed text-amber-200/60">You can still connect with the available endpoints. Unavailable management features will remain visible but return their actual API error instead of simulated data.</p>
  {/if}
</section>

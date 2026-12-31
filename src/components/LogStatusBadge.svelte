<script lang="ts">
  import type { RequestLog } from "../types";

  let { log }: { log: RequestLog } = $props();

  const code = $derived(Number.isFinite(log.httpStatus) ? log.httpStatus : log.status === "error" ? 500 : 200);
  const tone = $derived(
    code >= 500 || (log.status === "error" && code < 400)
      ? "error"
      : code >= 300
        ? "warning"
        : "success",
  );
  const toneClass = $derived(
    tone === "error"
      ? "border-red-400/10 text-red-300"
      : tone === "warning"
        ? "border-amber-400/10 text-amber-300"
        : "border-emerald-400/10 text-emerald-300",
  );
</script>

<span class={`badge tabular ${toneClass}`} title={`HTTP ${code} · ${tone}`} aria-label={`HTTP ${code} ${tone}`}>{code}</span>

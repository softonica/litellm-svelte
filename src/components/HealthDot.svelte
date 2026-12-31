<script lang="ts">
  let { status }: { status: string } = $props();
  const tone = $derived(
    status === "healthy" || status === "active"
      ? "green"
      : status === "degraded" || status === "blocked"
        ? "amber"
        : status === "unhealthy"
          ? "red"
          : "gray",
  );
</script>

<span class={`status-dot ${tone}`}></span>

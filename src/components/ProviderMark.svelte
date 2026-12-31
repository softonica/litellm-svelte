<script lang="ts">
  let { provider, size = "md" }: { provider: string; size?: "sm" | "md" } = $props();
  const initials: Record<string, string> = { OpenAI: "OA", Anthropic: "AN", Google: "GM", Groq: "GQ", Mistral: "MI", Cohere: "CO" };
  const colors: Record<string, string> = {
    OpenAI: "bg-emerald-400/10 text-emerald-300",
    Anthropic: "bg-orange-400/10 text-orange-300",
    Google: "bg-blue-400/10 text-blue-300",
    Groq: "bg-amber-400/10 text-amber-300",
    Mistral: "bg-red-400/10 text-red-300",
    Cohere: "bg-cyan-400/10 text-cyan-300",
  };
</script>

<span
  class={`inline-grid flex-none place-items-center rounded-md border border-white/[.06] font-semibold tracking-tight ${colors[provider] || "bg-violet-400/10 text-violet-300"} ${size === "sm" ? "h-5 w-5 text-px7" : "h-7 w-7 text-px8"}`}
>{initials[provider] || provider.slice(0, 2).toUpperCase()}</span>

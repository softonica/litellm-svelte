<script lang="ts">
  import {
    Braces, Check, ChevronRight, Clipboard, Clock3, Code2, FlaskConical, Play,
    RotateCcw, Settings2, Trash2, Zap,
  } from "@lucide/svelte";
  import type { DashboardData } from "../types";
  import type { ChatInput } from "../lib/litellm";
  import { compactNumber, copyText, duration, timeLabel } from "../lib/format";
  import EmptyState from "./EmptyState.svelte";
  import InfoTooltip from "./InfoTooltip.svelte";
  import ProviderMark from "./ProviderMark.svelte";

  interface HistoryItem {
    id: string;
    timestamp: string;
    input: ChatInput;
    response: unknown;
    elapsed: number;
  }

  let {
    data,
    model,
    onModelChange,
    baseUrl,
    hasAuth,
    onSend,
    onConnect,
    onNotify,
  }: {
    data: DashboardData;
    model: string;
    onModelChange: (model: string) => void;
    baseUrl: string;
    hasAuth: boolean;
    onSend: (input: ChatInput) => Promise<unknown>;
    onConnect: () => void;
    onNotify: (message: string) => void;
  } = $props();

  function shellQuote(value: string): string {
    return `'${value.replace(/'/g, `'"'"'`)}'`;
  }

  function readHistory(): HistoryItem[] {
    try {
      const parsed = JSON.parse(localStorage.getItem("litellm-playground-history") || "[]");
      return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch { return []; }
  }

  let system = $state("You are a concise, helpful assistant. Answer with clear technical language.");
  let prompt = $state("Explain how LiteLLM fallbacks improve gateway reliability in three bullet points.");
  let temperature = $state(0.7);
  let maxTokens = $state(512);
  let response = $state<unknown>(null);
  let elapsed = $state(0);
  let busy = $state(false);
  let error = $state("");
  let view = $state<"response" | "responseJson" | "json" | "curl">("response");
  let history = $state<HistoryItem[]>(readHistory());
  let historyOpen = $state(false);

  const selected = $derived(data.models.find((item) => item.name === model) || data.models[0]);
  const input = $derived<ChatInput>({ model: selected?.name || "", system, prompt, temperature, maxTokens });

  const requestBody = $derived({
    model: input.model,
    messages: [...(system.trim() ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }],
    temperature,
    max_tokens: maxTokens,
    stream: false,
  });

  const curl = $derived([
    `curl -X POST ${shellQuote(`${baseUrl || "http://localhost:4000"}/chat/completions`)} \\`,
    ...(hasAuth ? ['  -H "Authorization: Bearer $LITELLM_API_KEY" \\'] : []),
    '  -H "Content-Type: application/json" \\',
    `  -d ${shellQuote(JSON.stringify(requestBody, null, 2))}`,
  ].join("\n"));

  const body = $derived(response && typeof response === "object" ? (response as Record<string, unknown>) : {});
  const choices = $derived(Array.isArray(body.choices) ? body.choices : []);
  const firstChoice = $derived(choices[0] && typeof choices[0] === "object" ? (choices[0] as Record<string, unknown>) : {});
  const message = $derived(firstChoice.message && typeof firstChoice.message === "object" ? (firstChoice.message as Record<string, unknown>) : {});
  const content = $derived(typeof message.content === "string" ? message.content : typeof body.content === "string" ? body.content : "");
  const usage = $derived(body.usage && typeof body.usage === "object" ? (body.usage as Record<string, unknown>) : {});
  const responseId = $derived(typeof body.id === "string" ? body.id : "");
  const responseJson = $derived(response ? JSON.stringify(response, null, 2) : "");
  const requestJson = $derived(JSON.stringify(requestBody, null, 2));

  const viewTabs: [id: "response" | "responseJson" | "json" | "curl", label: string][] = [
    ["response", "Response"], ["responseJson", "Response JSON"], ["json", "Request"], ["curl", "cURL"],
  ];

  const send = async (event?: SubmitEvent) => {
    event?.preventDefault();
    if (!input.model || !prompt.trim()) { error = "Choose a model and enter a user prompt."; return; }
    busy = true; error = ""; response = null; view = "response";
    const started = performance.now();
    try {
      const result = await onSend(input);
      const time = performance.now() - started;
      response = result; elapsed = time;
      const item: HistoryItem = { id: `${Date.now()}`, timestamp: new Date().toISOString(), input, response: result, elapsed: time };
      history = [item, ...history].slice(0, 6);
      try { localStorage.setItem("litellm-playground-history", JSON.stringify(history)); } catch { /* storage may be full */ }
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Chat completion failed";
    } finally {
      busy = false;
    }
  };

  const copy = async (value: string, messageText: string) => { if (await copyText(value)) onNotify(messageText); };
  const clearHistory = () => { history = []; localStorage.removeItem("litellm-playground-history"); };
  const resetForm = () => {
    system = "You are a concise, helpful assistant. Answer with clear technical language.";
    prompt = ""; temperature = 0.7; maxTokens = 512; response = null; error = "";
  };
</script>

{#snippet codeBlock(value: string, onCopy: () => void, disabled = false)}
  <div class="relative p-3 sm:p-4">
    <button class="btn btn-sm absolute right-5 top-5 z-10 sm:right-6 sm:top-6" onclick={onCopy} {disabled}><Clipboard size={10} />Copy</button>
    <pre class="min-h-[260px] overflow-auto rounded-lg border divider bg-app p-3 pr-20 font-mono text-px9 leading-relaxed text-zinc-400 sm:min-h-[410px] sm:p-4 sm:pr-20">{value}</pre>
  </div>
{/snippet}

<div class="mx-auto max-w-[1500px] p-2.5 sm:p-4 lg:p-5">
  <div class="grid items-start gap-2.5 sm:gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
    <form onsubmit={send} class="stagger-in panel overflow-hidden">
      <div class="flex items-center justify-between border-b divider px-3 py-2.5 sm:px-4 sm:py-3">
        <div class="flex items-center gap-2"><Settings2 size={13} class="text-violet-300" /><h2 class="text-px11 font-medium">Request configuration</h2><InfoTooltip text="Requests go directly from this browser to your configured proxy. Non-streaming mode is used." /></div>
        <button type="button" class="btn btn-sm" onclick={resetForm}><RotateCcw size={10} />Reset</button>
      </div>
      <div class="space-y-3.5 p-3 sm:space-y-4 sm:p-4">
        <label class="block">
          <span class="field-label">Model group</span>
          <div class="relative">
            <div class="pointer-events-none absolute left-2.5 top-2">
              {#if selected}<ProviderMark provider={selected.provider} size="sm" />{/if}
            </div>
            <select class="select h-9 pl-10 text-px11" value={selected?.name || ""} onchange={(event) => onModelChange(event.currentTarget.value)}>
              {#each data.models as item (item.id)}<option value={item.name}>{item.name} · {item.provider}</option>{/each}
            </select>
          </div>
          {#if selected}
            <p class="mt-1.5 text-px9 text-zinc-600">{selected.upstream} · {selected.contextWindow ? `${compactNumber(selected.contextWindow, 1)} token context` : "context not reported"}</p>
          {/if}
        </label>
        <label class="block">
          <span class="field-label">System message <span class="text-zinc-700">optional</span></span>
          <textarea class="textarea min-h-[64px] text-px10 leading-relaxed sm:min-h-[74px]" bind:value={system} placeholder="Set assistant behavior…"></textarea>
        </label>
        <label class="block">
          <span class="field-label">User message</span>
          <textarea class="textarea min-h-[110px] text-px11 leading-relaxed sm:min-h-[138px]" bind:value={prompt} placeholder="Ask the model anything…"></textarea>
          <span class="mt-1 block text-right text-px8 text-zinc-600">{prompt.length.toLocaleString()} characters</span>
        </label>
        <div class="grid grid-cols-2 gap-3 rounded-lg border divider bg-white/[.012] p-3 sm:gap-4">
          <label>
            <span class="mb-2 flex justify-between text-px9 text-zinc-500"><span>Temperature</span><span class="tabular text-zinc-300">{temperature.toFixed(1)}</span></span>
            <input class="w-full accent-violet-500" type="range" min="0" max="2" step="0.1" bind:value={temperature} />
            <span class="mt-1 flex justify-between text-px8 text-zinc-700"><span>Precise</span><span>Creative</span></span>
          </label>
          <label>
            <span class="field-label flex items-center gap-1.5">Max output tokens<InfoTooltip text="Budget reservation may use this value." /></span>
            <input class="input text-px10" type="number" min="1" max="128000" bind:value={maxTokens} />
          </label>
        </div>
        {#if error}<div class="rounded-lg border border-red-400/15 bg-red-400/[.04] p-3 text-px10 leading-relaxed text-red-300">{error}</div>{/if}
        <div class="flex items-center gap-2">
          <button class="btn btn-primary h-8 flex-1 text-px10" type="submit" disabled={busy || !selected}>
            {#if busy}
              <span class="h-3 w-3 animate-spin rounded-full border border-black/30 border-t-black"></span>Waiting for provider…
            {:else}
              <Play size={12} />Send real request
            {/if}
          </button>
          <button type="button" class="btn h-8" onclick={() => copy(curl, "cURL command copied")}><Code2 size={12} />Copy cURL</button>
        </div>
      </div>
    </form>

    <section class="stagger-in panel overflow-hidden" style="--stagger:1">
      <div class="flex min-w-0 items-center gap-2 border-b divider px-2.5 py-2 sm:px-3">
        <div class="segmented min-w-0 flex-1">
          {#each viewTabs as [id, label] (id)}
            <button class={`segment text-px9 ${view === id ? "active" : ""}`} onclick={() => (view = id)}>{label}</button>
          {/each}
        </div>
        <button class={`btn btn-sm flex-none ${historyOpen ? "border-violet-400/30 text-violet-300" : ""}`} onclick={() => (historyOpen = !historyOpen)}>
          <Clock3 size={10} />History {history.length ? `(${history.length})` : ""}
        </button>
      </div>
      {#if historyOpen}
        <div class="min-h-[320px] p-3 sm:min-h-[490px]">
          <div class="mb-2 flex items-center justify-between">
            <p class="flex items-center gap-1.5 text-px9 text-zinc-500">History<InfoTooltip text="Actual completions stored in this browser." label="About history" /></p>
            {#if history.length > 0}<button class="btn btn-sm" onclick={clearHistory}><Trash2 size={10} />Clear</button>{/if}
          </div>
          {#if history.length}
            <div class="space-y-2">
              {#each history as item (item.id)}
                <button
                  class="w-full rounded-lg border divider bg-white/[.012] p-3 text-left hover:border-white/15 hover:bg-white/[.025]"
                  onclick={() => {
                    response = item.response; elapsed = item.elapsed; system = item.input.system;
                    prompt = item.input.prompt; temperature = item.input.temperature; maxTokens = item.input.maxTokens;
                    onModelChange(item.input.model); view = "response"; historyOpen = false;
                  }}
                >
                  <div class="flex items-center justify-between">
                    <span class="text-px10 text-violet-300">{item.input.model}</span>
                    <span class="text-px8 text-zinc-600">{timeLabel(item.timestamp)} · {duration(item.elapsed)}</span>
                  </div>
                  <p class="mt-1.5 truncate text-px9 text-zinc-400">{item.input.prompt}</p>
                </button>
              {/each}
            </div>
          {:else}
            <EmptyState icon={Clock3} title="No completion history" description="Only successful real responses are saved in this browser." />
          {/if}
        </div>
      {:else}
        <div class="flex min-h-10 items-center gap-3 border-b divider px-4 py-2 text-px9 text-zinc-500">
          {#if response}
            <span class="flex items-center gap-1 text-emerald-300"><Check size={10} />Completed</span>
            <span>{duration(elapsed)}</span>
            {#if typeof usage.total_tokens === "number"}<span>{Number(usage.total_tokens).toLocaleString()} tokens</span>{/if}
            {#if responseId}<span class="ml-auto max-w-[150px] truncate font-mono text-px8">{responseId}</span>{/if}
          {:else}
            <span>{view === "response" ? "No response yet" : view === "json" ? "Exact non-streaming request body" : view === "responseJson" ? "Actual provider response payload" : "Uses an environment variable for your secret"}</span>
          {/if}
          <InfoTooltip text="Spend logs may appear after the proxy's next batched database write. Refresh logs to retrieve the completed request." label="About spend logs" />
        </div>
        <div class="min-h-[300px] sm:min-h-[450px]">
          {#if view === "response"}
            {#if busy}
              <div class="space-y-3 p-4 sm:p-5">
                <div class="skeleton h-3 w-2/5"></div><div class="skeleton h-3 w-full"></div>
                <div class="skeleton h-3 w-11/12"></div><div class="skeleton h-3 w-4/5"></div>
                <div class="skeleton mt-8 h-20 w-full"></div>
              </div>
            {:else if response}
              <div class="p-4 sm:p-5">
                {#if content}
                  <p class="whitespace-pre-wrap text-px11 leading-[1.8] text-zinc-300">{content}</p>
                {:else}
                  <pre class="whitespace-pre-wrap break-all font-mono text-px9 leading-relaxed text-zinc-400">{responseJson}</pre>
                {/if}
                {#if Object.keys(usage).length > 0}
                  <div class="mt-5 grid grid-cols-3 gap-2 border-t divider pt-4">
                    {#each [["Prompt", usage.prompt_tokens], ["Completion", usage.completion_tokens], ["Total", usage.total_tokens]] as [label, value] (label)}
                      <div class="inset-panel p-2.5">
                        <p class="text-px8 text-zinc-600">{label} tokens</p>
                        <p class="tabular mt-1 text-px11 text-zinc-300">{typeof value === "number" ? value.toLocaleString() : "—"}</p>
                      </div>
                    {/each}
                  </div>
                {/if}
                <div class="mt-4 flex gap-2">
                  <button class="btn btn-sm" onclick={() => copy(content || responseJson, "Response copied")}><Clipboard size={10} />Copy response</button>
                  <button class="btn btn-sm" onclick={() => (view = "json")}><Braces size={10} />Inspect request</button>
                </div>
              </div>
            {:else}
              <EmptyState icon={FlaskConical} title="Ready for a real completion" description="Configure the request and send it through your LiteLLM proxy. Provider output, usage and request ID will appear here." />
            {/if}
          {:else if view === "responseJson"}
            {@render codeBlock(response ? responseJson : "No response yet. Send a real completion to inspect its JSON.", () => copy(response ? responseJson : "", "Response JSON copied"), !response)}
          {:else if view === "json"}
            {@render codeBlock(requestJson, () => copy(requestJson, "Request JSON copied"))}
          {:else if view === "curl"}
            {@render codeBlock(curl, () => copy(curl, "cURL command copied"))}
          {/if}
        </div>
      {/if}
    </section>
  </div>
</div>

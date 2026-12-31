<script lang="ts">
  import {
    AlertTriangle, Clipboard, Code2, Database, ExternalLink, KeyRound, Server,
  } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { ConnectionConfig, ModelInfo } from "../types";
  import { copyText } from "../lib/format";
  import InfoTooltip from "./InfoTooltip.svelte";

  let {
    config,
    models,
    onNotify,
  }: { config: ConnectionConfig; models: ModelInfo[]; onNotify: (message: string) => void } = $props();

  type Language = "javascript" | "python" | "curl" | "cors";
  let language = $state<Language>("javascript");
  let model = $state(untrack(() => models[0]?.name || "your-model-name"));

  $effect(() => {
    if (!models.some((item) => item.name === model)) model = models[0]?.name || "your-model-name";
  });

  const baseUrl = $derived((config.baseUrl.trim() || "http://localhost:4000").replace(/\/+$/, "").replace(/\/v1$/, ""));
  const origin = $derived(window.location.origin === "null" ? "http://localhost:5173" : window.location.origin);
  const hasAuth = $derived(Boolean(config.apiKey.trim()));

  const labels: { id: Language; label: string }[] = [
    { id: "javascript", label: "JS SDK" }, { id: "python", label: "Python" }, { id: "curl", label: "cURL" }, { id: "cors", label: "CORS env" },
  ];

  function shellQuote(value: string): string {
    return `'${value.replace(/'/g, `'"'"'`)}'`;
  }

  const snippets = $derived.by(() => {
    const sdkKey = hasAuth ? "process.env.LITELLM_API_KEY" : '"not-required"';
    const pythonKey = hasAuth ? 'os.environ["LITELLM_API_KEY"]' : '"not-required"';
    const curlPayload = shellQuote(JSON.stringify({ model, messages: [{ role: "user", content: "Hello from my app" }] }, null, 2));
    const curlLines = [
      hasAuth ? 'export LITELLM_API_KEY="sk-your-virtual-key"\n' : "# Authentication is disabled for this proxy connection.",
      `curl ${shellQuote(`${baseUrl}/v1/chat/completions`)} \\`,
      ...(hasAuth ? ['  -H "Authorization: Bearer $LITELLM_API_KEY" \\'] : []),
      '  -H "Content-Type: application/json" \\',
      `  -d ${curlPayload}`,
    ];
    return {
      javascript: `import OpenAI from "openai";\n\n// Run on your server, never expose a master key in browser code.\nconst client = new OpenAI({\n  baseURL: ${JSON.stringify(`${baseUrl}/v1`)},\n  apiKey: ${sdkKey},\n});\n\nconst response = await client.chat.completions.create({\n  model: ${JSON.stringify(model)},\n  messages: [{ role: "user", content: "Hello from my app" }],\n});\n\nconsole.log(response.choices[0].message.content);`,
      python: `import os\nfrom openai import OpenAI\n\nclient = OpenAI(\n    base_url=${JSON.stringify(`${baseUrl}/v1`)},\n    api_key=${pythonKey},\n)\n\nresponse = client.chat.completions.create(\n    model=${JSON.stringify(model)},\n    messages=[{"role": "user", "content": "Hello from my app"}],\n)\n\nprint(response.choices[0].message.content)`,
      curl: curlLines.join("\n"),
      cors: `# Add the exact dashboard origin, without a trailing slash.\n# Restart LiteLLM after changing environment variables.\nLITELLM_CORS_ORIGINS=${origin}\nLITELLM_CORS_ALLOW_CREDENTIALS=false\n\n# Optional: expose exact request cost to browser clients on\n# LiteLLM versions that support this setting.\nLITELLM_CORS_EXPOSE_HEADERS=x-litellm-response-cost,x-litellm-call-id`,
    } as Record<Language, string>;
  });

  const copy = async () => { if (await copyText(snippets[language])) onNotify(`${labels.find((item) => item.id === language)?.label} snippet copied`); };
</script>

<div class="space-y-4 p-4 sm:space-y-5 sm:p-5">
  <section class="grid grid-cols-1 gap-1.5 sm:grid-cols-3 sm:gap-2">
    {#each [{ icon: Server, title: "1. Proxy URL", text: "Reachable over HTTPS or localhost" }, { icon: KeyRound, title: "2. API key", text: "Viewer for read-only, admin for writes" }, { icon: Database, title: "3. Database", text: "Required for logs, keys and budgets" }] as item (item.title)}
      {const Icon = $derived(item.icon)}
      <div class="inset-panel flex items-center gap-2 p-2.5 sm:block sm:p-3">
        <Icon size={12} class="flex-none text-violet-300 sm:mb-2" />
        <div>
          <p class="flex items-center gap-1.5 text-px9 font-medium text-zinc-300">{item.title}<InfoTooltip text={item.text} /></p>
        </div>
      </div>
    {/each}
  </section>

  <section>
    <div class="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between sm:gap-3">
      <div>
        <h3 class="flex items-center gap-1.5 text-px10 font-medium text-zinc-300">Connect your application<InfoTooltip text="OpenAI-compatible client code using your configured gateway." /></h3>
      </div>
      <label class="w-full flex-none sm:w-[180px]">
        <span class="field-label">Model</span>
        <select class="select h-7 text-px9" bind:value={model}>
          {#if models.length}
            {#each models as item (item.id)}<option value={item.name}>{item.name}</option>{/each}
          {:else}
            <option value="your-model-name">your-model-name</option>
          {/if}
        </select>
      </label>
    </div>
    <div class="overflow-hidden rounded-lg border divider bg-app">
      <div class="flex items-center gap-2 border-b divider px-2 py-2">
        <div class="tabs-scroll min-w-0 flex-1 gap-1">
          {#each labels as item (item.id)}
            <button class={`rounded px-2 py-1 text-px9 ${language === item.id ? "bg-white/[.07] text-zinc-200" : "text-zinc-600 hover:text-zinc-300"}`} onclick={() => (language = item.id)}>{item.label}</button>
          {/each}
        </div>
        <button class="btn btn-sm flex-none" onclick={copy}><Clipboard size={10} />Copy</button>
        <InfoTooltip text={language === "cors" ? "CORS is only needed for cross-origin browser access. It is not needed for server-side SDKs or same-origin deployments. Use an exact origin allowlist in production." : hasAuth ? "The snippets contain your URL and model, but never your actual secret. Set LITELLM_API_KEY in your server environment and use a restricted virtual key for each application." : "This connection has no API key. The snippets use the OpenAI SDK placeholder credential required by client constructors and omit the Authorization header from cURL."} label="About this snippet" />
      </div>
      <pre class="max-h-72 min-h-56 overflow-auto p-3 font-mono text-px9 leading-relaxed text-zinc-400 sm:p-4">{snippets[language]}</pre>
    </div>
  </section>

  <section class="rounded-lg border border-amber-400/10 bg-amber-400/[.025] p-3">
    <p class="flex items-center gap-2 text-px9 font-medium text-amber-200"><AlertTriangle size={11} />Production security</p>
    <p class="mt-1.5 text-px9 leading-relaxed text-zinc-500">This dashboard calls management APIs directly from your browser. For a public production deployment, use a read-only role, private networking and exact CORS origins, or place a same-origin backend-for-frontend in front of LiteLLM. Never distribute a master key to end users.</p>
  </section>

  <section>
    <h3 class="mb-2 text-px10 font-medium text-zinc-300">Required permissions</h3>
    <div class="overflow-hidden rounded-lg border divider">
      <div class="grid grid-cols-[1.1fr_1fr_1fr] border-b divider bg-white/[.015] px-3 py-2 text-px8 text-zinc-600"><span>Capability</span><span>Read-only</span><span>Admin</span></div>
      {#each [["Models & playground", "/v1/models · chat", "Same"], ["Usage & request logs", "proxy_admin_viewer", "proxy_admin"], ["List virtual keys", "proxy_admin_viewer", "proxy_admin"], ["Create / update / revoke", "Not available", "/key/generate · update · delete"]] as row (row[0])}
        <div class="grid grid-cols-[1.1fr_1fr_1fr] border-b divider px-3 py-2 text-px8 last:border-0">
          <span class="text-zinc-300">{row[0]}</span><span class="text-zinc-500">{row[1]}</span><span class="text-zinc-500">{row[2]}</span>
        </div>
      {/each}
    </div>
  </section>

  <div class="flex flex-wrap items-center justify-between gap-2 border-t divider pt-4">
    <span class="flex items-center gap-1.5 text-px8 text-zinc-600"><Code2 size={10} />OpenAI-compatible `/v1` API</span>
    <a href="https://docs.litellm.ai/docs/proxy/docker_quick_start" target="_blank" rel="noreferrer" class="flex items-center gap-1 text-px9 text-violet-300 hover:text-violet-200">Official integration guide <ExternalLink size={9} /></a>
  </div>
</div>

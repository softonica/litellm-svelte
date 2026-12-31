<script lang="ts">
  import { Eye, EyeOff, Plus, Save } from "@lucide/svelte";
  import type { Credential, CredentialFieldDef, ProviderFieldDef } from "../types";
  import type { CredentialInput } from "../lib/litellm";
  import InfoTooltip from "./InfoTooltip.svelte";
  import Modal from "./Modal.svelte";

  let {
    open,
    credential,
    providerFields = [],
    onClose,
    onSave,
  }: {
    open: boolean;
    credential: Credential | null;
    providerFields?: ProviderFieldDef[];
    onClose: () => void;
    onSave: (input: CredentialInput) => Promise<void>;
  } = $props();

  interface ExtraField {
    key: string;
    label: string;
    placeholder: string;
    tooltip: string;
    required: boolean;
    fieldType: "text" | "password";
  }

  const openaiFederationFields: ExtraField[] = [
    { key: "openai_identity_provider_id", label: "Identity Provider ID", placeholder: "", tooltip: "The workload identity provider registered in your OpenAI organization that trusts the token's issuer.", required: false, fieldType: "text" },
    { key: "openai_service_account_id", label: "Service Account ID", placeholder: "", tooltip: "The OpenAI service account the verified identity acts as.", required: false, fieldType: "text" },
    { key: "openai_identity_token_file", label: "Identity Token File", placeholder: "/var/run/secrets/kubernetes.io/serviceaccount/token", tooltip: "Absolute path on the proxy host of a file holding the identity token.", required: false, fieldType: "text" },
  ];

  const anthropicFederationFields: ExtraField[] = [
    { key: "anthropic_federation_rule_id", label: "Federation Rule ID", placeholder: "fdrl_...", tooltip: "The fdrl_ id of the federation rule from the Claude Console.", required: false, fieldType: "text" },
    { key: "anthropic_organization_id", label: "Organization ID", placeholder: "", tooltip: "The Anthropic organization the federation rule belongs to.", required: false, fieldType: "text" },
    { key: "anthropic_service_account_id", label: "Service Account ID", placeholder: "svac_...", tooltip: "The svac_ id the federation rule targets.", required: false, fieldType: "text" },
    { key: "anthropic_federation_workspace_id", label: "Workspace ID", placeholder: "wrkspc_... or default", tooltip: "The wrkspc_ id to mint tokens for, or 'default'.", required: false, fieldType: "text" },
    { key: "anthropic_identity_token_file", label: "Identity Token File", placeholder: "/var/run/secrets/kubernetes.io/serviceaccount/token", tooltip: "Absolute path on the proxy host of a file holding the identity token.", required: false, fieldType: "text" },
    { key: "anthropic_identity_token", label: "Identity Token Reference", placeholder: "oidc/env/VAR_NAME", tooltip: "An oidc/ secret reference the proxy resolves on each exchange.", required: false, fieldType: "text" },
  ];

  let credentialName = $state("");
  let displayName = $state("");
  let provider = $state("");
  let authMethod = $state<"api_key" | "federation">("api_key");
  let values = $state<Record<string, string>>({});
  let originalValues = $state<Record<string, string>>({});
  let showSecrets = $state<Record<string, boolean>>({});
  let busy = $state(false);
  let error = $state("");

  const sortedProviders = $derived([...providerFields].sort((a, b) => a.providerDisplayName.localeCompare(b.providerDisplayName)));
  const selectedProvider = $derived(providerFields.find((item) => item.provider.toLowerCase() === provider.toLowerCase()) || null);
  const providerKind = $derived(provider.toLowerCase() === "openai" ? "openai" : provider.toLowerCase() === "anthropic" ? "anthropic" : null);
  const federationFields = $derived(authMethod === "federation" ? (providerKind === "openai" ? openaiFederationFields : providerKind === "anthropic" ? anthropicFederationFields : []) : []);
  const visibleFields = $derived(
    selectedProvider
      ? selectedProvider.credentialFields.filter((field) => (authMethod === "federation" ? field.key !== "api_key" : true))
      : [],
  );

  function defaultsFor(providerDef: ProviderFieldDef | null): Record<string, string> {
    const next: Record<string, string> = {};
    providerDef?.credentialFields.forEach((field) => {
      next[field.key] = field.defaultValue ?? "";
    });
    return next;
  }

  $effect(() => {
    if (!open) return;
    error = "";
    showSecrets = {};
    if (credential) {
      const rawInfo = (credential.raw.credential_info && typeof credential.raw.credential_info === "object" ? credential.raw.credential_info : {}) as Record<string, unknown>;
      const storedProvider = typeof rawInfo.custom_llm_provider === "string" ? rawInfo.custom_llm_provider : credential.provider;
      const existingValues: Record<string, string> = {};
      Object.entries(credential.values || {}).forEach(([key, value]) => {
        existingValues[key] = value === null || value === undefined ? "" : String(value);
      });
      credentialName = credential.name;
      displayName = credential.displayName;
      provider = storedProvider || "";
      values = { ...existingValues };
      originalValues = { ...existingValues };
      const hasApiKey = Boolean(existingValues.api_key);
      const hasFederation = Object.keys(existingValues).some((key) => key.startsWith("openai_") || key.startsWith("anthropic_"));
      authMethod = !hasApiKey && hasFederation ? "federation" : "api_key";
    } else {
      credentialName = "";
      displayName = "";
      provider = "";
      authMethod = "api_key";
      values = {};
      originalValues = {};
    }
  });

  const handleProviderChange = (event: Event) => {
    const nextProvider = (event.currentTarget as HTMLSelectElement).value;
    provider = nextProvider;
    const def = providerFields.find((item) => item.provider === nextProvider) || null;
    values = defaultsFor(def);
    if (authMethod === "federation" && nextProvider.toLowerCase() !== "openai" && nextProvider.toLowerCase() !== "anthropic") authMethod = "api_key";
  };

  const toggleSecret = (key: string) => {
    showSecrets = { ...showSecrets, [key]: !showSecrets[key] };
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!credentialName.trim()) { error = "Credential name is required"; return; }
    if (!provider.trim()) { error = "Provider is required"; return; }
    if (authMethod === "federation" && !providerKind) { error = "Workload identity federation hanya didukung untuk provider OpenAI dan Anthropic."; return; }
    const missing = visibleFields.find((field) => field.required && !String(values[field.key] ?? "").trim() && !originalValues[field.key]);
    if (missing) { error = `${missing.label} is required`; return; }

    const currentValues: Record<string, string> = {};
    Object.entries(values).forEach(([key, value]) => {
      const trimmed = value.trim();
      if (trimmed) currentValues[key] = trimmed;
    });

    let credentialValues: Record<string, string>;
    let credentialValuesToDelete: string[] | undefined;
    if (credential) {
      credentialValues = {};
      Object.entries(currentValues).forEach(([key, value]) => {
        if (originalValues[key] !== value) credentialValues[key] = value;
      });
      const toDelete = Object.keys(originalValues).filter((key) => !(key in currentValues));
      credentialValuesToDelete = toDelete.length ? toDelete : undefined;
    } else {
      credentialValues = currentValues;
    }

    busy = true;
    error = "";
    try {
      await onSave({
        name: credentialName.trim(),
        displayName: displayName.trim() || credentialName.trim(),
        provider: provider.trim(),
        credentialValues,
        credentialValuesToDelete,
        originalName: credential?.name,
      });
      onClose();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : "Gagal menyimpan credential";
    } finally {
      busy = false;
    }
  };
</script>

{#snippet helpIcon(tooltip: string | null | undefined)}
  {#if tooltip}<InfoTooltip text={tooltip} size={12} />{/if}
{/snippet}

{#snippet fieldInput(field: CredentialFieldDef)}
  <label class="block">
    <span class="mb-1.5 flex items-center gap-1.5 text-px11 text-zinc-200">
      {field.label}
      {@render helpIcon(field.tooltip)}
      {#if field.required}<span class="text-px9 text-red-300">Required</span>{/if}
    </span>
    {#if field.fieldType === "select" && field.options?.length}
      <select class="select h-9 text-px11" value={values[field.key] ?? field.defaultValue ?? ""} onchange={(event) => (values = { ...values, [field.key]: event.currentTarget.value })}>
        {#if !field.required}<option value="">Select…</option>{/if}
        {#each field.options as option (option)}<option value={option}>{option}</option>{/each}
      </select>
    {:else if field.fieldType === "textarea" || field.fieldType === "upload"}
      <textarea class="textarea font-mono text-px10" rows="4" placeholder={field.placeholder || (field.fieldType === "upload" ? "Paste JSON file contents" : "")} value={values[field.key] ?? ""} oninput={(event) => (values = { ...values, [field.key]: event.currentTarget.value })}></textarea>
    {:else if field.fieldType === "password"}
      <div class="relative">
        <input class="input h-9 pr-9 font-mono text-px11" type={showSecrets[field.key] ? "text" : "password"} autocomplete="off" placeholder={field.placeholder || ""} value={values[field.key] ?? ""} oninput={(event) => (values = { ...values, [field.key]: event.currentTarget.value })} />
        <button type="button" class="absolute right-3 top-2.5 text-zinc-500 hover:text-zinc-300" onclick={() => toggleSecret(field.key)} aria-label={showSecrets[field.key] ? "Hide value" : "Show value"}>
          {#if showSecrets[field.key]}<EyeOff size={14} />{:else}<Eye size={14} />{/if}
        </button>
      </div>
    {:else}
      <input class="input h-9 text-px11" type="text" placeholder={field.placeholder || ""} value={values[field.key] ?? ""} oninput={(event) => (values = { ...values, [field.key]: event.currentTarget.value })} />
    {/if}
  </label>
{/snippet}

<Modal
  {open}
  onClose={() => !busy && onClose()}
  title={credential ? "Edit Credential" : "Add New Credential"}
  width="max-w-xl"
>
  <form onsubmit={submit}>
    <div class="space-y-4 p-4 sm:p-5">
      <label class="block">
        <span class="mb-1.5 block text-px11 text-zinc-200">Credential Name:</span>
        <input class="input h-9 text-px11" placeholder="Unique name that models reference this credential by" bind:value={credentialName} />
      </label>

      <label class="block">
        <span class="mb-1.5 block text-px11 text-zinc-200">Display Name:</span>
        <input class="input h-9 text-px11" placeholder="e.g. Production OpenAI" bind:value={displayName} />
      </label>

      <label class="block">
        <span class="mb-1.5 flex items-center gap-1.5 text-px11 text-zinc-200">
          Provider:
          <InfoTooltip text="Helper to auto-populate provider specific fields." />
        </span>
        <select class="select h-9 text-px11" value={provider} onchange={handleProviderChange}>
          <option value="" disabled>Select a provider</option>
          {#each sortedProviders as item (item.provider)}
            <option value={item.provider}>{item.providerDisplayName}</option>
          {/each}
          {#if provider && !selectedProvider}
            <option value={provider}>{provider}</option>
          {/if}
        </select>
      </label>

      <label class="block">
        <span class="mb-1.5 flex items-center gap-1.5 text-px11 text-zinc-200">
          Authentication:
          <InfoTooltip text="Workload identity federation exchanges an identity token for a short-lived access token from the provider, so no API key is stored." />
        </span>
        <select class="select h-9 text-px11" bind:value={authMethod}>
          <option value="api_key">API key</option>
          <option value="federation" disabled={!providerKind}>Workload identity federation</option>
        </select>

      </label>

      {#if !provider}
        <p class="rounded-lg border divider bg-white/[.015] p-3 text-px10 text-zinc-500">Pilih provider terlebih dahulu untuk menampilkan field kredensial yang sesuai.</p>
      {:else}
        {#each visibleFields as field (field.key)}
          {@render fieldInput(field)}
        {/each}
        {#if authMethod === "federation" && federationFields.length}
          <div class="space-y-3.5 rounded-lg border divider bg-white/[.012] p-3">
            <p class="text-px10 font-medium text-zinc-300">{providerKind === "openai" ? "OpenAI workload identity federation" : "Anthropic workload identity federation"}</p>
            {#each federationFields as field (field.key)}
              <label class="block">
                <span class="mb-1.5 flex items-center gap-1.5 text-px11 text-zinc-200">{field.label}{@render helpIcon(field.tooltip)}</span>
                <input class="input h-9 text-px11" type={field.fieldType} placeholder={field.placeholder} value={values[field.key] ?? ""} oninput={(event) => (values = { ...values, [field.key]: event.currentTarget.value })} />
              </label>
            {/each}
          </div>
        {/if}
      {/if}

      {#if error}<p class="rounded-md border border-red-400/10 bg-red-400/[.05] p-2.5 text-px10 text-red-300">{error}</p>{/if}
    </div>
    <footer class="flex flex-wrap items-center justify-between gap-3 border-t divider px-4 py-3 sm:px-5">
      <a href="https://docs.litellm.ai/" target="_blank" rel="noreferrer" class="text-px10 text-zinc-400 hover:text-violet-300">Need Help?</a>
      <div class="flex flex-col-reverse gap-2 sm:flex-row">
        <button type="button" class="btn" onclick={onClose} disabled={busy}>Cancel</button>
        <button class="btn btn-primary" type="submit" disabled={busy}>
          {#if busy}<span class="h-3 w-3 animate-spin rounded-full border border-black/30 border-t-black"></span>{credential ? "Updating…" : "Adding…"}
          {:else if credential}<Save size={12} />Update Credential
          {:else}<Plus size={12} />Add Credential{/if}
        </button>
      </div>
    </footer>
  </form>
</Modal>

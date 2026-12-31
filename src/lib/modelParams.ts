/**
 * Catalog of LiteLLM model parameters.
 *
 * Sources used to keep names/types aligned with the proxy:
 * - https://docs.litellm.ai/docs/proxy/model_management
 * - litellm/types/router.py: GenericLiteLLMParams, LiteLLM_Params, ModelInfo
 * - litellm/types/utils.py: ModelInfoBase, MirroredPricingParams
 *
 * Existing keys that are not listed here are still rendered and editable as custom rows,
 * so provider-specific or newly added LiteLLM params are not lost.
 */
export type ParamKind =
  | "text"
  | "password"
  | "number"
  | "integer"
  | "boolean"
  | "stringList"
  | "json"
  | "select"
  | "numberOrEnv"
  | "pricePerMillion";

export interface ParamDefinition {
  key: string;
  label: string;
  group: string;
  kind: ParamKind;
  hint: string;
  placeholder?: string;
  options?: string[];
}

export interface ParamGroup {
  id: string;
  label: string;
  hint?: string;
}

/** Pricing keys LiteLLM mirrors from litellm_params into model_info. Keep both blobs in sync. */
export const MIRRORED_PRICING_KEYS = new Set([
  "input_cost_per_character",
  "output_cost_per_character",
  "cache_read_input_token_cost",
  "explicit_cache_read_input_token_cost",
  "cache_creation_input_token_cost",
  "tiered_pricing",
]);

/** Keys edited by the dedicated form controls, so they are not repeated in the JSON-style editors. */
export const MODEL_PARAM_EXCLUDE = [
  "model",
  "api_key",
  "api_base",
  "litellm_credential_name",
  "custom_llm_provider",
  "input_cost_per_token",
  "output_cost_per_token",
];

/** Keys edited by the dedicated form controls or rendered by the reasoning control. */
export const MODEL_INFO_EXCLUDE = [
  "id",
  "blocked",
  "mode",
  "input_cost_per_token",
  "output_cost_per_token",
  "max_input_tokens",
  "max_output_tokens",
  "supports_reasoning",
  "reasoning_effort_levels",
  "default_reasoning_effort",
  "reasoning_effort_rounding",
];

/** Server-managed fields returned by /v2/model/info. Never send these back as user configuration. */
export const SERVER_MANAGED_INFO_KEYS = [
  "id",
  "db_model",
  "key",
  "pricing_overrides",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
  "litellm_provider",
  "supported_openai_params",
];

export const MODEL_MODES = [
  "chat",
  "completion",
  "embedding",
  "image_generation",
  "audio_transcription",
  "audio_speech",
  "responses",
  "rerank",
  "ocr",
  "extraction",
  "decisions",
  "realtime",
];

export const LITELLM_PROVIDERS = [
  "openai",
  "azure",
  "azure_ai",
  "anthropic",
  "gemini",
  "vertex_ai",
  "bedrock",
  "sagemaker",
  "mistral",
  "groq",
  "cohere",
  "deepseek",
  "openrouter",
  "xai",
  "ollama",
  "hosted_vllm",
  "together_ai",
  "fireworks_ai",
  "databricks",
  "watsonx",
];

export const PARAM_GROUPS: ParamGroup[] = [
  { id: "limits", label: "Rate limits & routing" },
  { id: "timeouts", label: "Timeouts & retries" },
  { id: "provider", label: "Provider & credentials" },
  { id: "federation", label: "Workload identity federation" },
  { id: "storage", label: "Files, batches & object storage" },
  { id: "behavior", label: "Request behavior" },
  { id: "budget", label: "Deployment budget" },
  { id: "auto", label: "Auto / complexity routers" },
  { id: "vector", label: "Vector stores" },
  { id: "custom", label: "Custom parameters" },
];

export const INFO_GROUPS: ParamGroup[] = [
  { id: "identity", label: "Identity & access" },
  { id: "limits", label: "Tokens & pricing" },
  { id: "capabilities", label: "Model capabilities" },
  { id: "status", label: "Routing & status" },
  { id: "custom", label: "Custom metadata" },
];

export const LITELLM_PARAM_DEFS: ParamDefinition[] = [
  // Rate limits & routing
  { key: "rpm", label: "Requests per minute", group: "limits", kind: "integer", hint: "Batas request per menit untuk deployment ini. Dipakai router untuk usage-aware routing dan pre-call check." },
  { key: "tpm", label: "Tokens per minute", group: "limits", kind: "integer", hint: "Batas token per menit untuk deployment ini." },
  { key: "itpm", label: "Input tokens per minute", group: "limits", kind: "integer", hint: "Batas token input per menit (subset dari tpm)." },
  { key: "otpm", label: "Output tokens per minute", group: "limits", kind: "integer", hint: "Batas token output per menit (subset dari tpm)." },
  { key: "rpd", label: "Requests per day", group: "limits", kind: "integer", hint: "Batas request per hari. Reset mengikuti daily_reset_time (UTC)." },
  { key: "tpd", label: "Tokens per day", group: "limits", kind: "integer", hint: "Batas token per hari. Reset mengikuti daily_reset_time (UTC)." },
  { key: "daily_reset_time", label: "Daily reset time (UTC)", group: "limits", kind: "text", placeholder: "00:00", hint: "Jam reset rpd/tpd dalam format HH:MM UTC. Default tengah malam UTC." },
  { key: "tpm_counts_cached_tokens", label: "Count cached tokens in TPM", group: "limits", kind: "boolean", hint: "Hitung cache-hit tokens terhadap tpm." },
  { key: "max_parallel_requests", label: "Max parallel requests", group: "limits", kind: "integer", hint: "Batas konkurensi request untuk deployment ini." },
  { key: "default_api_key_rpm_limit", label: "Default key RPM", group: "limits", kind: "integer", hint: "RPM default untuk API key yang memakai deployment ini bila key tidak punya limit model-specific." },
  { key: "default_api_key_tpm_limit", label: "Default key TPM", group: "limits", kind: "integer", hint: "TPM default untuk API key yang memakai deployment ini bila key tidak punya limit model-specific." },
  { key: "weight", label: "Simple-shuffle weight", group: "limits", kind: "number", hint: "Bobot deployment pada strategi simple-shuffle. Semakin besar semakin sering dipilih." },
  { key: "order", label: "In-group priority", group: "limits", kind: "integer", hint: "Prioritas deployment di dalam model group. Angka lebih kecil dicoba lebih dulu." },
  { key: "cooldown_time", label: "Cooldown (seconds)", group: "limits", kind: "number", hint: "Override cooldown deployment setelah error. Menang atas header Retry-After dan setting router." },
  { key: "tags", label: "Routing tags", group: "limits", kind: "stringList", hint: "Tag untuk tag-based routing. Satu tag per baris." },
  { key: "tag_regex", label: "Header tag regex", group: "limits", kind: "json", hint: "Array regex yang dicocokkan ke header request untuk tag routing. Contoh: [\"^User-Agent:\\\\s*claude-code\\\\/\"]." },

  // Timeouts & retries
  { key: "timeout", label: "Request timeout", group: "timeouts", kind: "numberOrEnv", placeholder: "600 atau os.environ/TIMEOUT", hint: "Timeout total respons dalam detik. String dipakai sebagai referensi os.environ/." },
  { key: "stream_timeout", label: "Stream timeout", group: "timeouts", kind: "numberOrEnv", placeholder: "600 atau os.environ/STREAM_TIMEOUT", hint: "Timeout antar-chunk saat streaming dalam detik." },
  { key: "stream_ttft_timeout", label: "Stream time-to-first-token", group: "timeouts", kind: "numberOrEnv", placeholder: "30", hint: "Batas waktu sampai output pertama pada stream sebelum retry/fallback." },
  { key: "keepalive_timeout", label: "Keepalive timeout", group: "timeouts", kind: "number", hint: "Batas idle untuk koneksi keepalive (detik)." },
  { key: "keepalive_seconds", label: "Keepalive interval", group: "timeouts", kind: "number", hint: "Interval heartbeat keepalive (detik)." },
  { key: "allow_client_keepalive_override", label: "Allow client keepalive override", group: "timeouts", kind: "boolean", hint: "Izinkan client mengaktifkan keepalive lewat request. Default false." },
  { key: "max_retries", label: "Max retries", group: "timeouts", kind: "integer", hint: "Jumlah retry maksimum untuk request yang diarahkan ke deployment ini." },
  { key: "num_retries", label: "Router num retries", group: "timeouts", kind: "integer", hint: "Jumlah retry router untuk request yang mendarat di deployment ini." },
  { key: "timeout_by_service_tier", label: "Timeout by service tier", group: "timeouts", kind: "json", hint: "Mapping service_tier ke timeout detik. Contoh: {\"flex\": 900}." },
  { key: "stream_timeout_by_service_tier", label: "Stream timeout by service tier", group: "timeouts", kind: "json", hint: "Mapping service_tier ke stream timeout detik." },

  // Provider & credentials
  { key: "custom_llm_provider", label: "Custom LLM provider", group: "provider", kind: "text", placeholder: "openai", hint: "Override provider yang biasanya dideteksi dari prefix litellm_params.model." },
  { key: "api_version", label: "API version", group: "provider", kind: "text", hint: "Versi API provider, misalnya Azure 2023-12-01-preview." },
  { key: "organization", label: "Organization", group: "provider", kind: "text", hint: "Organization ID provider (khususnya OpenAI)." },
  { key: "region_name", label: "Region", group: "provider", kind: "text", hint: "Region provider untuk deployment ini." },
  { key: "workspace_id", label: "Workspace ID", group: "provider", kind: "text", hint: "Workspace provider (mis. Databricks) untuk deployment ini." },
  { key: "provider_affinity_header", label: "Provider affinity header", group: "provider", kind: "text", hint: "Nama header yang dipakai untuk provider affinity routing." },
  { key: "check_provider_endpoint", label: "Check provider endpoint", group: "provider", kind: "boolean", hint: "Validasi endpoint provider saat deployment dimuat." },
  { key: "responses_api_version", label: "Responses API version", group: "provider", kind: "text", hint: "Versi Responses API untuk provider yang memerlukannya." },
  { key: "azure_ad_token", label: "Azure AD token", group: "provider", kind: "password", hint: "Token Azure AD statis. Dapat berupa referensi os.environ/." },
  { key: "tenant_id", label: "Azure tenant ID", group: "provider", kind: "text", hint: "Tenant ID untuk Azure OAuth." },
  { key: "client_id", label: "OAuth client ID", group: "provider", kind: "text", hint: "Client ID untuk Azure OAuth." },
  { key: "client_secret", label: "OAuth client secret", group: "provider", kind: "password", hint: "Client secret untuk Azure OAuth." },
  { key: "azure_scope", label: "Azure scope", group: "provider", kind: "text", hint: "Scope OAuth Azure, mis. https://cognitiveservices.azure.com/.default." },
  { key: "azure_username", label: "Azure username", group: "provider", kind: "text", hint: "Username untuk Azure OAuth." },
  { key: "azure_password", label: "Azure password", group: "provider", kind: "password", hint: "Password untuk Azure OAuth." },
  { key: "vertex_project", label: "Vertex project", group: "provider", kind: "text", hint: "Google Cloud project ID untuk Vertex AI." },
  { key: "vertex_location", label: "Vertex location", group: "provider", kind: "text", hint: "Region Vertex AI, mis. us-central1." },
  { key: "vertex_credentials", label: "Vertex credentials", group: "provider", kind: "text", placeholder: "/path/service-account.json atau JSON", hint: "Path service account JSON atau JSON credentials untuk Vertex AI." },
  { key: "aws_access_key_id", label: "AWS access key ID", group: "provider", kind: "text", hint: "AWS access key ID untuk Bedrock/SageMaker." },
  { key: "aws_secret_access_key", label: "AWS secret access key", group: "provider", kind: "password", hint: "AWS secret access key. Dapat berupa referensi os.environ/." },
  { key: "aws_session_token", label: "AWS session token", group: "provider", kind: "password", hint: "AWS session token untuk temporary credentials." },
  { key: "aws_region_name", label: "AWS region", group: "provider", kind: "text", hint: "Region AWS untuk Bedrock/SageMaker." },
  { key: "aws_session_name", label: "AWS session name", group: "provider", kind: "text", hint: "Nama session saat AssumeRole." },
  { key: "aws_profile_name", label: "AWS profile name", group: "provider", kind: "text", hint: "Profil AWS dari ~/.aws/credentials." },
  { key: "aws_role_name", label: "AWS role ARN", group: "provider", kind: "text", hint: "Role yang di-AssumeRole untuk mengakses Bedrock/S3." },
  { key: "aws_web_identity_token", label: "AWS web identity token", group: "provider", kind: "password", hint: "Token OIDC untuk workload identity federation AWS. Format oidc/<source>/<audience>." },
  { key: "aws_external_id", label: "AWS external ID", group: "provider", kind: "text", hint: "External ID untuk AssumeRole." },
  { key: "aws_bedrock_runtime_endpoint", label: "Bedrock runtime endpoint", group: "provider", kind: "text", hint: "Endpoint runtime Bedrock kustom." },
  { key: "watsonx_region_name", label: "watsonx region", group: "provider", kind: "text", hint: "Region IBM watsonx." },
  { key: "anthropic_auth_type", label: "Anthropic auth type", group: "provider", kind: "select", options: ["api_key", "claude_subscription"], hint: "Metode autentikasi Anthropic." },
  { key: "oauth_client_credentials", label: "Use OAuth client credentials", group: "provider", kind: "boolean", hint: "Aktifkan alur OAuth client credentials untuk provider." },
  { key: "oauth_token_url", label: "OAuth token URL", group: "provider", kind: "text", hint: "Endpoint token OAuth provider." },
  { key: "oauth_client_id", label: "OAuth client ID", group: "provider", kind: "text", hint: "Client ID untuk OAuth provider." },
  { key: "oauth_client_secret", label: "OAuth client secret", group: "provider", kind: "password", hint: "Client secret untuk OAuth provider." },
  { key: "oauth_scope", label: "OAuth scope", group: "provider", kind: "text", hint: "Scope OAuth provider." },

  // Behavior
  { key: "drop_params", label: "Drop unsupported params", group: "behavior", kind: "boolean", hint: "Buang parameter yang tidak didukung provider alih-alih mengembalikan error." },
  { key: "merge_reasoning_content_in_choices", label: "Merge reasoning in choices", group: "behavior", kind: "boolean", hint: "Gabungkan reasoning content ke choices pada respons." },
  { key: "use_in_pass_through", label: "Use in pass-through", group: "behavior", kind: "boolean", hint: "Izinkan deployment dipakai oleh pass-through endpoint." },
  { key: "use_litellm_proxy", label: "Use LiteLLM proxy", group: "behavior", kind: "boolean", hint: "Route request melalui LiteLLM proxy internal." },
  { key: "use_chat_completions_api", label: "Use Chat Completions API", group: "behavior", kind: "boolean", hint: "Paksa bridge Responses API ke Chat Completions API." },
  { key: "use_xai_oauth", label: "Use xAI OAuth", group: "behavior", kind: "boolean", hint: "Pakai kredensial xAI OAuth tersimpan bila API key xAI tidak ada." },
  { key: "chatgpt_auth_file", label: "ChatGPT auth file", group: "behavior", kind: "text", hint: "Path auth.json ChatGPT OAuth untuk deployment ini." },
  { key: "mock_response", label: "Mock response", group: "behavior", kind: "text", hint: "Respons palsu untuk testing tanpa memanggil provider." },
  { key: "max_file_size_mb", label: "Max file size (MB)", group: "behavior", kind: "number", hint: "Batas ukuran file yang boleh diunggah ke deployment ini." },
  { key: "configurable_clientside_auth_params", label: "Client-side auth params", group: "behavior", kind: "json", hint: "Array parameter auth yang boleh diatur client. Format JSON." },

  // Budget & tags
  { key: "max_budget", label: "Deployment max budget (USD)", group: "budget", kind: "number", hint: "Budget maksimum deployment ini dalam USD." },
  { key: "budget_duration", label: "Budget duration", group: "budget", kind: "text", placeholder: "30d", hint: "Periode reset budget, mis. 30d, 1mo, 24h." },

  // Auto / complexity routers
  { key: "auto_router_config", label: "Auto router config", group: "auto", kind: "json", hint: "Konfigurasi semantic auto-router (JSON)." },
  { key: "auto_router_config_path", label: "Auto router config path", group: "auto", kind: "text", hint: "Path file konfigurasi auto-router." },
  { key: "auto_router_default_model", label: "Auto router default model", group: "auto", kind: "text", hint: "Model fallback bila classifier tidak menemukan route." },
  { key: "auto_router_embedding_model", label: "Auto router embedding model", group: "auto", kind: "text", hint: "Model embedding untuk semantic auto-router." },
  { key: "auto_router_max_input_chars", label: "Auto router max input chars", group: "auto", kind: "integer", hint: "Batas karakter input yang dikirim ke classifier." },
  { key: "auto_router_routing_compression", label: "Auto router routing compression", group: "auto", kind: "text", hint: "Kebijakan compression untuk hop routing auto-router." },
  { key: "auto_router_model_compression", label: "Auto router model compression", group: "auto", kind: "text", hint: "Kebijakan compression untuk hop model auto-router." },
  { key: "switchyard_router_config", label: "Switchyard router config", group: "auto", kind: "json", hint: "Konfigurasi switchyard auto-router (JSON)." },
  { key: "complexity_router_config", label: "Complexity router config", group: "auto", kind: "json", hint: "Konfigurasi complexity router (JSON)." },
  { key: "complexity_router_default_model", label: "Complexity router default model", group: "auto", kind: "text", hint: "Model fallback complexity router." },
  { key: "adaptive_router_config", label: "Adaptive router config", group: "auto", kind: "json", hint: "Konfigurasi adaptive router (JSON)." },
  { key: "adaptive_router_default_model", label: "Adaptive router default model", group: "auto", kind: "text", hint: "Model fallback adaptive router." },
  { key: "quality_router_config", label: "Quality router config", group: "auto", kind: "json", hint: "Konfigurasi quality router (JSON)." },
  { key: "quality_router_default_model", label: "Quality router default model", group: "auto", kind: "text", hint: "Model fallback quality router." },

  // Workload identity federation
  { key: "anthropic_federation_rule_id", label: "Anthropic federation rule ID", group: "federation", kind: "text", hint: "Rule ID untuk Anthropic workload identity federation." },
  { key: "anthropic_organization_id", label: "Anthropic organization ID", group: "federation", kind: "text", hint: "Organization ID Anthropic untuk federation." },
  { key: "anthropic_service_account_id", label: "Anthropic service account ID", group: "federation", kind: "text", hint: "Service account ID Anthropic untuk federation." },
  { key: "anthropic_federation_workspace_id", label: "Anthropic federation workspace ID", group: "federation", kind: "text", hint: "Workspace ID untuk Anthropic federation." },
  { key: "anthropic_identity_token_file", label: "Anthropic identity token file", group: "federation", kind: "text", hint: "Path file identity token Anthropic." },
  { key: "anthropic_identity_token", label: "Anthropic identity token", group: "federation", kind: "password", hint: "Identity token Anthropic untuk federation." },
  { key: "anthropic_identity_source", label: "Anthropic identity source", group: "federation", kind: "text", hint: "Sumber identity token Anthropic." },
  { key: "anthropic_issuer_url", label: "Anthropic issuer URL", group: "federation", kind: "text", hint: "Issuer URL untuk Anthropic federation." },
  { key: "anthropic_issuer_subject", label: "Anthropic issuer subject", group: "federation", kind: "text", hint: "Subject issuer Anthropic federation." },
  { key: "anthropic_issuer_audience", label: "Anthropic issuer audience", group: "federation", kind: "text", hint: "Audience issuer Anthropic federation." },
  { key: "anthropic_issuer_ttl_seconds", label: "Anthropic issuer TTL", group: "federation", kind: "integer", hint: "TTL token issuer Anthropic dalam detik." },
  { key: "anthropic_issuer_signing_key_ref", label: "Anthropic signing key ref", group: "federation", kind: "text", hint: "Referensi signing key untuk issuer Anthropic." },
  { key: "anthropic_keycloak_token_url", label: "Anthropic Keycloak token URL", group: "federation", kind: "text", hint: "Endpoint token Keycloak untuk Anthropic federation." },
  { key: "anthropic_keycloak_client_id", label: "Anthropic Keycloak client ID", group: "federation", kind: "text", hint: "Client ID Keycloak Anthropic." },
  { key: "anthropic_keycloak_auth_method", label: "Anthropic Keycloak auth method", group: "federation", kind: "text", hint: "Metode auth Keycloak Anthropic." },
  { key: "anthropic_keycloak_client_secret_ref", label: "Anthropic Keycloak secret ref", group: "federation", kind: "text", hint: "Referensi client secret Keycloak Anthropic." },
  { key: "anthropic_keycloak_scope", label: "Anthropic Keycloak scope", group: "federation", kind: "text", hint: "Scope Keycloak Anthropic." },
  { key: "anthropic_disable_workload_identity_federation", label: "Disable Anthropic WIF", group: "federation", kind: "boolean", hint: "Matikan workload identity federation untuk deployment Anthropic ini." },
  { key: "openai_identity_provider_id", label: "OpenAI identity provider ID", group: "federation", kind: "text", hint: "Identity provider ID untuk OpenAI workload identity federation." },
  { key: "openai_service_account_id", label: "OpenAI service account ID", group: "federation", kind: "text", hint: "Service account ID OpenAI untuk federation." },
  { key: "openai_identity_token_file", label: "OpenAI identity token file", group: "federation", kind: "text", hint: "Path file identity token OpenAI." },
  { key: "token_exchange_endpoint", label: "Token exchange endpoint", group: "federation", kind: "text", hint: "Endpoint token exchange untuk workload identity." },
  { key: "token_exchange_profile", label: "Token exchange profile", group: "federation", kind: "text", hint: "Profil token exchange." },
  { key: "token_exchange_scope", label: "Token exchange scope", group: "federation", kind: "text", hint: "Scope token exchange." },
  { key: "token_exchange_audience", label: "Token exchange audience", group: "federation", kind: "text", hint: "Audience token exchange." },
  { key: "github_copilot_app_id", label: "GitHub Copilot app ID", group: "federation", kind: "text", hint: "App ID GitHub Copilot." },
  { key: "github_copilot_app_installation_id", label: "GitHub Copilot installation ID", group: "federation", kind: "text", hint: "Installation ID GitHub Copilot." },
  { key: "github_copilot_app_private_key_ref", label: "GitHub Copilot private key ref", group: "federation", kind: "text", hint: "Referensi private key GitHub Copilot." },
  { key: "github_copilot_app_private_key", label: "GitHub Copilot private key", group: "federation", kind: "password", hint: "Private key GitHub Copilot." },

  // Files, batches & object storage
  { key: "gcs_bucket_name", label: "GCS bucket name", group: "storage", kind: "text", hint: "Bucket Google Cloud Storage untuk file/batch." },
  { key: "bucket_name", label: "Bucket name", group: "storage", kind: "text", hint: "Nama bucket generik untuk file/batch." },
  { key: "allow_legacy_cloud_file_ids", label: "Allow legacy cloud file IDs", group: "storage", kind: "boolean", hint: "Izinkan file ID format lama dari cloud storage." },
  { key: "s3_bucket_name", label: "S3 bucket name", group: "storage", kind: "text", hint: "Bucket S3 untuk file/batch." },
  { key: "s3_endpoint_url", label: "S3 endpoint URL", group: "storage", kind: "text", hint: "Endpoint S3 kustom (mis. MinIO)." },
  { key: "s3_region_name", label: "S3 region", group: "storage", kind: "text", hint: "Region bucket S3." },
  { key: "s3_access_key_id", label: "S3 access key ID", group: "storage", kind: "text", hint: "Access key ID untuk S3." },
  { key: "s3_secret_access_key", label: "S3 secret access key", group: "storage", kind: "password", hint: "Secret access key untuk S3." },
  { key: "s3_encryption_key_id", label: "S3 encryption key ID", group: "storage", kind: "text", hint: "KMS key ID untuk enkripsi bucket S3." },
  { key: "s3_bucket_owner", label: "S3 bucket owner", group: "storage", kind: "text", hint: "AWS account ID pemilik bucket S3." },
  { key: "aws_batch_role_arn", label: "AWS batch role ARN", group: "storage", kind: "text", hint: "Role ARN untuk operasi batch AWS." },
  { key: "s3_output_bucket_name", label: "S3 output bucket", group: "storage", kind: "text", hint: "Bucket S3 untuk output batch." },
  { key: "aws_sts_endpoint", label: "AWS STS endpoint", group: "storage", kind: "text", hint: "Endpoint STS kustom (mis. VPC endpoint)." },
  { key: "aws_session_tags", label: "AWS session tags", group: "storage", kind: "json", hint: "Session tags untuk AssumeRole (JSON array)." },
  { key: "aws_bedrock_control_plane_endpoint", label: "Bedrock control plane endpoint", group: "storage", kind: "text", hint: "Endpoint control plane Bedrock kustom." },
  { key: "aws_bedrock_control_plane_regional_fallback", label: "Bedrock control plane regional fallback", group: "storage", kind: "boolean", hint: "Fallback ke endpoint control plane regional." },
  { key: "aws_bedrock_project_id", label: "Bedrock project ID", group: "storage", kind: "text", hint: "Project ID untuk Bedrock." },
  { key: "bedrock_tags", label: "Bedrock tags", group: "storage", kind: "json", hint: "Tag yang dikirim ke Bedrock (JSON array)." },

  // Vector stores
  { key: "vector_store_id", label: "Vector store ID", group: "vector", kind: "text", hint: "ID vector store untuk deployment ini." },
  { key: "milvus_text_field", label: "Milvus text field", group: "vector", kind: "text", hint: "Nama field teks Milvus." },
  { key: "milvus_db_name", label: "Milvus database name", group: "vector", kind: "text", hint: "Nama database Milvus." },
  { key: "milvus_partition_names", label: "Milvus partitions", group: "vector", kind: "stringList", hint: "Daftar partition Milvus. Satu per baris." },
  { key: "valkey_host", label: "Valkey host", group: "vector", kind: "text", hint: "Host Valkey untuk vector store." },
  { key: "valkey_port", label: "Valkey port", group: "vector", kind: "integer", hint: "Port Valkey." },
  { key: "valkey_password", label: "Valkey password", group: "vector", kind: "password", hint: "Password Valkey." },
  { key: "valkey_ssl", label: "Valkey SSL", group: "vector", kind: "boolean", hint: "Gunakan TLS ke Valkey." },
  { key: "valkey_text_field", label: "Valkey text field", group: "vector", kind: "text", hint: "Nama field teks Valkey." },
  { key: "valkey_embedding_field", label: "Valkey embedding field", group: "vector", kind: "text", hint: "Nama field embedding Valkey." },

  // Extra behavior switches
  { key: "litellm_trace_id", label: "LiteLLM trace ID", group: "behavior", kind: "text", hint: "Trace ID tetap untuk request deployment ini." },
  { key: "fireworks_forward_user_id", label: "Fireworks forward user ID", group: "behavior", kind: "boolean", hint: "Kirim user ID LiteLLM sebagai field user ke Fireworks AI." },
  { key: "thought_signature_in_tool_call_id", label: "Thought signature in tool call ID", group: "behavior", kind: "boolean", hint: "Sertakan thought signature pada tool call ID." },
  { key: "kubernetes_pod_discovery", label: "Kubernetes pod discovery", group: "behavior", kind: "boolean", hint: "Aktifkan discovery pod Kubernetes untuk api_base service." },
];

export const MODEL_INFO_DEFS: ParamDefinition[] = [
  // Identity & access
  { key: "base_model", label: "Base model", group: "identity", kind: "text", placeholder: "gpt-4o", hint: "Model dasar untuk lookup harga/context. Wajib untuk deployment Azure dengan nama kustom." },
  { key: "pricing_provider", label: "Pricing provider", group: "identity", kind: "text", hint: "Provider yang cost-map-nya dipakai untuk pricing deployment ini. Default mengikuti custom_llm_provider." },
  { key: "team_id", label: "Owning team ID", group: "identity", kind: "text", hint: "Batasi deployment ini ke satu team. Kosong berarti tersedia untuk semua team." },
  { key: "team_public_model_name", label: "Team public model name", group: "identity", kind: "text", hint: "Nama model yang dipakai team saat memanggil deployment team-scoped." },
  { key: "access_groups", label: "Access groups", group: "identity", kind: "stringList", hint: "Grup akses yang boleh memakai deployment ini. Satu nama per baris." },
  { key: "discoverable", label: "Discoverable", group: "identity", kind: "boolean", hint: "Tampilkan deployment ini di daftar model yang dapat ditemukan." },
  { key: "codex_priority", label: "Codex priority", group: "identity", kind: "text", hint: "Prioritas routing untuk model Codex." },
  { key: "access_windows", label: "Access windows", group: "identity", kind: "json", hint: "Jendela waktu akses model (JSON array)." },
  { key: "encrypted_content_boundary", label: "Encrypted content boundary", group: "identity", kind: "text", hint: "Deployment dengan nilai sama berbagi boundary enkripsi reasoning." },

  // Tokens & pricing
  { key: "max_tokens", label: "Max tokens", group: "limits", kind: "integer", hint: "Batas output default model_info. Untuk context window gunakan Max input tokens." },
  { key: "max_embedding_batch_size", label: "Max embedding batch size", group: "limits", kind: "integer", hint: "Batas jumlah input per request embedding." },
  { key: "batch_enqueued_token_limit", label: "Batch enqueued token limit", group: "limits", kind: "integer", hint: "Batas token yang boleh mengantre pada batch API." },
  { key: "output_vector_size", label: "Output vector size", group: "limits", kind: "integer", hint: "Dimensi vektor output untuk model embedding." },
  { key: "prompt_cache_min_tokens", label: "Prompt cache min tokens", group: "limits", kind: "integer", hint: "Prefix minimum agar prompt caching aktif." },
  { key: "cache_read_input_token_cost", label: "Cache read price ($/1M)", group: "limits", kind: "pricePerMillion", hint: "Harga baca cache per 1 juta token. Disimpan sebagai USD per token." },
  { key: "cache_creation_input_token_cost", label: "Cache write price ($/1M)", group: "limits", kind: "pricePerMillion", hint: "Harga tulis cache per 1 juta token. Disimpan sebagai USD per token." },
  { key: "input_cost_per_character", label: "Input price per character", group: "limits", kind: "number", hint: "Harga input per karakter (USD), untuk model yang menagih per karakter." },
  { key: "output_cost_per_character", label: "Output price per character", group: "limits", kind: "number", hint: "Harga output per karakter (USD)." },
  { key: "tiered_pricing", label: "Tiered pricing", group: "limits", kind: "json", hint: "Struktur pricing bertingkat (JSON array) untuk model seperti Dashscope." },
  { key: "search_context_cost_per_query", label: "Search context pricing", group: "limits", kind: "json", hint: "Harga web-search per ukuran context (JSON)." },
  { key: "off_peak_pricing", label: "Off-peak pricing", group: "limits", kind: "json", hint: "Harga off-peak per jendela waktu (JSON)." },

  // PTU
  { key: "ptu_count", label: "PTU count", group: "limits", kind: "integer", hint: "Jumlah provisioned throughput units untuk cost attribution PTU." },
  { key: "cost_per_ptu_per_hour", label: "PTU cost per hour", group: "limits", kind: "number", hint: "Biaya per PTU per jam (USD)." },
  { key: "ptu_effective_from", label: "PTU effective from", group: "limits", kind: "text", placeholder: "2026-01-01T00:00:00Z", hint: "Awal berlaku konfigurasi PTU (ISO 8601)." },
  { key: "ptu_effective_to", label: "PTU effective to", group: "limits", kind: "text", placeholder: "2026-02-01T00:00:00Z", hint: "Akhir berlaku konfigurasi PTU (ISO 8601)." },
  { key: "ptu_shares", label: "PTU shares", group: "limits", kind: "json", hint: "Pembagian PTU antar team (JSON object)." },

  // Capabilities
  { key: "supports_system_messages", label: "System messages", group: "capabilities", kind: "boolean", hint: "Model menerima role system." },
  { key: "supports_response_schema", label: "Response schema", group: "capabilities", kind: "boolean", hint: "Model mendukung structured output/response schema." },
  { key: "supports_vision", label: "Vision", group: "capabilities", kind: "boolean", hint: "Model menerima input gambar." },
  { key: "supports_function_calling", label: "Function calling", group: "capabilities", kind: "boolean", hint: "Model mendukung tools/function calling." },
  { key: "supports_tool_choice", label: "Tool choice", group: "capabilities", kind: "boolean", hint: "Model mendukung parameter tool_choice." },
  { key: "supports_parallel_function_calling", label: "Parallel tool calls", group: "capabilities", kind: "boolean", hint: "Model mendukung beberapa tool call sekaligus." },
  { key: "supports_assistant_prefill", label: "Assistant prefill", group: "capabilities", kind: "boolean", hint: "Model mendukung prefill respons assistant." },
  { key: "supports_prompt_caching", label: "Prompt caching", group: "capabilities", kind: "boolean", hint: "Provider mendukung prompt caching." },
  { key: "supports_computer_use", label: "Computer use", group: "capabilities", kind: "boolean", hint: "Model mendukung computer-use tools." },
  { key: "supports_audio_input", label: "Audio input", group: "capabilities", kind: "boolean", hint: "Model menerima input audio." },
  { key: "supports_video_input", label: "Video input", group: "capabilities", kind: "boolean", hint: "Model menerima input video." },
  { key: "supports_audio_output", label: "Audio output", group: "capabilities", kind: "boolean", hint: "Model menghasilkan audio." },
  { key: "supports_pdf_input", label: "PDF input", group: "capabilities", kind: "boolean", hint: "Model menerima input PDF." },
  { key: "supports_native_streaming", label: "Native streaming", group: "capabilities", kind: "boolean", hint: "Provider mendukung streaming native (bukan fake stream)." },
  { key: "supports_native_structured_output", label: "Native structured output", group: "capabilities", kind: "boolean", hint: "Provider mendukung structured output native." },
  { key: "supports_web_search", label: "Web search", group: "capabilities", kind: "boolean", hint: "Model mendukung web-search tool." },
  { key: "supports_service_tier", label: "Service tier", group: "capabilities", kind: "boolean", hint: "Model mendukung parameter service_tier." },
  { key: "supports_mid_conversation_system", label: "Mid-conversation system", group: "capabilities", kind: "boolean", hint: "Model menerima pesan system di tengah percakapan." },
  { key: "supports_url_context", label: "URL context", group: "capabilities", kind: "boolean", hint: "Model bisa membaca konteks dari URL." },
  { key: "supports_continuation", label: "Continuation", group: "capabilities", kind: "boolean", hint: "Model mendukung kelanjutan respons yang terpotong." },
  { key: "thinking_on_by_default", label: "Thinking on by default", group: "capabilities", kind: "boolean", hint: "Reasoning aktif secara default tanpa parameter eksplisit." },
  { key: "supported_endpoints", label: "Supported endpoints", group: "capabilities", kind: "stringList", hint: "Daftar endpoint yang dilayani model, mis. /v1/chat/completions. Satu per baris." },
  { key: "supported_modalities", label: "Supported input modalities", group: "capabilities", kind: "stringList", hint: "Modalitas input yang didukung, mis. text, image, audio. Satu per baris." },
  { key: "supported_output_modalities", label: "Supported output modalities", group: "capabilities", kind: "stringList", hint: "Modalitas output yang didukung. Satu per baris." },
  { key: "supported_regions", label: "Supported regions", group: "capabilities", kind: "stringList", hint: "Region tempat model tersedia. Satu per baris." },
  { key: "use_openai_responses_path", label: "Use OpenAI Responses path", group: "capabilities", kind: "boolean", hint: "Paksa request lewat path Responses API OpenAI." },

  // Routing & status
  { key: "enable_tag_filtering", label: "Enable tag filtering", group: "status", kind: "boolean", hint: "Override router-wide tag filtering untuk model group ini." },
  { key: "allow_fail_open", label: "Allow fail open", group: "status", kind: "boolean", hint: "Bila tag routing mengecualikan semua deployment, pakai pool default alih-alih error." },
  { key: "internal_router_model", label: "Internal router model", group: "status", kind: "boolean", hint: "Simpan router metadata di spend log untuk deployment ini." },
  { key: "enforce_supported_endpoints", label: "Enforce supported endpoints", group: "status", kind: "boolean", hint: "Tolak request chat ke model yang supported_endpoints-nya tidak memuat endpoint chat." },
];

import type { ApiKey, Budget, ConnectionConfig, Credential, CredentialFieldDef, DailyAggregate, DailyBreakdownEntry, DailyMetrics, DailySeriesPoint, DailyTotals, DashboardData, DeploymentWarning, HealthCheck, KeyRecord, ModelDeployment, ModelInfo, PassThroughEndpoint, ProviderFieldDef, RangeKey, RequestLog, RouterField, Team, TeamMember, UsageBucket, UsageBucketsResponse, User } from '../types';
import { emptyDailyTotals, rangeWindowMs } from './analytics';
import { isoDate } from './format';

type JsonRecord = Record<string, unknown>;

export class LiteLLMError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'LiteLLMError';
    this.status = status;
  }
}

export function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '').replace(/\/v1$/, '');
  let url: URL;
  try { url = new URL(trimmed); }
  catch { throw new LiteLLMError('Proxy URL tidak valid. Contoh: http://localhost:4000 atau https://litellm.example.com'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new LiteLLMError('URL harus memakai http:// atau https://');
  if (url.username || url.password) throw new LiteLLMError('Jangan menaruh kredensial di dalam URL. Gunakan kolom API key.');
  if (url.search || url.hash) throw new LiteLLMError('Proxy base URL tidak boleh memiliki query string atau hash.');
  if (window.location.protocol === 'https:' && url.protocol === 'http:' && !['localhost', '127.0.0.1', '::1'].includes(url.hostname)) {
    throw new LiteLLMError('Browser memblokir mixed content. Gunakan HTTPS untuk proxy saat dashboard diakses melalui HTTPS.');
  }
  return trimmed;
}

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
}

export async function apiRequest<T = unknown>(config: ConnectionConfig, path: string, init: RequestInit = {}, timeoutMs = 25000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const headers = new Headers(init.headers);
  if (config.apiKey.trim()) headers.set('Authorization', `Bearer ${config.apiKey.trim()}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  try {
    const response = await fetch(`${normalizeBaseUrl(config.baseUrl)}${path}`, { ...init, headers, signal: controller.signal });
    const text = await response.text();
    let payload: unknown = text;
    try { payload = text ? JSON.parse(text) : {}; } catch { /* liveliness returns plain text */ }
    if (!response.ok) {
      const body = asRecord(payload);
      const nested = asRecord(body.error);
      const detail = asRecord(body.detail);
      const detailError = asRecord(detail.error);
      const detailMessage = typeof body.detail === 'string' ? body.detail : '';
      const errorMessage = typeof body.error === 'string' ? body.error : '';
      const candidate = nested.message || detailError.message || detail.error || detail.message || body.message || detailMessage || errorMessage;
      const message = asString(candidate, '') || `${response.status} ${response.statusText}`;
      throw new LiteLLMError(message, response.status);
    }
    return payload as T;
  } catch (error) {
    if (error instanceof LiteLLMError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') throw new LiteLLMError(`Proxy tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik.`);
    throw new LiteLLMError('Proxy tidak dapat dihubungi. Periksa URL, HTTPS, dan konfigurasi CORS LiteLLM.');
  } finally {
    window.clearTimeout(timer);
  }
}

function normalizeLog(value: unknown, index: number): RequestLog {
  const row = asRecord(value);
  const metadata = asRecord(row.metadata);
  const start = asString(row.startTime || row.start_time || row.timestamp, new Date().toISOString());
  const end = asString(row.endTime || row.end_time, start);
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  const latency = asNumber(row.response_time || row.latency, Number.isFinite(endMs - startMs) ? Math.max(0, endMs - startMs) : 0);
  const statusText = asString(row.status || metadata.status).toLowerCase();
  const failed = statusText === 'failure' || statusText === 'error' || statusText === 'failed' || asNumber(row.status_code, 200) >= 400;
  const model = asString(row.model_group || row.model, 'unknown-model');
  const promptTokens = asNumber(row.prompt_tokens);
  const completionTokens = asNumber(row.completion_tokens);
  const keyAlias = asString(metadata.key_alias || row.key_alias, 'unattributed');
  const cleanMetadata: RequestLog['metadata'] = {};
  Object.entries(metadata).forEach(([key, item]) => {
    if (['string', 'number', 'boolean'].includes(typeof item) || item === null) cleanMetadata[key] = item as string | number | boolean | null;
  });
  return {
    id: asString(row.request_id, `live-${index}`),
    requestId: asString(row.request_id, `live-${index}`),
    timestamp: new Date(Number.isFinite(startMs) ? startMs : Date.now()).toISOString(),
    model,
    provider: displayProvider(asString(metadata.provider || row.custom_llm_provider, asString(row.model).split('/')[0] || 'unknown')),
    project: asString(metadata.project || metadata.project_id || metadata.user_api_key_project, 'Unassigned'),
    team: asString(metadata.team_alias || row.team_id, 'Default'),
    keyAlias,
    keyId: asString(row.api_key, keyAlias),
    environment: asString(metadata.environment).toLowerCase() === 'staging' ? 'Staging' : 'Production',
    status: failed ? 'error' : 'success',
    httpStatus: asNumber(row.status_code || metadata.status_code, failed ? 500 : 200),
    promptTokens,
    completionTokens,
    totalTokens: asNumber(row.total_tokens, promptTokens + completionTokens),
    cost: asNumber(row.spend),
    latencyMs: latency,
    ttftMs: asNumber(metadata.time_to_first_token || row.time_to_first_token),
    cached: asString(row.cache_hit).toLowerCase() === 'true' || row.cache_hit === true,
    endUser: asString(row.end_user || row.user, 'unknown'),
    callType: asString(row.call_type, 'acompletion'),
    error: failed ? asString(row.error || metadata.error || metadata.exception, 'Request failed') : undefined,
    sessionId: asString(row.session_id || metadata.trace_id, asString(row.request_id)),
    metadata: cleanMetadata,
  };
}

function displayProvider(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const names: Record<string, string> = { openai: 'OpenAI', azure: 'Azure', azureai: 'Azure AI', anthropic: 'Anthropic', gemini: 'Google', vertexai: 'Google', google: 'Google', groq: 'Groq', mistral: 'Mistral', cohere: 'Cohere', bedrock: 'AWS Bedrock', ollama: 'Ollama', deepseek: 'DeepSeek' };
  return names[normalized] || (value.charAt(0).toUpperCase() + value.slice(1));
}

function normalizeModel(value: unknown, index: number): ModelInfo {
  const row = asRecord(value);
  const params = asRecord(row.litellm_params);
  const info = asRecord(row.model_info);
  const upstream = asString(params.model || row.model_name || row.id, 'unknown');
  const provider = asString(info.provider || params.custom_llm_provider, upstream.includes('/') ? upstream.split('/')[0] : 'custom');
  const inputPerToken = asNumber(info.input_cost_per_token);
  const outputPerToken = asNumber(info.output_cost_per_token);
  return {
    id: asString(info.id || row.id, `model-${index}`),
    name: asString(row.model_name || params.model || row.id, `model-${index}`),
    provider: displayProvider(provider),
    upstream,
    mode: asString(info.mode, 'chat'),
    inputPrice: inputPerToken ? inputPerToken * 1000000 : asNumber(info.input_cost_per_token_above_128k_tokens) * 1000000,
    outputPrice: outputPerToken * 1000000,
    contextWindow: asNumber(info.max_input_tokens || info.max_tokens || params.max_input_tokens),
    status: 'unknown',
    deployments: 1,
    region: asString(params.api_base || info.region_name, 'default'),
    rpmLimit: asNumber(params.rpm_limit || info.rpm_limit),
    tpmLimit: asNumber(params.tpm_limit || info.tpm_limit),
  };
}

function normalizeDeployment(value: unknown, index: number): ModelDeployment {
  const row = asRecord(value);
  const params = asRecord(row.litellm_params);
  const info = asRecord(row.model_info);
  const upstream = asString(params.model || row.model_name || row.id, 'unknown');
  const provider = asString(info.provider || params.custom_llm_provider, upstream.includes('/') ? upstream.split('/')[0] : 'custom');
  return {
    id: asString(info.id || row.id, `deployment-${index}`),
    modelName: asString(row.model_name || params.model || row.id, `model-${index}`),
    provider: displayProvider(provider),
    upstream,
    mode: asString(info.mode, 'chat'),
    blocked: info.blocked === true || row.blocked === true,
    params,
    info,
    raw: row,
  };
}

function normalizeTeamMember(value: unknown): TeamMember {
  const row = asRecord(value);
  return {
    userId: asString(row.user_id || row.user_email, 'unknown'),
    email: asString(row.user_email) || undefined,
    role: asString(row.role, 'user'),
    spend: asNumber(row.spend),
    maxBudget: asNumber(row.max_budget_in_team || row.max_budget),
  };
}

function normalizeTeam(value: unknown, index: number): Team {
  const row = asRecord(value);
  const rawMembers = Array.isArray(row.members_with_roles) ? row.members_with_roles : Array.isArray(row.members) ? row.members : [];
  const members = rawMembers.map(normalizeTeamMember);
  const models = Array.isArray(row.models) ? row.models.map(String) : [];
  return {
    id: asString(row.team_id || row.id, `team-${index}`),
    alias: asString(row.team_alias || row.team_id, `team-${index + 1}`),
    members,
    spend: asNumber(row.spend),
    maxBudget: asNumber(row.max_budget),
    models,
    rpm: asNumber(row.rpm_limit),
    tpm: asNumber(row.tpm_limit),
    budgetDuration: asString(row.budget_duration),
    blocked: row.blocked === true,
    createdAt: asString(row.created_at, new Date().toISOString()),
    raw: row,
  };
}

function normalizeUser(value: unknown, index: number): User {
  const row = asRecord(value);
  const teams = Array.isArray(row.teams) ? row.teams.map((team) => asString(asRecord(team).team_id || team)) : [];
  const models = Array.isArray(row.models) ? row.models.map(String) : [];
  return {
    id: asString(row.user_id || row.user_email, `user-${index}`),
    alias: asString(row.user_alias || row.user_id, `user-${index + 1}`),
    email: asString(row.user_email),
    role: asString(row.user_role, 'internal_user'),
    spend: asNumber(row.spend),
    maxBudget: asNumber(row.max_budget),
    teams,
    models,
    rpm: asNumber(row.rpm_limit),
    tpm: asNumber(row.tpm_limit),
    blocked: row.blocked === true,
    createdAt: asString(row.created_at, new Date().toISOString()),
    raw: row,
  };
}

function normalizeBudget(value: unknown, index: number): Budget {
  const row = asRecord(value);
  return {
    id: asString(row.budget_id || row.id, `budget-${index}`),
    name: asString(row.name || row.budget_id || row.id, `budget-${index + 1}`),
    maxBudget: asNumber(row.max_budget),
    softBudget: asNumber(row.soft_budget),
    rpm: asNumber(row.rpm_limit),
    tpm: asNumber(row.tpm_limit),
    duration: asString(row.budget_duration),
    resetAt: asString(row.budget_reset_at),
    raw: row,
  };
}

function normalizeCredential(value: unknown, index: number): Credential {
  const row = asRecord(value);
  const info = asRecord(row.credential_info);
  const values = asRecord(row.credential_values);
  return {
    name: asString(row.credential_name, `credential-${index}`),
    displayName: asString(row.display_name || row.credential_name, `credential-${index + 1}`),
    provider: asString(info.custom_llm_provider || values.custom_llm_provider),
    info,
    values,
    source: asString(row.source, 'db'),
    raw: row,
  };
}

function normalizeCredentialField(value: unknown): CredentialFieldDef {
  const row = asRecord(value);
  return {
    key: asString(row.key),
    label: asString(row.label || row.key),
    placeholder: typeof row.placeholder === 'string' ? row.placeholder : null,
    tooltip: typeof row.tooltip === 'string' ? row.tooltip : null,
    required: row.required === true,
    fieldType: asString(row.field_type, 'text'),
    options: Array.isArray(row.options) ? row.options.map(String) : null,
    defaultValue: row.default_value === null || row.default_value === undefined ? null : String(row.default_value),
  };
}

function normalizeProviderField(value: unknown, index: number): ProviderFieldDef {
  const row = asRecord(value);
  const fields = Array.isArray(row.credential_fields) ? row.credential_fields.map(normalizeCredentialField) : [];
  return {
    provider: asString(row.provider, `provider-${index}`),
    providerDisplayName: asString(row.provider_display_name || row.provider, `provider-${index + 1}`),
    litellmProvider: asString(row.litellm_provider || row.provider),
    credentialFields: fields,
    defaultModelPlaceholder: asString(row.default_model_placeholder),
  };
}

function normalizePassThrough(value: unknown, index: number): PassThroughEndpoint {
  const row = asRecord(value);
  const methods = Array.isArray(row.methods) ? row.methods.map(String) : [];
  return {
    id: asString(row.id, `passthrough-${index}`),
    path: asString(row.path),
    target: asString(row.target),
    methods,
    headers: asRecord(row.headers),
    defaultQueryParams: asRecord(row.default_query_params),
    includeSubpath: row.include_subpath === true,
    costPerRequest: asNumber(row.cost_per_request),
    timeout: row.timeout === null || row.timeout === undefined ? null : asNumber(row.timeout),
    auth: row.auth !== false,
    displayName: asString(row.display_name || row.path, `endpoint-${index + 1}`),
    raw: row,
  };
}

function normalizeHealthCheck(value: unknown): HealthCheck {
  const row = asRecord(value);
  return {
    modelName: asString(row.model_name, 'unknown-model'),
    modelId: asString(row.model_id) || null,
    status: asString(row.status, 'unknown'),
    healthyCount: asNumber(row.healthy_count),
    unhealthyCount: asNumber(row.unhealthy_count),
    errorMessage: asString(row.error_message) || null,
    responseTimeMs: row.response_time_ms === null || row.response_time_ms === undefined ? null : asNumber(row.response_time_ms),
    checkedAt: asString(row.checked_at || row.created_at),
    details: row.details ?? null,
  };
}

function normalizeWarning(value: unknown, index: number): DeploymentWarning {
  const row = asRecord(value);
  const ignore = asRecord(row.ignore);
  return {
    id: asString(row.id, `warning-${index}`),
    severity: asString(row.severity, 'info'),
    ignored: Boolean(row.ignore),
    ignoredUntil: asString(ignore.ignored_until),
    raw: row,
  };
}

function normalizeRouterField(value: unknown, index: number): RouterField {
  const row = asRecord(value);
  return {
    fieldName: asString(row.field_name, `field-${index}`),
    fieldType: asString(row.field_type),
    fieldValue: row.field_value ?? null,
    fieldDefault: row.field_default ?? null,
    fieldDescription: asString(row.field_description),
    uiFieldName: asString(row.ui_field_name || row.field_name, `field-${index + 1}`),
    options: Array.isArray(row.options) ? row.options.map(String) : null,
  };
}

function normalizeKey(value: unknown, index: number): ApiKey {
  return apiKeyFromRecord(asRecord(value) as KeyRecord, index);
}

/**
 * `/key/info` answers with `key_id` but no `token`/`token_id`, so a deep-linked record
 * has no identifier for the header, the edit patch, the actions or regenerate. Carry the
 * token from the URL instead, keeping whatever identifier the response does provide.
 */
export function withKeyIdentifier(record: KeyRecord, token: string): KeyRecord {
  return { ...record, token: asString(record.token) || asString(record.token_id) || token };
}

export function apiKeyFromRecord(record: KeyRecord, index = 0): ApiKey {
  const row = record;
  const metadata = asRecord(row.metadata);
  const id = asString(row.token_id || row.token || row.key, `key-${index}`);
  const models = Array.isArray(row.models) ? row.models.map((model) => String(model)) : [];
  return {
    id,
    alias: asString(row.key_alias || row.key_name, `key-${index + 1}`),
    keyName: asString(row.key_name),
    prefix: `${id.slice(0, Math.min(12, id.length))}••••${id.slice(-4)}`,
    team: asString(row.team_id || metadata.team_alias, 'Default'),
    project: asString(metadata.project || metadata.project_id, 'Unassigned'),
    models,
    spend: asNumber(row.spend),
    budget: asNumber(row.max_budget),
    budgetDuration: asString(row.budget_duration),
    rpm: asNumber(row.rpm_limit),
    tpm: asNumber(row.tpm_limit),
    createdAt: asString(row.created_at, new Date().toISOString()),
    lastUsed: asString(row.last_used_at) || null,
    status: row.blocked === true ? 'blocked' : 'active',
    environment: asString(metadata.environment).toLowerCase() === 'staging' ? 'Staging' : 'Production',
    userId: asString(row.user_id, 'unknown'),
    teamId: asString(row.team_id) || undefined,
    budgetId: asString(row.budget_id) || undefined,
    raw: row,
  };
}

function dailyMetricsFromApi(value: unknown): DailyMetrics {
  const metrics = asRecord(value);
  const requests = asNumber(metrics.api_requests);
  const failed = asNumber(metrics.failed_requests);
  return {
    spend: asNumber(metrics.spend),
    requests,
    successful: metrics.successful_requests === undefined ? Math.max(0, requests - failed) : asNumber(metrics.successful_requests),
    failed,
    tokens: asNumber(metrics.total_tokens),
    promptTokens: asNumber(metrics.prompt_tokens),
    completionTokens: asNumber(metrics.completion_tokens),
    cacheReadTokens: asNumber(metrics.cache_read_input_tokens),
    cacheCreationTokens: asNumber(metrics.cache_creation_input_tokens),
    responseTimeMs: asNumber(metrics.total_response_time_ms),
    timedRequests: asNumber(metrics.timed_requests),
  };
}

function dailyTotalsFromMetadata(value: unknown): DailyTotals {
  const metadata = asRecord(value);
  return {
    spend: asNumber(metadata.total_spend),
    requests: asNumber(metadata.total_api_requests),
    successful: asNumber(metadata.total_successful_requests),
    failed: asNumber(metadata.total_failed_requests),
    tokens: asNumber(metadata.total_tokens),
    promptTokens: asNumber(metadata.total_prompt_tokens),
    completionTokens: asNumber(metadata.total_completion_tokens),
    cacheReadTokens: asNumber(metadata.total_cache_read_input_tokens),
    cacheCreationTokens: asNumber(metadata.total_cache_creation_input_tokens),
    responseTimeMs: asNumber(metadata.total_response_time_ms),
    timedRequests: asNumber(metadata.total_timed_requests),
  };
}

function dailyBreakdownEntryFromApi(value: unknown): DailyBreakdownEntry {
  const entry = asRecord(value);
  const metadata = asRecord(entry.metadata);
  const keyAlias = asString(metadata.key_alias) || undefined;
  const keyExists = typeof metadata.key_exists === 'boolean' ? metadata.key_exists : undefined;
  return {
    metrics: dailyMetricsFromApi(entry.metrics),
    ...(keyAlias !== undefined ? { keyAlias } : {}),
    ...(keyExists !== undefined ? { keyExists } : {}),
  };
}

function dailyBreakdownMapFromApi(value: unknown): Record<string, DailyBreakdownEntry> {
  const map = Object.create(null) as Record<string, DailyBreakdownEntry>;
  Object.entries(asRecord(value)).forEach(([name, entry]) => {
    map[name] = dailyBreakdownEntryFromApi(entry);
  });
  return map;
}

export function normalizeDailyActivity(payload: unknown): {
  daily: DailyAggregate[];
  totals: DailyTotals;
  dailyByModel: Record<string, DailySeriesPoint[]>;
} {
  const body = asRecord(payload);
  const rows = Array.isArray(payload) ? payload : Array.isArray(body.results) ? body.results : [];
  const byDate = new Map<string, DailyAggregate>();
  rows.forEach((value) => {
    const row = asRecord(value);
    const date = asString(row.date).slice(0, 10);
    if (!date) return;
    const breakdown = asRecord(row.breakdown);
    byDate.set(date, {
      date,
      metrics: dailyMetricsFromApi(row.metrics),
      breakdown: {
        models: dailyBreakdownMapFromApi(breakdown.models),
        modelGroups: dailyBreakdownMapFromApi(breakdown.model_groups),
        providers: dailyBreakdownMapFromApi(breakdown.providers),
        apiKeys: dailyBreakdownMapFromApi(breakdown.api_keys),
      },
    });
  });
  const daily = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const dailyByModel = Object.create(null) as Record<string, DailySeriesPoint[]>;
  daily.forEach((day) => {
    Object.entries(day.breakdown.modelGroups).forEach(([model, entry]) => {
      if (!dailyByModel[model]) dailyByModel[model] = [];
      dailyByModel[model].push({ date: day.date, metrics: { ...entry.metrics } });
    });
  });
  return { daily, totals: dailyTotalsFromMetadata(body.metadata), dailyByModel };
}

export async function testConnection(config: ConnectionConfig): Promise<{ status: string; db?: string }> {
  const result = await apiRequest<unknown>(config, '/health/readiness', {}, 15000);
  const body = asRecord(result);
  return { status: asString(body.status, 'healthy'), db: asString(body.db) || undefined };
}

export interface ConnectionCheck {
  id: 'readiness' | 'authentication' | 'modelInfo' | 'usage' | 'logs' | 'keys';
  label: string;
  endpoint: string;
  status: 'success' | 'warning' | 'error';
  message: string;
}

export interface ConnectionDiagnostics {
  ready: boolean;
  modelsCount: number;
  health: { status: string; db?: string };
  checks: ConnectionCheck[];
  testedAt: string;
}

export async function diagnoseLiteLLM(config: ConnectionConfig): Promise<ConnectionDiagnostics> {
  const cleanConfig = { ...config, baseUrl: normalizeBaseUrl(config.baseUrl), apiKey: config.apiKey.trim() };
  const checks: ConnectionCheck[] = [];
  let health: { status: string; db?: string };
  try {
    health = await testConnection(cleanConfig);
    checks.push({ id: 'readiness', label: 'Proxy reachability', endpoint: '/health/readiness', status: 'success', message: `${health.status}${health.db ? ` · database ${health.db}` : ''}` });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Proxy tidak dapat dihubungi';
    if (!(error instanceof LiteLLMError) || !error.status) return { ready: false, modelsCount: 0, health: { status: 'unreachable' }, testedAt: new Date().toISOString(), checks: [{ id: 'readiness', label: 'Proxy reachability', endpoint: '/health/readiness', status: 'error', message }] };
    health = { status: 'degraded' };
    checks.push({ id: 'readiness', label: 'Proxy readiness', endpoint: '/health/readiness', status: 'warning', message });
  }

  let modelCount = 0;
  try {
    const payload = await apiRequest<unknown>(cleanConfig, '/v1/models', {}, 15000);
    const body = asRecord(payload);
    const rows = Array.isArray(payload) ? payload : Array.isArray(body.data) ? body.data : [];
    modelCount = rows.length;
    checks.push({ id: 'authentication', label: 'API key & model access', endpoint: '/v1/models', status: 'success', message: `${cleanConfig.apiKey ? 'Key valid' : 'No-auth access accepted'} · ${modelCount} accessible model${modelCount === 1 ? '' : 's'}` });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'API key ditolak';
    checks.push({ id: 'authentication', label: 'API key & model access', endpoint: '/v1/models', status: 'error', message });
    return { ready: false, modelsCount: 0, health, checks, testedAt: new Date().toISOString() };
  }

  const today = isoDate(new Date());
  const logStart = `${today} 00:00:00`;
  const logEnd = `${today} 23:59:59`;
  const [modelInfo, usage, logs, keys] = await Promise.allSettled([
    apiRequest<unknown>(cleanConfig, '/v1/model/info', {}, 15000),
    apiRequest<unknown>(cleanConfig, `/user/daily/activity?start_date=${today}&end_date=${today}&page=1&page_size=1`, {}, 15000),
    apiRequest<unknown>(cleanConfig, `/spend/logs/v2?start_date=${encodeURIComponent(logStart)}&end_date=${encodeURIComponent(logEnd)}&page=1&page_size=1`, {}, 15000),
    apiRequest<unknown>(cleanConfig, '/key/list?page=1&size=1&return_full_object=true', {}, 15000),
  ]);
  const optionalCheck = (id: ConnectionCheck['id'], label: string, endpoint: string, result: PromiseSettledResult<unknown>, success: string): ConnectionCheck => {
    if (result.status === 'fulfilled') return { id, label, endpoint, status: 'success', message: success };
    const reason = result.reason instanceof Error ? result.reason.message : 'Endpoint unavailable';
    const status = result.reason instanceof LiteLLMError && [401, 403, 404].includes(result.reason.status || 0) ? 'warning' : 'error';
    return { id, label, endpoint, status, message: reason };
  };
  checks.push(
    optionalCheck('modelInfo', 'Detailed model metadata', '/v1/model/info', modelInfo, 'Pricing and deployment metadata available'),
    optionalCheck('usage', 'Daily usage analytics', '/user/daily/activity', usage, 'Aggregated usage available'),
    optionalCheck('logs', 'Request-level spend logs', '/spend/logs/v2', logs, 'Paginated request logs available'),
    optionalCheck('keys', 'Virtual key management', '/key/list', keys, 'Key listing available; write access is verified per action'),
  );
  return { ready: true, modelsCount: modelCount, health, checks, testedAt: new Date().toISOString() };
}

function normalizeLogRows(payload: unknown): RequestLog[] {
  const body = asRecord(payload);
  const rawLogs = Array.isArray(payload) ? payload : Array.isArray(body.data) ? body.data : Array.isArray(body.results) ? body.results : [];
  return rawLogs.map(normalizeLog).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export interface LogsPageQuery {
  page?: number;
  pageSize?: number;
  status?: 'all' | 'success' | 'error';
  model?: string;
  cache?: 'all' | 'hit' | 'miss';
  search?: string;
  sortBy?: 'startTime' | 'spend' | 'total_tokens' | 'request_duration_ms';
  sortOrder?: 'asc' | 'desc';
}

export interface LogsPageResult {
  logs: RequestLog[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  capped: boolean;
}

function utcSql(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

export async function fetchLogsPage(
  config: ConnectionConfig,
  range: RangeKey,
  query: LogsPageQuery = {},
): Promise<LogsPageResult> {
  const cleanConfig = { ...config, baseUrl: normalizeBaseUrl(config.baseUrl) };
  const {
    page = 1, pageSize = 25, status = 'all', model = 'all', cache = 'all',
    search = '', sortBy = 'startTime', sortOrder = 'desc',
  } = query;
  const now = Date.now();
  const params = new URLSearchParams({
    start_date: utcSql(new Date(now - rangeWindowMs(range))),
    end_date: utcSql(new Date(now)),
    page: String(page),
    page_size: String(pageSize),
    sort_by: sortBy,
    sort_order: sortOrder,
  });
  if (status !== 'all') params.set('status_filter', status === 'error' ? 'failure' : 'success');
  if (model !== 'all') params.set('model_group', model);
  if (cache !== 'all') params.set('cache_hit_filter', cache);
  if (search.trim()) params.set('search', search.trim());
  const payload = await apiRequest<unknown>(cleanConfig, `/spend/logs/v2?${params.toString()}`);
  const body = asRecord(payload);
  const rows = Array.isArray(body.data) ? body.data : [];
  return {
    logs: rows.map(normalizeLog),
    total: asNumber(body.total),
    page: asNumber(body.page, page),
    pageSize: asNumber(body.page_size, pageSize),
    totalPages: Math.max(1, asNumber(body.total_pages, 1)),
    capped: body.total_is_capped === true,
  };
}

function normalizeUsageBucket(value: unknown): UsageBucket {
  const row = asRecord(value);
  return {
    start: asString(row.start),
    requests: asNumber(row.requests),
    successful: asNumber(row.successful),
    failed: asNumber(row.failed),
    spend: asNumber(row.spend),
    tokens: asNumber(row.tokens ?? row.total_tokens),
    promptTokens: asNumber(row.promptTokens ?? row.prompt_tokens),
    completionTokens: asNumber(row.completionTokens ?? row.completion_tokens),
    cacheReadTokens: asNumber(row.cacheReadTokens ?? row.cache_read_input_tokens),
  };
}

export async function fetchUsageBuckets(
  config: ConnectionConfig,
  options: { start: string; end: string; bucketMinutes: 60 | 360; model?: string; refresh?: boolean },
): Promise<UsageBucketsResponse> {
  const cleanConfig = { ...config, baseUrl: normalizeBaseUrl(config.baseUrl) };
  const params = new URLSearchParams({
    start: options.start,
    end: options.end,
    bucket: String(options.bucketMinutes),
  });
  if (options.model?.trim()) params.set('model', options.model.trim());
  if (options.refresh) params.set('refresh', '1');
  const payload = await apiRequest<unknown>(cleanConfig, `/spend/buckets?${params.toString()}`, {}, 90000);
  const body = asRecord(payload);
  const totals = asRecord(body.totals);
  const bucketMinutes = body.bucketMinutes === 60 || body.bucketMinutes === 360 ? body.bucketMinutes : options.bucketMinutes;
  const buckets = Array.isArray(body.buckets) ? body.buckets.map(normalizeUsageBucket) : [];
  return {
    start: asString(body.start, options.start),
    end: asString(body.end, options.end),
    bucketMinutes,
    buckets,
    totals: {
      requests: asNumber(totals.requests),
      successful: asNumber(totals.successful),
      failed: asNumber(totals.failed),
      spend: asNumber(totals.spend),
      tokens: asNumber(totals.tokens),
    },
    complete: body.complete !== false,
    pagesFetched: asNumber(body.pagesFetched),
    truncated: body.truncated === true,
  };
}

export async function fetchRecentLogs(config: ConnectionConfig, limit = 50, now = Date.now()): Promise<RequestLog[]> {
  const cleanConfig = { ...config, baseUrl: normalizeBaseUrl(config.baseUrl) };
  const start = new Date(now - 59 * 86400000);
  const end = new Date(now);
  const query = `start_date=${encodeURIComponent(`${isoDate(start)} 00:00:00`)}&end_date=${encodeURIComponent(`${isoDate(end)} 23:59:59`)}`;
  const payload = await apiRequest<unknown>(cleanConfig, `/spend/logs/v2?${query}&page=1&page_size=${limit}`);
  return normalizeLogRows(payload);
}

/** Lightweight deployment refresh for model-management actions. */
export async function fetchModelDeployments(config: ConnectionConfig): Promise<ModelDeployment[]> {
  const rows = await fetchAllModelInfoRows(config);
  return rows.map((row, index) => normalizeDeployment(row, index));
}

/**
 * Read every row of /v2/model/info, following the endpoint's pagination metadata
 * (`total_pages`) so deployments beyond the first page are never silently truncated.
 * 200 rows per page with a hard safety limit of 50 pages (10k deployments). A plain
 * array payload (older proxies without pagination metadata) is read as a single page.
 */
async function fetchAllModelInfoRows(config: ConnectionConfig): Promise<unknown[]> {
  const cleanConfig = { ...config, baseUrl: normalizeBaseUrl(config.baseUrl) };
  const size = 200;
  const maxPages = 50;
  const rows: unknown[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages && page <= maxPages) {
    const payload = await apiRequest<unknown>(cleanConfig, `/v2/model/info?include_team_models=true&page=${page}&size=${size}`);
    const body = asRecord(payload);
    const pageRows = Array.isArray(payload) ? payload : Array.isArray(body.data) ? body.data : Array.isArray(body.models) ? body.models : [];
    const objects = pageRows.filter((row) => row && typeof row === 'object');
    rows.push(...objects);
    const declaredPages = asNumber(body.total_pages);
    totalPages = Array.isArray(payload) ? page : declaredPages >= 1 ? declaredPages : objects.length === size ? page + 1 : page;
    page += 1;
  }
  return rows;
}

export async function loadCoreData(config: ConnectionConfig): Promise<DashboardData> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const cleanConfig = { ...config, baseUrl };
  const now = new Date();
  const start = new Date(now.getTime() - 59 * 86400000);
  const startDate = isoDate(start);
  const endDate = isoDate(now);
  let health: { status: string; db?: string };
  let readinessError = '';
  try { health = await testConnection(cleanConfig); }
  catch (error) {
    if (!(error instanceof LiteLLMError) || !error.status) throw error;
    health = { status: 'degraded' };
    readinessError = `Readiness: ${error.message}`;
  }
  const [dailyResult, modelInfoResult, modelListResult, keysResult, teamsResult, usersResult, budgetsResult, credentialsResult, providerFieldsResult, passThroughResult, healthLatestResult, warningsResult, routerSettingsResult, deprecationsResult] = await Promise.allSettled([
    apiRequest<unknown>(cleanConfig, `/user/daily/activity?start_date=${startDate}&end_date=${endDate}&page=1&page_size=1000&include_current_utc_day=true`),
    fetchAllModelInfoRows(cleanConfig),
    apiRequest<unknown>(cleanConfig, '/v1/models'),
    apiRequest<unknown>(cleanConfig, '/key/list?page=1&size=100&return_full_object=true'),
    apiRequest<unknown>(cleanConfig, '/team/list'),
    apiRequest<unknown>(cleanConfig, '/user/list?page=1&page_size=100'),
    apiRequest<unknown>(cleanConfig, '/budget/list'),
    apiRequest<unknown>(cleanConfig, '/credentials'),
    apiRequest<unknown>(cleanConfig, '/public/providers/fields'),
    apiRequest<unknown>(cleanConfig, '/config/pass_through_endpoint'),
    apiRequest<unknown>(cleanConfig, '/health/latest'),
    apiRequest<unknown>(cleanConfig, '/health/deployment_warnings'),
    apiRequest<unknown>(cleanConfig, '/router/settings'),
    apiRequest<unknown>(cleanConfig, '/model/deprecations?warn_within_days=30'),
  ]);
  const partialErrors: string[] = readinessError ? [readinessError] : [];
  const valueOr = <T,>(result: PromiseSettledResult<T>, fallback: T, label: string): T => {
    if (result.status === 'fulfilled') return result.value;
    partialErrors.push(`${label}: ${result.reason instanceof Error ? result.reason.message : 'request failed'}`);
    return fallback;
  };
  const dailyPayload = valueOr(dailyResult, null, 'Daily activity');
  const modelInfoPayload = valueOr(modelInfoResult, null, 'Model info');
  const modelListPayload = valueOr(modelListResult, null, 'Accessible models');
  const keysPayload = valueOr(keysResult, null, 'Virtual keys');
  const teamsPayload = valueOr(teamsResult, null, 'Teams');
  const usersPayload = valueOr(usersResult, null, 'Users');
  const budgetsPayload = valueOr(budgetsResult, null, 'Budgets');
  const credentialsPayload = valueOr(credentialsResult, null, 'Credentials');
  const providerFieldsPayload = valueOr(providerFieldsResult, null, 'Provider fields');
  const passThroughPayload = valueOr(passThroughResult, null, 'Pass-through endpoints');
  const healthLatestPayload = valueOr(healthLatestResult, null, 'Health status');
  const warningsPayload = valueOr(warningsResult, null, 'Deployment warnings');
  const routerSettingsPayload = valueOr(routerSettingsResult, null, 'Router settings');
  const deprecationsPayload = valueOr(deprecationsResult, null, 'Model deprecations');
  if (!dailyPayload && !modelInfoPayload && !modelListPayload) throw new LiteLLMError(partialErrors.join(' · ') || 'Tidak ada data yang dapat dibaca.');

  const logs: RequestLog[] = [];
  const modelBody = asRecord(modelInfoPayload);
  const modelListBody = asRecord(modelListPayload);
  const detailedModels = Array.isArray(modelInfoPayload) ? modelInfoPayload : Array.isArray(modelBody.data) ? modelBody.data : Array.isArray(modelBody.models) ? modelBody.models : [];
  const listedModels = Array.isArray(modelListPayload) ? modelListPayload : Array.isArray(modelListBody.data) ? modelListBody.data : Array.isArray(modelListBody.models) ? modelListBody.models : [];
  const rawModels = detailedModels.length ? detailedModels : listedModels;
  const deployments = detailedModels.map((row, index) => normalizeDeployment(row, index));
  const groupedModels = new Map<string, ModelInfo>();
  rawModels.map(normalizeModel).forEach((model) => {
    const existing = groupedModels.get(model.name);
    if (existing) {
      existing.deployments += 1;
      if (existing.region !== model.region) existing.region = 'Multiple regions';
    } else groupedModels.set(model.name, model);
  });
  let models = [...groupedModels.values()];
  if (!models.length && logs.length) {
    models = [...new Set(logs.map((log) => log.model))].map((name, index) => normalizeModel({ model_name: name, litellm_params: { model: name } }, index));
  }
  const keyBody = asRecord(keysPayload);
  const rawKeys = Array.isArray(keysPayload) ? keysPayload : Array.isArray(keyBody.keys) ? keyBody.keys : Array.isArray(keyBody.data) ? keyBody.data : [];
  const keys = rawKeys.filter((key) => key !== null && typeof key === 'object').map(normalizeKey);

  const teamBody = asRecord(teamsPayload);
  const rawTeams = Array.isArray(teamsPayload) ? teamsPayload : Array.isArray(teamBody.teams) ? teamBody.teams : Array.isArray(teamBody.data) ? teamBody.data : [];
  const teams = rawTeams.filter((team) => team && typeof team === 'object').map(normalizeTeam);

  const userBody = asRecord(usersPayload);
  const rawUsers = Array.isArray(usersPayload) ? usersPayload : Array.isArray(userBody.users) ? userBody.users : Array.isArray(userBody.data) ? userBody.data : [];
  const users = rawUsers.filter((user) => user && typeof user === 'object').map(normalizeUser);

  const budgetBody = asRecord(budgetsPayload);
  const rawBudgets = Array.isArray(budgetsPayload) ? budgetsPayload : Array.isArray(budgetBody.budgets) ? budgetBody.budgets : Array.isArray(budgetBody.data) ? budgetBody.data : [];
  const budgets = rawBudgets.filter((budget) => budget && typeof budget === 'object').map(normalizeBudget);

  const dailyNormalized = dailyPayload
    ? normalizeDailyActivity(dailyPayload)
    : { daily: [] as DailyAggregate[], totals: emptyDailyTotals(), dailyByModel: Object.create(null) as Record<string, DailySeriesPoint[]> };
  const { daily, dailyByModel } = dailyNormalized;

  const credentialBody = asRecord(credentialsPayload);
  const rawCredentials = Array.isArray(credentialsPayload) ? credentialsPayload : Array.isArray(credentialBody.credentials) ? credentialBody.credentials : Array.isArray(credentialBody.data) ? credentialBody.data : [];
  const credentials = rawCredentials.filter((item) => item && typeof item === 'object').map(normalizeCredential);

  const providerBody = asRecord(providerFieldsPayload);
  const rawProviderFields = Array.isArray(providerFieldsPayload) ? providerFieldsPayload : Array.isArray(providerBody.providers) ? providerBody.providers : Array.isArray(providerBody.data) ? providerBody.data : [];
  const providerFields = rawProviderFields.filter((item) => item && typeof item === 'object').map(normalizeProviderField);

  const passThroughBody = asRecord(passThroughPayload);
  const rawPassThrough = Array.isArray(passThroughPayload) ? passThroughPayload : Array.isArray(passThroughBody.endpoints) ? passThroughBody.endpoints : Array.isArray(passThroughBody.data) ? passThroughBody.data : [];
  const passThroughEndpoints = rawPassThrough.filter((item) => item && typeof item === 'object').map(normalizePassThrough);

  const healthBody = asRecord(healthLatestPayload);
  const rawHealth = asRecord(healthBody.latest_health_checks);
  const healthChecks = Object.values(rawHealth).filter((item) => item && typeof item === 'object').map(normalizeHealthCheck);

  const warningBody = asRecord(warningsPayload);
  const rawWarnings = Array.isArray(warningsPayload) ? warningsPayload : Array.isArray(warningBody.warnings) ? warningBody.warnings : [];
  const deploymentWarnings = rawWarnings.filter((item) => item && typeof item === 'object').map(normalizeWarning);

  const routerBody = asRecord(routerSettingsPayload);
  const rawRouterFields = Array.isArray(routerSettingsPayload) ? routerSettingsPayload : Array.isArray(routerBody.fields) ? routerBody.fields : [];
  const routerSettings = rawRouterFields.filter((item) => item && typeof item === 'object').map(normalizeRouterField);

  const modelDeprecations = deprecationsPayload && typeof deprecationsPayload === 'object' ? asRecord(deprecationsPayload) : undefined;

  return {
    logs,
    models,
    deployments,
    keys,
    teams,
    users,
    budgets,
    credentials,
    providerFields,
    passThroughEndpoints,
    healthChecks,
    deploymentWarnings,
    routerSettings,
    modelDeprecations,
    daily,
    dailyTotals: dailyNormalized.totals,
    dailyByModel,
    generatedAt: new Date().toISOString(),
    source: 'live',
    partialErrors,
    logTotal: undefined,
    keyTotal: asNumber(keyBody.total_count, keys.length),
    health,
  };
}

export async function checkModelHealth(config: ConnectionConfig, model: string): Promise<ModelInfo['status']> {
  const payload = await apiRequest<unknown>(config, `/health?model=${encodeURIComponent(model)}`, {}, 70000);
  const body = asRecord(payload);
  const healthy = Array.isArray(body.healthy_endpoints) ? body.healthy_endpoints.length : 0;
  const unhealthy = Array.isArray(body.unhealthy_endpoints) ? body.unhealthy_endpoints.length : 0;
  if (healthy && unhealthy) return 'degraded';
  if (healthy) return 'healthy';
  if (unhealthy) return 'unhealthy';
  return 'unknown';
}

export interface NewKeyInput {
  alias: string;
  models: string[];
  budget: number;
  budgetDuration: string;
  rpm: number;
  tpm: number;
  project: string;
  environment: 'Production' | 'Staging';
  teamId?: string;
  userId?: string;
}

export async function generateVirtualKey(config: ConnectionConfig, input: NewKeyInput): Promise<unknown> {
  return apiRequest(config, '/key/generate', {
    method: 'POST',
    body: JSON.stringify({
      key_alias: input.alias,
      models: input.models.length ? input.models : undefined,
      max_budget: input.budget || null,
      budget_duration: input.budgetDuration || null,
      rpm_limit: input.rpm || null,
      tpm_limit: input.tpm || null,
      team_id: input.teamId || undefined,
      user_id: input.userId || undefined,
      metadata: { project: input.project, environment: input.environment.toLowerCase() },
    }),
  });
}

export async function blockKey(config: ConnectionConfig, key: string): Promise<unknown> {
  return apiRequest(config, '/key/block', { method: 'POST', body: JSON.stringify({ key }) });
}

export async function unblockKey(config: ConnectionConfig, key: string): Promise<unknown> {
  return apiRequest(config, '/key/unblock', { method: 'POST', body: JSON.stringify({ key }) });
}

export interface KeyInfoResult {
  /** The looked-up key echoed back by the proxy. */
  key: string;
  info: KeyRecord;
}

/** `GET /key/info` for a token that is not in the loaded key list (deep link, stale page). */
export async function fetchKeyInfo(config: ConnectionConfig, token: string): Promise<KeyInfoResult> {
  const payload = await apiRequest<unknown>(config, `/key/info?key=${encodeURIComponent(token)}`);
  const body = asRecord(payload);
  const info = asRecord(body.info) as KeyRecord;
  if (Object.keys(info).length === 0) throw new LiteLLMError('Key tidak ditemukan', 404);
  return { key: asString(body.key) || token, info };
}

/** `POST /key/update` is a merge patch: only dirty fields plus the identifier are sent, and `key` always wins. */
export async function updateKeyFields(config: ConnectionConfig, token: string, patch: Record<string, unknown>): Promise<KeyRecord> {
  const payload = await apiRequest<unknown>(config, '/key/update', {
    method: 'POST',
    body: JSON.stringify({ ...patch, key: token }),
  });
  return asRecord(payload) as KeyRecord;
}

export interface KeyActivityQuery {
  startDate: string;
  endDate: string;
  userId?: string;
  page?: number;
}

/** Daily activity for one key from `/user/daily/activity/aggregated`. */
export async function fetchKeyActivity(
  config: ConnectionConfig,
  token: string,
  query: KeyActivityQuery,
): Promise<{ daily: DailyAggregate[]; totals: DailyTotals; dailyByModel: Record<string, DailySeriesPoint[]> }> {
  const params = new URLSearchParams({
    start_date: query.startDate,
    end_date: query.endDate,
    api_key: token,
    page: String(query.page ?? 1),
    timezone: String(new Date().getTimezoneOffset()),
  });
  if (query.userId) params.set('user_id', query.userId);
  const payload = await apiRequest<unknown>(config, `/user/daily/activity/aggregated?${params.toString()}`);
  return normalizeDailyActivity(payload);
}

export interface UserInfo {
  userId: string;
  email: string;
  alias: string;
  maxBudget: number;
  spend: number;
  budgetDuration: string;
}

/** Owner lookup used for the key's inherited user budget. */
export async function fetchUserInfo(config: ConnectionConfig, userId: string): Promise<UserInfo> {
  const payload = await apiRequest<unknown>(config, `/v2/user/info?user_id=${encodeURIComponent(userId)}`);
  const body = asRecord(payload);
  return {
    userId: asString(body.user_id, userId),
    email: asString(body.user_email),
    alias: asString(body.user_alias),
    maxBudget: asNumber(body.max_budget),
    spend: asNumber(body.spend),
    budgetDuration: asString(body.budget_duration),
  };
}

export interface RegenerateResult {
  /** New virtual key secret; shown once, never persisted. */
  secret: string | null;
  tokenId: string | null;
  raw: Record<string, unknown>;
}

/** Body for `POST /key/{key}/regenerate`: empty values are omitted so the proxy keeps the current alias/expiry. */
export function regenerateKeyBody(input: { keyAlias?: string; duration?: string }): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const alias = (input.keyAlias ?? '').trim();
  const duration = (input.duration ?? '').trim();
  if (alias) body.key_alias = alias;
  if (duration) body.duration = duration;
  return body;
}

export async function regenerateKey(
  config: ConnectionConfig,
  key: string,
  body: Record<string, unknown> = {},
): Promise<RegenerateResult> {
  const payload = await apiRequest<unknown>(config, `/key/${encodeURIComponent(key)}/regenerate`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const response = asRecord(payload);
  return { secret: asString(response.key) || null, tokenId: asString(response.token_id || response.token) || null, raw: response };
}

export async function resetKeySpend(config: ConnectionConfig, key: string, resetTo = 0): Promise<unknown> {
  return apiRequest(config, `/key/${encodeURIComponent(key)}/reset_spend`, { method: 'POST', body: JSON.stringify({ reset_to: resetTo }) });
}

export async function deleteVirtualKeys(config: ConnectionConfig, ids: string[]): Promise<unknown> {
  return apiRequest(config, '/key/delete', { method: 'POST', body: JSON.stringify({ keys: ids }) });
}

export interface KeyLimitsInput {
  budget: number;
  budgetDuration: string;
  rpm: number;
  tpm: number;
}

export async function updateVirtualKey(config: ConnectionConfig, id: string, input: KeyLimitsInput): Promise<unknown> {
  return apiRequest(config, '/key/update', {
    method: 'POST',
    body: JSON.stringify({ key: id, max_budget: input.budget || null, budget_duration: input.budgetDuration || null, rpm_limit: input.rpm || null, tpm_limit: input.tpm || null }),
  });
}

export interface ChatInput {
  model: string;
  system: string;
  prompt: string;
  temperature: number;
  maxTokens: number;
}

export async function sendChatCompletion(config: ConnectionConfig, input: ChatInput): Promise<unknown> {
  return apiRequest(config, '/chat/completions', {
    method: 'POST',
    body: JSON.stringify({
      model: input.model,
      messages: [
        ...(input.system.trim() ? [{ role: 'system', content: input.system }] : []),
        { role: 'user', content: input.prompt },
      ],
      temperature: input.temperature,
      max_tokens: input.maxTokens,
      stream: false,
    }),
  }, 90000);
}

function parseJsonObject(value?: string): JsonRecord {
  if (!value || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return asRecord(parsed);
  } catch {
    throw new LiteLLMError('Format JSON tidak valid. Periksa kembali tanda kurung dan koma.');
  }
}

export interface ModelInput {
  id?: string;
  modelName: string;
  upstream: string;
  apiKey?: string;
  apiBase?: string;
  /** Extra litellm_params (everything except model/api_key/api_base/litellm_credential_name). */
  params?: Record<string, unknown>;
  /** model_info changes. Only known/user configurable metadata should be present. */
  info?: Record<string, unknown>;
  /** litellm_params keys to delete with PATCH /model/{id}/update. */
  paramsToRemove?: string[];
  blocked?: boolean;
}

export function modelCreatePayload(input: ModelInput): JsonRecord {
  const params: JsonRecord = {
    ...(input.params ?? {}),
    model: input.upstream.trim(),
  };
  if (input.apiKey?.trim()) params.api_key = input.apiKey.trim();
  if (input.apiBase?.trim()) params.api_base = input.apiBase.trim();

  const info: JsonRecord = { ...(input.info ?? {}) };
  const payload: JsonRecord = {
    model_name: input.modelName.trim(),
    litellm_params: params,
    model_info: info,
  };
  if (typeof input.blocked === 'boolean') {
    info.blocked = input.blocked;
    payload.blocked = input.blocked;
  }
  return payload;
}

export function modelUpdatePayload(input: ModelInput): JsonRecord {
  const params: JsonRecord = {
    ...(input.params ?? {}),
    model: input.upstream.trim(),
  };
  if (input.apiKey?.trim()) params.api_key = input.apiKey.trim();
  if (input.apiBase?.trim()) params.api_base = input.apiBase.trim();

  const info: JsonRecord = { ...(input.info ?? {}) };
  const payload: JsonRecord = {
    model_name: input.modelName.trim(),
    litellm_params: params,
  };
  // Sending an empty model_info object would make LiteLLM generate a new deployment id.
  if (Object.keys(info).length) {
    // The old POST /model/update route requires model_info.id; keeping it also stops
    // LiteLLM from generating a fresh deployment id for the PATCH route.
    info.id = input.id;
    payload.model_info = info;
  }
  if (typeof input.blocked === 'boolean') payload.blocked = input.blocked;

  const removals = [...new Set((input.paramsToRemove ?? []).map((key) => key.trim()).filter(Boolean))];
  if (removals.length) payload.litellm_params_to_remove = removals;
  return payload;
}

export async function createModel(config: ConnectionConfig, input: ModelInput): Promise<unknown> {
  return apiRequest(config, '/model/new', { method: 'POST', body: JSON.stringify(modelCreatePayload(input)) });
}

export async function updateModel(config: ConnectionConfig, input: ModelInput): Promise<unknown> {
  if (!input.id) throw new LiteLLMError('Deployment ID tidak ditemukan. Muat ulang daftar model lalu coba lagi.');
  const path = `/model/${encodeURIComponent(input.id)}/update`;
  const body = JSON.stringify(modelUpdatePayload(input));
  try {
    return await apiRequest(config, path, { method: 'PATCH', body });
  } catch (error) {
    // LiteLLM versions before PATCH support the older POST route, which needs model_info.id.
    if (error instanceof LiteLLMError && (error.status === 404 || error.status === 405)) {
      const legacy = JSON.parse(body) as JsonRecord;
      const legacyParams = { ...(legacy.litellm_params as JsonRecord ?? {}) };
      for (const key of (legacy.litellm_params_to_remove as string[] ?? [])) legacyParams[key] = null;
      legacy.litellm_params = legacyParams;
      delete legacy.litellm_params_to_remove;
      legacy.model_info = { ...(legacy.model_info as JsonRecord ?? {}), id: input.id };
      return apiRequest(config, '/model/update', { method: 'POST', body: JSON.stringify(legacy) });
    }
    throw error;
  }
}

export async function deleteModel(config: ConnectionConfig, id: string): Promise<unknown> {
  return apiRequest(config, '/model/delete', { method: 'POST', body: JSON.stringify({ id }) });
}

/**
 * `POST /model/new` persists the DB row before registering the deployment with the
 * router. When registration fails the endpoint answers 500 with a message starting
 * "Model … was saved to the database, but the model id(s) ['…'] are not live…" and
 * leaves the orphaned row behind. Detect that shape so the UI can offer cleanup.
 */
export function isSavedToDatabaseError(message: string): boolean {
  return /saved to the database/i.test(message);
}

/** Extract the deployment ids listed in a "… model id(s) ['…'] are not live …" message. */
export function extractDeploymentIdsFromMessage(message: string): string[] {
  const bracketed = message.match(/id\(s\)\s*\[([^\]]*)\]/i);
  if (!bracketed) return [];
  const ids: string[] = [];
  for (const quoted of bracketed[1].matchAll(/'([^']+)'|"([^"]+)"/g)) {
    const id = quoted[1] || quoted[2];
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

export interface TeamInput {
  teamId?: string;
  alias: string;
  maxBudget: number;
  budgetDuration: string;
  rpm: number;
  tpm: number;
  models: string[];
  metadata?: string;
  blocked?: boolean;
}

export async function createTeam(config: ConnectionConfig, input: TeamInput): Promise<unknown> {
  return apiRequest(config, '/team/new', {
    method: 'POST',
    body: JSON.stringify({
      team_alias: input.alias.trim(),
      max_budget: input.maxBudget || null,
      budget_duration: input.budgetDuration || null,
      rpm_limit: input.rpm || null,
      tpm_limit: input.tpm || null,
      models: input.models,
      metadata: parseJsonObject(input.metadata),
      blocked: input.blocked ?? false,
    }),
  });
}

export async function updateTeam(config: ConnectionConfig, input: TeamInput): Promise<unknown> {
  return apiRequest(config, '/team/update', {
    method: 'POST',
    body: JSON.stringify({
      team_id: input.teamId,
      team_alias: input.alias.trim(),
      max_budget: input.maxBudget || null,
      budget_duration: input.budgetDuration || null,
      rpm_limit: input.rpm || null,
      tpm_limit: input.tpm || null,
      models: input.models,
      metadata: parseJsonObject(input.metadata),
      blocked: input.blocked ?? false,
    }),
  });
}

export async function deleteTeam(config: ConnectionConfig, id: string): Promise<unknown> {
  return apiRequest(config, '/team/delete', { method: 'POST', body: JSON.stringify({ team_ids: [id] }) });
}

export interface TeamMemberInput {
  teamId: string;
  userId?: string;
  email?: string;
  role: string;
  maxBudget?: number;
}

export async function addTeamMember(config: ConnectionConfig, input: TeamMemberInput): Promise<unknown> {
  const member: JsonRecord = { role: input.role };
  if (input.userId?.trim()) member.user_id = input.userId.trim();
  if (input.email?.trim()) member.user_email = input.email.trim();
  return apiRequest(config, '/team/member_add', {
    method: 'POST',
    body: JSON.stringify({
      team_id: input.teamId,
      member: [member],
      max_budget_in_team: input.maxBudget || null,
    }),
  });
}

export async function removeTeamMember(config: ConnectionConfig, input: { teamId: string; userId?: string; email?: string }): Promise<unknown> {
  return apiRequest(config, '/team/member_delete', {
    method: 'POST',
    body: JSON.stringify({
      team_id: input.teamId,
      user_id: input.userId || null,
      user_email: input.email || null,
    }),
  });
}

export interface UserInput {
  userId?: string;
  alias: string;
  email: string;
  role: string;
  maxBudget: number;
  budgetDuration: string;
  rpm: number;
  tpm: number;
  models: string[];
  teams?: string[];
  blocked?: boolean;
}

export async function createUser(config: ConnectionConfig, input: UserInput): Promise<unknown> {
  return apiRequest(config, '/user/new', {
    method: 'POST',
    body: JSON.stringify({
      user_id: input.userId?.trim() || undefined,
      user_alias: input.alias.trim() || undefined,
      user_email: input.email.trim() || undefined,
      user_role: input.role || undefined,
      max_budget: input.maxBudget || null,
      budget_duration: input.budgetDuration || null,
      rpm_limit: input.rpm || null,
      tpm_limit: input.tpm || null,
      models: input.models,
      teams: input.teams?.length ? input.teams : undefined,
      auto_create_key: false,
      blocked: input.blocked ?? false,
    }),
  });
}

export async function updateUser(config: ConnectionConfig, input: UserInput): Promise<unknown> {
  return apiRequest(config, '/user/update', {
    method: 'POST',
    body: JSON.stringify({
      user_id: input.userId,
      user_alias: input.alias.trim() || null,
      user_email: input.email.trim() || null,
      user_role: input.role || null,
      max_budget: input.maxBudget || null,
      budget_duration: input.budgetDuration || null,
      rpm_limit: input.rpm || null,
      tpm_limit: input.tpm || null,
      models: input.models,
      blocked: input.blocked ?? false,
    }),
  });
}

export async function deleteUser(config: ConnectionConfig, id: string): Promise<unknown> {
  return apiRequest(config, '/user/delete', { method: 'POST', body: JSON.stringify({ user_ids: [id] }) });
}

export interface BudgetInput {
  id?: string;
  maxBudget: number;
  softBudget: number;
  duration: string;
  rpm: number;
  tpm: number;
  maxParallelRequests?: number;
  resetAt?: string;
}

export async function createBudget(config: ConnectionConfig, input: BudgetInput): Promise<unknown> {
  return apiRequest(config, '/budget/new', {
    method: 'POST',
    body: JSON.stringify({
      budget_id: input.id?.trim() || undefined,
      max_budget: input.maxBudget || null,
      soft_budget: input.softBudget || null,
      budget_duration: input.duration || null,
      rpm_limit: input.rpm || null,
      tpm_limit: input.tpm || null,
      max_parallel_requests: input.maxParallelRequests || null,
      budget_reset_at: input.resetAt?.trim() || null,
    }),
  });
}

export async function updateBudget(config: ConnectionConfig, input: BudgetInput): Promise<unknown> {
  return apiRequest(config, '/budget/update', {
    method: 'POST',
    body: JSON.stringify({
      budget_id: input.id,
      max_budget: input.maxBudget || null,
      soft_budget: input.softBudget || null,
      budget_duration: input.duration || null,
      rpm_limit: input.rpm || null,
      tpm_limit: input.tpm || null,
      max_parallel_requests: input.maxParallelRequests || null,
      budget_reset_at: input.resetAt?.trim() || null,
    }),
  });
}

export async function deleteBudget(config: ConnectionConfig, id: string): Promise<unknown> {
  return apiRequest(config, '/budget/delete', { method: 'POST', body: JSON.stringify({ id }) });
}

export async function flushCache(config: ConnectionConfig): Promise<unknown> {
  return apiRequest(config, '/cache/flushall', { method: 'POST' });
}

export async function getCacheSettings(config: ConnectionConfig): Promise<unknown> {
  return apiRequest(config, '/cache/settings');
}

export async function blockModel(config: ConnectionConfig, modelId: string): Promise<unknown> {
  return apiRequest(config, '/model/block', { method: 'POST', body: JSON.stringify({ model_id: modelId }) });
}

export async function unblockModel(config: ConnectionConfig, modelId: string): Promise<unknown> {
  return apiRequest(config, '/model/unblock', { method: 'POST', body: JSON.stringify({ model_id: modelId }) });
}

export interface CredentialInput {
  name: string;
  displayName: string;
  provider: string;
  credentialValues: Record<string, string>;
  credentialValuesToDelete?: string[];
  originalName?: string;
}

export async function createCredential(config: ConnectionConfig, input: CredentialInput): Promise<unknown> {
  return apiRequest(config, '/credentials', {
    method: 'POST',
    body: JSON.stringify({
      credential_name: input.name.trim(),
      display_name: input.displayName.trim() || input.name.trim(),
      credential_info: { custom_llm_provider: input.provider },
      credential_values: input.credentialValues,
    }),
  });
}

export async function updateCredential(config: ConnectionConfig, input: CredentialInput): Promise<unknown> {
  const payload: JsonRecord = {
    credential_name: input.name.trim(),
    display_name: input.displayName.trim() || input.name.trim(),
    credential_info: { custom_llm_provider: input.provider },
    credential_values: input.credentialValues,
  };
  if (input.credentialValuesToDelete?.length) payload.credential_values_to_delete = input.credentialValuesToDelete;
  return apiRequest(config, `/credentials/${encodeURIComponent(input.originalName || input.name)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteCredential(config: ConnectionConfig, name: string): Promise<unknown> {
  return apiRequest(config, `/credentials/${encodeURIComponent(name)}`, { method: 'DELETE' });
}

export interface PassThroughInput {
  id?: string;
  displayName: string;
  path: string;
  target: string;
  methods: string[];
  headers: string;
  defaultQueryParams: string;
  includeSubpath: boolean;
  costPerRequest: number;
  timeout?: number;
  auth: boolean;
}

function passThroughPayload(input: PassThroughInput): JsonRecord {
  const payload: JsonRecord = {
    path: input.path.trim(),
    target: input.target.trim(),
    methods: input.methods.length ? input.methods : ['GET'],
    headers: parseJsonObject(input.headers),
    default_query_params: parseJsonObject(input.defaultQueryParams),
    include_subpath: input.includeSubpath,
    cost_per_request: input.costPerRequest || undefined,
    auth: input.auth,
    display_name: input.displayName.trim() || input.path.trim(),
  };
  if (input.id) payload.id = input.id;
  if (input.timeout !== undefined && !Number.isNaN(input.timeout)) payload.timeout = input.timeout;
  return payload;
}

export async function createPassThrough(config: ConnectionConfig, input: PassThroughInput): Promise<unknown> {
  return apiRequest(config, '/config/pass_through_endpoint', { method: 'POST', body: JSON.stringify(passThroughPayload(input)) });
}

export async function updatePassThrough(config: ConnectionConfig, input: PassThroughInput): Promise<unknown> {
  return apiRequest(config, `/config/pass_through_endpoint/${encodeURIComponent(input.id || '')}`, { method: 'POST', body: JSON.stringify(passThroughPayload(input)) });
}

export async function deletePassThrough(config: ConnectionConfig, endpointId: string): Promise<unknown> {
  return apiRequest(config, `/config/pass_through_endpoint?endpoint_id=${encodeURIComponent(endpointId)}`, { method: 'DELETE' });
}

export async function getRouterSettings(config: ConnectionConfig): Promise<RouterField[]> {
  const payload = await apiRequest<unknown>(config, '/router/settings');
  const body = asRecord(payload);
  const rows = Array.isArray(payload) ? payload : Array.isArray(body.fields) ? body.fields : [];
  return rows.filter((item) => item && typeof item === 'object').map((item, index) => normalizeRouterField(item, index));
}

export async function updateRouterSettings(config: ConnectionConfig, settings: Record<string, unknown>): Promise<unknown> {
  return apiRequest(config, '/config/update', { method: 'POST', body: JSON.stringify({ router_settings: settings }) });
}

export async function testCacheConnection(config: ConnectionConfig, settings: Record<string, unknown>): Promise<{ status: string; message?: string; error?: string | null }> {
  const payload = await apiRequest<unknown>(config, '/cache/settings/test', { method: 'POST', body: JSON.stringify({ cache_settings: settings }) });
  const body = asRecord(payload);
  return {
    status: asString(body.status, 'failed'),
    message: asString(body.message) || undefined,
    error: asString(body.error) || undefined,
  };
}

export async function saveCacheSettings(config: ConnectionConfig, settings: Record<string, unknown>): Promise<unknown> {
  return apiRequest(config, '/cache/settings', { method: 'POST', body: JSON.stringify({ cache_settings: settings }) });
}

export async function updateDeploymentWarning(
  config: ConnectionConfig,
  warningId: string,
  update: { ignored: boolean; snooze_seconds?: number },
): Promise<unknown> {
  return apiRequest(config, `/health/deployment_warnings/${encodeURIComponent(warningId)}`, {
    method: 'PATCH',
    body: JSON.stringify(update),
  });
}

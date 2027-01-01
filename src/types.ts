export type PageKey = 'overview' | 'logs' | 'models' | 'keys' | 'teams' | 'users' | 'budgets' | 'playground' | 'console';
export type RangeKey = '12h' | '24h' | '7d' | '30d';
export type DataSource = 'live';

export interface RequestLog {
  id: string;
  requestId: string;
  timestamp: string;
  model: string;
  provider: string;
  project: string;
  team: string;
  keyAlias: string;
  keyId: string;
  environment: 'Production' | 'Staging';
  status: 'success' | 'error';
  httpStatus: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cost: number;
  latencyMs: number;
  ttftMs: number;
  cached: boolean;
  endUser: string;
  callType: string;
  error?: string;
  sessionId: string;
  metadata: Record<string, string | number | boolean | null>;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  upstream: string;
  mode: string;
  inputPrice: number;
  outputPrice: number;
  contextWindow: number;
  status: 'healthy' | 'degraded' | 'unhealthy' | 'unknown';
  deployments: number;
  region: string;
  rpmLimit: number;
  tpmLimit: number;
}

export interface ModelDeployment {
  id: string;
  modelName: string;
  provider: string;
  upstream: string;
  mode: string;
  blocked: boolean;
  params: Record<string, unknown>;
  info: Record<string, unknown>;
  raw: Record<string, unknown>;
}

export type KeyStatus = 'active' | 'blocked' | 'overBudget' | 'expired';

export interface BudgetLimit {
  budget_duration: string;
  max_budget: number | null;
}

/** Full virtual key row from `/key/list` or `/key/info`, only the fields the dashboard reads. */
export interface KeyRecord {
  token_id?: string;
  token?: string;
  key_name?: string;
  key_alias?: string | null;
  spend?: number;
  total_spend?: number;
  max_budget?: number | null;
  soft_budget?: number | null;
  litellm_budget_table?: { soft_budget?: number | null } | null;
  budget_duration?: string | null;
  budget_reset_at?: string | null;
  models?: string[];
  blocked?: boolean | null;
  rpm_limit?: number | null;
  tpm_limit?: number | null;
  tpd_limit?: number | null;
  max_parallel_requests?: number | null;
  team_id?: string | null;
  user_id?: string | null;
  organization_id?: string | null;
  project_id?: string | null;
  created_at?: string | null;
  created_by?: string | null;
  updated_at?: string | null;
  last_active?: string | null;
  expires?: string | null;
  duration?: string | null;
  last_rotation_at?: string | null;
  rotation_interval?: string | null;
  auto_rotate?: boolean | null;
  allowed_routes?: string[] | null;
  allowed_ips?: string[] | null;
  tags?: string[] | null;
  enable_prompt_caching?: boolean | null;
  metadata?: Record<string, unknown> | null;
  object_permission?: Record<string, unknown> | null;
  budget_limits?: BudgetLimit[] | null;
  model_max_budget?: Record<string, number> | null;
  model_tpm_limit?: Record<string, number> | null;
  model_rpm_limit?: Record<string, number> | null;
  tag_rpm_limit?: Record<string, number> | null;
  guardrails?: string[] | null;
  policies?: string[] | null;
  prompts?: string[] | null;
  router_settings?: Record<string, unknown> | null;
  budget_fallbacks?: Record<string, string[]> | null;
  [key: string]: unknown;
}

/** One inherited or own budget that applies to a key, in enforcement order. */
export interface AppliedBudget {
  scope: 'Key' | 'Team' | 'Team member' | 'User';
  name: string;
  spend: number;
  limit: number | null;
  duration: string | null;
  resetAt: string | null;
}

export interface ApiKey {
  id: string;
  alias: string;
  /** Raw `key_name` from LiteLLM: a short display form of the key, not the secret. */
  keyName: string;
  prefix: string;
  team: string;
  project: string;
  models: string[];
  spend: number;
  budget: number;
  budgetDuration: string;
  rpm: number;
  tpm: number;
  createdAt: string;
  lastUsed: string | null;
  status: 'active' | 'blocked' | 'revoked';
  environment: 'Production' | 'Staging';
  userId: string;
  teamId?: string;
  budgetId?: string;
  /** Full `/key/list` or `/key/info` object, kept for the detail page. */
  raw: KeyRecord;
}

export interface TeamMember {
  userId: string;
  email?: string;
  role: string;
  spend: number;
  maxBudget: number;
}

export interface Team {
  id: string;
  alias: string;
  members: TeamMember[];
  spend: number;
  maxBudget: number;
  models: string[];
  rpm: number;
  tpm: number;
  budgetDuration: string;
  blocked: boolean;
  createdAt: string;
  raw: Record<string, unknown>;
}

export interface User {
  id: string;
  alias: string;
  email: string;
  role: string;
  spend: number;
  maxBudget: number;
  teams: string[];
  models: string[];
  rpm: number;
  tpm: number;
  blocked: boolean;
  createdAt: string;
  raw: Record<string, unknown>;
}

export interface Budget {
  id: string;
  name: string;
  maxBudget: number;
  softBudget: number;
  rpm: number;
  tpm: number;
  duration: string;
  resetAt: string;
  raw: Record<string, unknown>;
}

export interface CredentialFieldDef {
  key: string;
  label: string;
  placeholder: string | null;
  tooltip: string | null;
  required: boolean;
  fieldType: string;
  options: string[] | null;
  defaultValue: string | null;
}

export interface ProviderFieldDef {
  provider: string;
  providerDisplayName: string;
  litellmProvider: string;
  credentialFields: CredentialFieldDef[];
  defaultModelPlaceholder: string;
}

export interface Credential {
  name: string;
  displayName: string;
  provider: string;
  info: Record<string, unknown>;
  values: Record<string, unknown>;
  source: string;
  raw: Record<string, unknown>;
}

export interface PassThroughEndpoint {
  id: string;
  path: string;
  target: string;
  methods: string[];
  headers: Record<string, unknown>;
  defaultQueryParams: Record<string, unknown>;
  includeSubpath: boolean;
  costPerRequest: number;
  timeout: number | null;
  auth: boolean;
  displayName: string;
  raw: Record<string, unknown>;
}

export interface HealthCheck {
  modelName: string;
  modelId: string | null;
  status: string;
  healthyCount: number;
  unhealthyCount: number;
  errorMessage: string | null;
  responseTimeMs: number | null;
  checkedAt: string;
  details: unknown;
}

export interface DeploymentWarning {
  id: string;
  severity: string;
  ignored: boolean;
  ignoredUntil: string;
  raw: Record<string, unknown>;
}

export interface RouterField {
  fieldName: string;
  fieldType: string;
  fieldValue: unknown;
  fieldDefault: unknown;
  fieldDescription: string;
  uiFieldName: string;
  options: string[] | null;
}

export interface DailyPoint {
  date: string;
  requests: number;
  successful: number;
  failed: number;
  cached: number;
  spend: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  p50: number;
  p99: number;
}

export interface DailyMetrics {
  spend: number;
  requests: number;
  successful: number;
  failed: number;
  tokens: number;
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  responseTimeMs: number;
  timedRequests: number;
}

export interface DailyBreakdownEntry {
  metrics: DailyMetrics;
  keyAlias?: string;
  keyExists?: boolean;
}

export interface DailyBreakdown {
  models: Record<string, DailyBreakdownEntry>;
  modelGroups: Record<string, DailyBreakdownEntry>;
  providers: Record<string, DailyBreakdownEntry>;
  apiKeys: Record<string, DailyBreakdownEntry>;
}

export interface DailyAggregate {
  date: string;
  metrics: DailyMetrics;
  breakdown: DailyBreakdown;
}

export interface DailySeriesPoint {
  date: string;
  metrics: DailyMetrics;
}

export type DailyTotals = DailyMetrics;

export interface UsageBucket {
  start: string;
  requests: number;
  successful: number;
  failed: number;
  spend: number;
  tokens: number;
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
}

export interface UsageBucketsResponse {
  start: string;
  end: string;
  bucketMinutes: number;
  buckets: UsageBucket[];
  totals: { requests: number; successful: number; failed: number; spend: number; tokens: number };
  complete: boolean;
  pagesFetched: number;
  truncated: boolean;
}

export interface DashboardData {
  logs: RequestLog[];
  models: ModelInfo[];
  deployments: ModelDeployment[];
  keys: ApiKey[];
  teams: Team[];
  users: User[];
  budgets: Budget[];
  credentials: Credential[];
  providerFields: ProviderFieldDef[];
  passThroughEndpoints: PassThroughEndpoint[];
  healthChecks: HealthCheck[];
  deploymentWarnings: DeploymentWarning[];
  routerSettings: RouterField[];
  modelDeprecations?: Record<string, unknown>;
  daily?: DailyAggregate[];
  dailyTotals?: DailyTotals;
  dailyByModel?: Record<string, DailySeriesPoint[]>;
  generatedAt: string;
  source: DataSource;
  partialErrors: string[];
  logTotal?: number;
  keyTotal?: number;
  health?: { status: string; db?: string };
}

export interface ConnectionConfig {
  baseUrl: string;
  apiKey: string;
  rememberKey: boolean;
}

export interface ToastMessage {
  id: number;
  title: string;
  description?: string;
  tone?: 'default' | 'success' | 'error';
}

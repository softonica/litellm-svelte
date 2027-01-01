import type { ApiKey, AppliedBudget, DailyAggregate, DailyBreakdown, DailyMetrics, DailyPoint, DailyTotals, KeyRecord, KeyStatus, ModelInfo, RangeKey, RequestLog, Team, User } from '../types';
import { isoDate, percentile } from './format';

export function rangeHours(range: RangeKey): number {
  return range === '12h' ? 12 : range === '24h' ? 24 : range === '7d' ? 168 : 720;
}

export function rangeWindowMs(range: RangeKey): number {
  return rangeHours(range) * 3600000;
}

export function rangeDays(range: RangeKey): number {
  return range === '7d' ? 7 : range === '30d' ? 30 : 1;
}

export function filterByPeriod(logs: RequestLog[], range: RangeKey, previous = false): RequestLog[] {
  const now = Date.now();
  const days = rangeDays(range);
  let start: number;
  let end: number;
  if (range === '12h' || range === '24h') {
    const span = rangeWindowMs(range);
    end = previous ? now - span : now;
    start = end - span;
  } else {
    const today = new Date(now);
    today.setUTCHours(0, 0, 0, 0);
    const currentStart = today.getTime() - (days - 1) * 86400000;
    start = previous ? currentStart - days * 86400000 : currentStart;
    end = previous ? currentStart : now;
  }
  return logs.filter((log) => {
    const time = new Date(log.timestamp).getTime();
    return time >= start && time < end;
  });
}

export function summarize(logs: RequestLog[]) {
  const requests = logs.length;
  const failed = logs.filter((log) => log.status === 'error').length;
  const spend = logs.reduce((sum, log) => sum + log.cost, 0);
  const tokens = logs.reduce((sum, log) => sum + log.totalTokens, 0);
  const promptTokens = logs.reduce((sum, log) => sum + log.promptTokens, 0);
  const completionTokens = logs.reduce((sum, log) => sum + log.completionTokens, 0);
  const latencies = logs.map((log) => log.latencyMs);
  const cached = logs.filter((log) => log.cached).length;
  return {
    requests,
    failed,
    successful: requests - failed,
    cached,
    errorRate: requests ? (failed / requests) * 100 : 0,
    spend,
    tokens,
    promptTokens,
    completionTokens,
    p50: percentile(latencies, 0.5),
    p99: percentile(latencies, 0.99),
    cacheRate: requests ? (cached / requests) * 100 : 0,
  };
}

export function dailyFromLogs(logs: RequestLog[], days: number, endTime = Date.now()): DailyPoint[] {
  const points: DailyPoint[] = [];
  const end = new Date(endTime);
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(end);
    day.setUTCDate(end.getUTCDate() - offset);
    const key = isoDate(day);
    const rows = logs.filter((log) => log.timestamp.slice(0, 10) === key);
    const stats = summarize(rows);
    points.push({
      date: key,
      requests: stats.requests,
      successful: stats.successful,
      failed: stats.failed,
      cached: stats.cached,
      spend: stats.spend,
      promptTokens: stats.promptTokens,
      completionTokens: stats.completionTokens,
      totalTokens: stats.tokens,
      p50: stats.p50,
      p99: stats.p99,
    });
  }
  return points;
}

export function pointsForRange(points: DailyPoint[], range: RangeKey, previous = false): DailyPoint[] {
  const count = rangeDays(range);
  const end = previous ? points.length - count : points.length;
  return points.slice(Math.max(0, end - count), Math.max(0, end));
}

export function summarizePoints(points: DailyPoint[]) {
  const requests = points.reduce((sum, point) => sum + point.requests, 0);
  const failed = points.reduce((sum, point) => sum + point.failed, 0);
  const successful = points.reduce((sum, point) => sum + point.successful, 0);
  const cached = points.reduce((sum, point) => sum + (point.cached || 0), 0);
  const spend = points.reduce((sum, point) => sum + point.spend, 0);
  const tokens = points.reduce((sum, point) => sum + point.totalTokens, 0);
  const promptTokens = points.reduce((sum, point) => sum + point.promptTokens, 0);
  const completionTokens = points.reduce((sum, point) => sum + point.completionTokens, 0);
  const weighted = (key: 'p50' | 'p99') => {
    const weight = points.reduce((sum, point) => sum + point.requests, 0);
    return weight ? points.reduce((sum, point) => sum + point[key] * point.requests, 0) / weight : 0;
  };
  return { requests, failed, successful, cached, errorRate: requests ? failed / requests * 100 : 0, spend, tokens, promptTokens, completionTokens, p50: weighted('p50'), p99: weighted('p99'), cacheRate: requests ? cached / requests * 100 : 0 };
}

export interface ModelStats extends ModelInfo {
  requests: number;
  failed: number;
  errorRate: number;
  spend: number;
  tokens: number;
  p50: number;
  p99: number;
  averageCost: number;
}

export function modelStatistics(models: ModelInfo[], logs: RequestLog[]): ModelStats[] {
  return models.map((model) => {
    const rows = logs.filter((log) => log.model === model.name);
    const stats = summarize(rows);
    return { ...model, ...stats, averageCost: rows.length ? stats.spend / rows.length : 0 };
  }).sort((a, b) => b.requests - a.requests);
}

export interface ProjectStats {
  name: string;
  description: string;
  environment: 'Production' | 'Staging';
  requests: number;
  errorRate: number;
  spend: number;
  tokens: number;
  p50: number;
  p99: number;
  lastRun: string | null;
  models: string[];
  daily: number[];
}

export const projectDescriptions: Record<string, string> = {
  'Support Copilot': 'Customer response assistant',
  'Web Scraper': 'Structured website extraction',
  'Document AI': 'PDF retrieval pipeline',
  'Data Analyst': 'Natural-language SQL agent',
  'Content Engine': 'Editorial generation workflow',
  'Search API': 'Hybrid semantic retrieval',
};

export function projectStatistics(logs: RequestLog[]): ProjectStats[] {
  const names = [...new Set(logs.map((log) => log.project))];
  return names.map((name) => {
    const rows = logs.filter((log) => log.project === name);
    const stats = summarize(rows);
    const recent = [...rows].sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
    return {
      name,
      description: projectDescriptions[name] || 'LiteLLM application',
      environment: (rows.some((row) => row.environment === 'Production') ? 'Production' : 'Staging') as 'Production' | 'Staging',
      requests: stats.requests,
      errorRate: stats.errorRate,
      spend: stats.spend,
      tokens: stats.tokens,
      p50: stats.p50,
      p99: stats.p99,
      lastRun: recent?.timestamp || null,
      models: [...new Set(rows.map((row) => row.model))],
      daily: dailyFromLogs(rows, 14).map((point) => point.requests),
    };
  }).sort((a, b) => b.requests - a.requests);
}

export function keyStatistics(keys: ApiKey[], logs: RequestLog[], deriveSpend = true): ApiKey[] {
  return keys.map((key) => {
    const rows = logs.filter((log) => log.keyId === key.id || log.keyAlias === key.alias);
    const last = [...rows].sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
    return {
      ...key,
      spend: deriveSpend && rows.length ? rows.reduce((sum, row) => sum + row.cost, 0) : key.spend,
      lastUsed: last?.timestamp || key.lastUsed,
    };
  });
}

function textValue(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function numberValue(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Budgets only count when the limit is a real positive number; `0` and `null` mean "no limit". */
function positiveLimit(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Key status in enforcement order (spec §7.1): blocked, then over budget,
 * then expired, otherwise active.
 */
export function keyStatus(record: KeyRecord, budgets: AppliedBudget[], now = Date.now()): KeyStatus {
  if (record.blocked === true) return 'blocked';
  if (budgets.some((budget) => budget.limit !== null && budget.limit > 0 && budget.spend >= budget.limit)) return 'overBudget';
  const expires = textValue(record.expires);
  if (expires) {
    const expiresAt = Date.parse(expires);
    if (Number.isFinite(expiresAt) && expiresAt < now) return 'expired';
  }
  return 'active';
}

/** Budgets that apply to a key, in enforcement order: Key, Team, Team member, User. */
export function appliedBudgets(input: { key: ApiKey; record?: KeyRecord; team?: Team; user?: User }): AppliedBudget[] {
  const { key, record, team, user } = input;
  const raw: KeyRecord = record ?? key.raw ?? {};
  const rows: AppliedBudget[] = [];
  const keyUserId = textValue(raw.user_id) || key.userId;
  const keyLimit = positiveLimit(record ? record.max_budget : raw.max_budget ?? key.budget);
  if (keyLimit !== null) {
    rows.push({
      scope: 'Key',
      name: textValue(raw.key_alias) || textValue(raw.key_name) || key.id,
      spend: numberValue(raw.spend ?? key.spend),
      limit: keyLimit,
      duration: textValue(raw.budget_duration) || null,
      resetAt: textValue(raw.budget_reset_at) || null,
    });
  }
  if (team) {
    const teamLimit = positiveLimit(team.maxBudget);
    if (teamLimit !== null) {
      rows.push({
        scope: 'Team',
        name: textValue(team.alias) || team.id,
        spend: numberValue(team.spend),
        limit: teamLimit,
        duration: textValue(team.budgetDuration) || null,
        resetAt: textValue(team.raw?.budget_reset_at) || null,
      });
    }
    const member = team.members?.find((row) => row.userId === keyUserId);
    const memberLimit = member ? positiveLimit(member.maxBudget) : null;
    if (member && memberLimit !== null) {
      rows.push({
        scope: 'Team member',
        name: textValue(member.email) || member.userId,
        spend: numberValue(member.spend),
        limit: memberLimit,
        duration: null,
        resetAt: null,
      });
    }
  }
  if (user) {
    const userLimit = positiveLimit(user.maxBudget);
    if (userLimit !== null) {
      rows.push({
        scope: 'User',
        name: textValue(user.alias) || textValue(user.email) || user.id,
        spend: numberValue(user.spend),
        limit: userLimit,
        duration: null,
        resetAt: null,
      });
    }
  }
  return rows;
}

function objectValue(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValues(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
}

/** Positive numeric entries of a limit map; zero, null and junk mean "no limit". */
function limitEntries(value: unknown): [string, number][] {
  return Object.entries(objectValue(value)).flatMap(([name, raw]) => {
    const limit = positiveLimit(raw);
    return limit === null ? [] : [[name, limit] as [string, number]];
  });
}

function timeValue(value: unknown): number | null {
  const text = textValue(value);
  if (!text) return null;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

export type RotationState = 'never' | 'off' | 'moot' | 'warn' | 'ok';

const EXPIRY_WARNING_MS = 7 * 86400000;

/**
 * Rotation dot state for the lifecycle timeline (spec §7.2): never rotated and
 * not rotating, auto-rotation turned off, rotation scheduled after the key
 * expires, expiring within a week, otherwise ok.
 */
export function rotationState(record: KeyRecord, now = Date.now()): RotationState {
  const lastRotation = timeValue(record.last_rotation_at);
  const expires = timeValue(record.expires);
  if (lastRotation !== null && expires !== null && lastRotation > expires) return 'moot';
  if (lastRotation !== null && record.auto_rotate === false) return 'off';
  if (expires !== null && expires - now <= EXPIRY_WARNING_MS) return 'warn';
  if (lastRotation === null && record.auto_rotate !== true) return 'never';
  return 'ok';
}

export interface AccessSummary {
  mode: 'all-team' | 'all-proxy' | 'list';
  models: string[];
}

const ALL_TEAM_MODELS = 'all-team-models';
const ALL_PROXY_MODELS = 'all-proxy-models';

/** Model access shown on the Overview card; empty and sentinel lists mean an all-models grant. */
export function accessSummary(record: KeyRecord): AccessSummary {
  const models = stringValues(record.models);
  if (models.includes(ALL_TEAM_MODELS)) return { mode: 'all-team', models: [] };
  if (models.includes(ALL_PROXY_MODELS)) return { mode: 'all-proxy', models: [] };
  if (models.length === 0) return { mode: textValue(record.team_id) ? 'all-team' : 'all-proxy', models: [] };
  return { mode: 'list', models };
}

/** True when the key sets any rate limit: scalar, per-model or per-tag. */
export function hasRateLimits(record: KeyRecord): boolean {
  if ([record.rpm_limit, record.tpm_limit, record.tpd_limit, record.max_parallel_requests]
    .some((value) => positiveLimit(value) !== null)) return true;
  const metadata = objectValue(record.metadata);
  return [metadata.model_rpm_limit, metadata.model_tpm_limit, metadata.tag_rpm_limit,
    record.model_rpm_limit, record.model_tpm_limit, record.tag_rpm_limit]
    .some((value) => limitEntries(value).length > 0);
}

/** Optional Overview blocks that hold no data, in the official strip order (spec §7.2). */
export function missingSections(record: KeyRecord): string[] {
  const metadata = objectValue(record.metadata);
  const permission = objectValue(record.object_permission);
  const guardrails = [...stringValues(record.guardrails), ...stringValues(metadata.guardrails)];
  const policies = [...stringValues(record.policies), ...stringValues(metadata.policies)];
  const mcpServers = [
    ...stringValues(permission.mcp_servers),
    ...stringValues(permission.mcp_access_groups),
    ...stringValues(permission.mcp_toolsets),
  ];
  const vectorStores = stringValues(permission.vector_stores);
  const agents = [...stringValues(permission.agents), ...stringValues(permission.agent_access_groups)];
  const skills = stringValues(permission.skills);
  const disabledCallbacks = [
    ...stringValues(record.litellm_disabled_callbacks),
    ...stringValues(metadata.litellm_disabled_callbacks),
  ];
  // `metadata.logging` holds integration objects, so only its length matters here.
  const loggingIntegrations = Array.isArray(metadata.logging) ? metadata.logging.length : 0;
  const missing: string[] = [];
  if (!hasRateLimits(record)) missing.push('rate limits');
  if (mcpServers.length === 0) missing.push('MCP servers');
  if (vectorStores.length === 0) missing.push('vector stores');
  if (agents.length === 0) missing.push('agents');
  if (skills.length === 0) missing.push('skills');
  if (guardrails.length === 0) missing.push('guardrails');
  if (policies.length === 0) missing.push('policies');
  if (disabledCallbacks.length === 0 && loggingIntegrations === 0) missing.push('logging');
  return missing;
}

export function emptyDailyTotals(): DailyTotals {
  return {
    spend: 0,
    requests: 0,
    successful: 0,
    failed: 0,
    tokens: 0,
    promptTokens: 0,
    completionTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    responseTimeMs: 0,
    timedRequests: 0,
  };
}

export function addDailyMetrics(a: DailyMetrics, b: DailyMetrics): DailyMetrics {
  return {
    spend: a.spend + b.spend,
    requests: a.requests + b.requests,
    successful: a.successful + b.successful,
    failed: a.failed + b.failed,
    tokens: a.tokens + b.tokens,
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheCreationTokens: a.cacheCreationTokens + b.cacheCreationTokens,
    responseTimeMs: a.responseTimeMs + b.responseTimeMs,
    timedRequests: a.timedRequests + b.timedRequests,
  };
}

export function summarizeDailyMetrics(points: readonly { metrics: DailyMetrics }[]): DailyTotals {
  return points.reduce((total, point) => addDailyMetrics(total, point.metrics), emptyDailyTotals());
}

export function filterDailyRange<T extends { date: string }>(points: readonly T[], range: RangeKey, now = Date.now()): T[] {
  const endKey = isoDate(new Date(now));
  const daysBack = range === '12h' || range === '24h' ? 0 : rangeDays(range);
  const startKey = isoDate(new Date(now - daysBack * 86400000));
  return points
    .filter((point) => point.date >= startKey && point.date <= endKey)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function filterPreviousDailyRange<T extends { date: string }>(points: readonly T[], range: RangeKey, now = Date.now()): T[] {
  const daysBack = range === '12h' || range === '24h' ? 0 : rangeDays(range);
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const endKey = isoDate(new Date(today.getTime() - (daysBack + 1) * 86400000));
  const startKey = isoDate(new Date(today.getTime() - (daysBack * 2 + 1) * 86400000));
  return points
    .filter((point) => point.date >= startKey && point.date <= endKey)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface BreakdownRow {
  name: string;
  metrics: DailyMetrics;
  keyAlias?: string;
  keyExists?: boolean;
}

export function rollupBreakdown(daily: readonly DailyAggregate[], dimension: keyof DailyBreakdown): BreakdownRow[] {
  const rows = new Map<string, BreakdownRow>();
  daily.forEach((day) => {
    Object.entries(day.breakdown[dimension]).forEach(([name, entry]) => {
      const existing = rows.get(name);
      if (existing) {
        existing.metrics = addDailyMetrics(existing.metrics, entry.metrics);
        if (entry.keyAlias !== undefined) existing.keyAlias = entry.keyAlias;
        if (entry.keyExists !== undefined) existing.keyExists = entry.keyExists;
        return;
      }
      rows.set(name, {
        name,
        metrics: { ...entry.metrics },
        ...(entry.keyAlias !== undefined ? { keyAlias: entry.keyAlias } : {}),
        ...(entry.keyExists !== undefined ? { keyExists: entry.keyExists } : {}),
      });
    });
  });
  return [...rows.values()].sort((a, b) =>
    b.metrics.spend - a.metrics.spend
    || b.metrics.tokens - a.metrics.tokens
    || b.metrics.requests - a.metrics.requests
    || a.name.localeCompare(b.name));
}

export type UsageMetric = 'spend' | 'tokens' | 'requests';

export function metricValue(metrics: DailyMetrics, metric: UsageMetric): number {
  return metrics[metric];
}

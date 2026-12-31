import type { ApiKey, DailyAggregate, DailyBreakdown, DailyMetrics, DailyPoint, DailyTotals, ModelInfo, RangeKey, RequestLog } from '../types';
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

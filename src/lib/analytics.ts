import type { ApiKey, DailyPoint, ModelInfo, PageKey, RangeKey, RequestLog } from '../types';
import { isoDate, percentile } from './format';

const RANGE_VALUES: RangeKey[] = ['12h', '24h', '7d', '30d'];

export function rangeHours(range: RangeKey): number {
  return range === '12h' ? 12 : range === '24h' ? 24 : range === '7d' ? 168 : 720;
}

export function rangeWindowMs(range: RangeKey): number {
  return rangeHours(range) * 3600000;
}

export function rangeDays(range: RangeKey): number {
  return range === '7d' ? 7 : range === '30d' ? 30 : 1;
}

function sqlUtc(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

export function logsQueryWindow(range: RangeKey, now = Date.now()): { start: string; end: string } {
  const span = rangeWindowMs(range) * 2;
  return { start: sqlUtc(new Date(now - span)), end: sqlUtc(new Date(now)) };
}

export function resolveInitialRange(saved: unknown, migrated: boolean): RangeKey {
  if (!migrated) return '12h';
  return typeof saved === 'string' && RANGE_VALUES.includes(saved as RangeKey) ? (saved as RangeKey) : '12h';
}

export function needsRangeLogs(page: PageKey, range: RangeKey, project: string): boolean {
  return page !== 'overview' || range === '12h' || range === '24h' || project !== 'all';
}

export function rangeStart(range: RangeKey, now = Date.now()): number {
  return now - rangeWindowMs(range);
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

export function mergeDailyFromLogs(
  daily: DailyPoint[],
  dailyByModel: Record<string, DailyPoint[]>,
  logs: RequestLog[],
): { daily: DailyPoint[]; dailyByModel: Record<string, DailyPoint[]> } {
  const mergePoints = (points: DailyPoint[], sourceLogs: RequestLog[]): DailyPoint[] => {
    const logPoints = dailyFromLogs(sourceLogs, 60);
    const byDate = new Map(logPoints.map((point) => [point.date, point]));
    return points.map((point) => {
      const logPoint = byDate.get(point.date);
      if (!logPoint) return point;
      if (!point.requests && logPoint.requests) return { ...logPoint, date: point.date };
      return { ...point, p50: logPoint.p50, p99: logPoint.p99, cached: logPoint.cached };
    });
  };
  const nextDaily = mergePoints(daily, logs);
  const nextByModel: Record<string, DailyPoint[]> = {};
  for (const [name, points] of Object.entries(dailyByModel)) {
    nextByModel[name] = mergePoints(points, logs.filter((log) => log.model === name));
  }
  return { daily: nextDaily, dailyByModel: nextByModel };
}

export function hourlyFromLogs(logs: RequestLog[], endTime = Date.now(), hours = 24): DailyPoint[] {
  const end = new Date(endTime);
  end.setUTCMinutes(0, 0, 0);
  const points: DailyPoint[] = [];
  for (let offset = hours - 1; offset >= 0; offset -= 1) {
    const bucket = new Date(end.getTime() - offset * 3600000);
    const next = bucket.getTime() + 3600000;
    const rows = logs.filter((log) => {
      const time = new Date(log.timestamp).getTime();
      return time >= bucket.getTime() && time < next;
    });
    const stats = summarize(rows);
    points.push({ date: bucket.toISOString(), requests: stats.requests, successful: stats.successful, failed: stats.failed, cached: stats.cached, spend: stats.spend, promptTokens: stats.promptTokens, completionTokens: stats.completionTokens, totalTokens: stats.tokens, p50: stats.p50, p99: stats.p99 });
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

import type { DailyAggregate, DailyPoint, DailySeriesPoint, DailyTotals, RangeKey, UsageBucket, UsageBucketsResponse } from "../types";
import { rollupBreakdown } from "./analytics";
import { isoDate } from "./format";

export function maskKeyId(id: string): string {
  return id.length <= 12 ? id : `${id.slice(0, 8)}…`;
}

export function toDailyPoints(points: readonly DailySeriesPoint[]): DailyPoint[] {
  return points.map((point) => ({
    date: point.date,
    requests: point.metrics.requests,
    successful: point.metrics.successful,
    failed: point.metrics.failed,
    cached: 0,
    spend: point.metrics.spend,
    promptTokens: point.metrics.promptTokens,
    completionTokens: point.metrics.completionTokens,
    totalTokens: point.metrics.tokens,
    p50: 0,
    p99: 0,
  }));
}

export type LogsPanelState = "loading" | "error" | "empty-filtered" | "hidden" | "table";

export function logsPanelState(input: {
  loading: boolean;
  error: boolean;
  rowCount: number;
  hasFilters: boolean;
}): LogsPanelState {
  if (input.loading) return "loading";
  if (input.error) return "error";
  if (input.rowCount === 0) return input.hasFilters ? "empty-filtered" : "hidden";
  return "table";
}

export interface LogsFilterInput {
  search: string;
  status: string;
  model: string;
  cache: string;
  range: string;
}

export function hasLogsFilters(input: LogsFilterInput): boolean {
  return Boolean(
    input.search.trim()
    || input.status !== "all"
    || input.model !== "all"
    || input.cache !== "all"
    || input.range !== "24h",
  );
}

export function resolveLogsPage(input: {
  requestedPage: number;
  resultPage: number;
  rowCount: number;
  total: number;
  totalPages: number;
  pageSize: number;
}): number {
  if (input.requestedPage !== input.resultPage) return Math.max(1, input.resultPage);
  if (input.rowCount === 0 && input.total > 0 && input.requestedPage > 1) {
    const validPages = Math.max(1, Math.min(input.totalPages, Math.ceil(input.total / Math.max(1, input.pageSize))));
    return validPages < input.requestedPage ? validPages : 1;
  }
  return input.requestedPage;
}

export interface LogsQueryKeyInput {
  range: string;
  page: number;
  pageSize: number;
  status: string;
  model: string;
  cache: string;
  search: string;
  sortBy: string;
  sortOrder: string;
}

export function logsQueryKey(input: LogsQueryKeyInput): string {
  return JSON.stringify([
    input.range,
    input.page,
    input.pageSize,
    input.status,
    input.model,
    input.cache,
    input.search,
    input.sortBy,
    input.sortOrder,
  ]);
}

export interface BucketSpec {
  start: string;
  end: string;
  bucketMinutes: 60 | 360;
}

export function bucketSpecForRange(range: RangeKey, now = Date.now()): BucketSpec | null {
  if (range === "24h") {
    const day = isoDate(new Date(now));
    return { start: `${day}T00:00:00Z`, end: `${day}T23:59:59Z`, bucketMinutes: 60 };
  }
  if (range === "7d") {
    const today = new Date(now);
    const endDay = isoDate(today);
    const startDay = isoDate(new Date(today.getTime() - 7 * 86400000));
    return { start: `${startDay}T00:00:00Z`, end: `${endDay}T23:59:59Z`, bucketMinutes: 360 };
  }
  return null;
}

export function bucketsToDailyPoints(buckets: readonly UsageBucket[]): DailyPoint[] {
  return buckets.map((bucket) => ({
    date: bucket.start,
    requests: bucket.requests,
    successful: bucket.successful,
    failed: bucket.failed,
    cached: 0,
    spend: bucket.spend,
    promptTokens: bucket.promptTokens,
    completionTokens: bucket.completionTokens,
    totalTokens: bucket.tokens,
    p50: 0,
    p99: 0,
  }));
}

export function resolveOverviewSeries(input: {
  daily: DailyPoint[];
  buckets: UsageBucket[] | null;
  bucketComplete?: boolean;
}): DailyPoint[] {
  const { daily, buckets, bucketComplete } = input;
  if (!buckets || buckets.length === 0 || bucketComplete === false) return daily;
  if (buckets.reduce((sum, bucket) => sum + bucket.requests, 0) <= 0) return daily;
  return bucketsToDailyPoints(buckets);
}

export interface BucketSeriesState {
  key: string;
  points: UsageBucket[];
  complete: boolean;
}

export function bucketQueryKey(input: BucketSpec & { model?: string }): string {
  return [input.start, input.end, input.bucketMinutes, input.model ?? ""].join("|");
}

export function bucketStateFromResponse(key: string, response: UsageBucketsResponse): BucketSeriesState {
  return {
    key,
    points: response.buckets,
    complete: response.complete && !response.truncated,
  };
}

export function selectBucketState(
  state: BucketSeriesState | null,
  queryKey: string,
): { points: UsageBucket[]; complete: boolean } {
  if (!state || state.key !== queryKey) return { points: [], complete: true };
  return { points: state.points, complete: state.complete };
}

export type ChartDateKind = "daily" | "hourly" | "multi-day";

export function chartDateKind(dates: readonly string[]): ChartDateKind {
  if (dates.length === 0 || dates.every((date) => date.length <= 10)) return "daily";
  const firstDay = dates[0].slice(0, 10);
  return dates.every((date) => date.slice(0, 10) === firstDay) ? "hourly" : "multi-day";
}

export function chartTickIndexes(count: number, maxTicks = 5): number[] {
  if (count <= 1) return [0];
  if (maxTicks >= 4 && count >= 16) {
    return [...new Set([
      0,
      Math.round((count - 1) / 4),
      Math.round((count - 1) / 2),
      Math.round((3 * (count - 1)) / 4),
      count - 1,
    ])];
  }
  if (count >= 3) return [...new Set([0, Math.round((count - 1) / 2), count - 1])];
  return [0, count - 1];
}

export interface TopModelRow {
  name: string;
  requests: number;
  successful: number;
  failed: number;
  share: number;
  isOther: boolean;
}

export function topModelsByRequests(input: {
  daily: readonly DailyAggregate[];
  model: string;
  totals: DailyTotals;
  limit?: number;
}): TopModelRow[] {
  const { daily, model, totals, limit = 6 } = input;
  if (model !== "all") {
    if (totals.requests <= 0) return [];
    return [{
      name: model,
      requests: totals.requests,
      successful: totals.successful,
      failed: totals.failed,
      share: 100,
      isOther: false,
    }];
  }
  const rows = rollupBreakdown(daily, "modelGroups")
    .filter((row) => row.metrics.requests > 0)
    .sort((a, b) => b.metrics.requests - a.metrics.requests || a.name.localeCompare(b.name));
  if (rows.length === 0) return [];
  const totalRequests = totals.requests > 0
    ? totals.requests
    : rows.reduce((sum, row) => sum + row.metrics.requests, 0);
  if (totalRequests <= 0) return [];
  const topCount = Math.max(0, limit);
  const top = rows.slice(0, topCount);
  const rest = rows.slice(topCount);
  const result: TopModelRow[] = top.map((row) => ({
    name: row.name,
    requests: row.metrics.requests,
    successful: row.metrics.successful,
    failed: row.metrics.failed,
    share: (row.metrics.requests / totalRequests) * 100,
    isOther: false,
  }));
  if (rest.length > 0) {
    const requests = rest.reduce((sum, row) => sum + row.metrics.requests, 0);
    const successful = rest.reduce((sum, row) => sum + row.metrics.successful, 0);
    const failed = rest.reduce((sum, row) => sum + row.metrics.failed, 0);
    result.push({
      name: "Other",
      requests,
      successful,
      failed,
      share: (requests / totalRequests) * 100,
      isOther: true,
    });
  }
  return result;
}

export function sortTopModelRows(rows: readonly TopModelRow[]): TopModelRow[] {
  return [...rows].sort((a, b) =>
    Number(a.isOther) - Number(b.isOther)
    || b.requests - a.requests
    || a.name.localeCompare(b.name));
}

export type UsageViewState = "loading" | "error" | "empty" | "ready";

export function overviewUsageState(input: {
  loading: boolean;
  dailyFailed: boolean;
  dayCount: number;
}): UsageViewState {
  if (input.loading && input.dayCount === 0 && !input.dailyFailed) return "loading";
  if (input.dailyFailed && input.dayCount === 0) return "error";
  if (input.dayCount === 0) return "empty";
  return "ready";
}

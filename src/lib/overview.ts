import type { DailyPoint, DailySeriesPoint } from "../types";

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

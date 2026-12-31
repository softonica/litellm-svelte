export function maskKeyId(id: string): string {
  return id.length <= 12 ? id : `${id.slice(0, 8)}…`;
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

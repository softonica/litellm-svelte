export function maskKeyId(id: string): string {
  return id.length <= 12 ? id : `${id.slice(0, 8)}…`;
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

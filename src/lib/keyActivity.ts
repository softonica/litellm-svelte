import type { RangeKey } from '../types';
import { isoDate } from './format';

/** Inclusive UTC date window for `/user/daily/activity/aggregated`. */
export interface ActivityWindow {
  startDate: string;
  endDate: string;
}

export type ActivityErrorKind = 'forbidden' | 'not-found' | 'other';

/** Whole days a range covers minus its inclusive today, so `7d` spans six days back. */
function daysBack(range: RangeKey): number {
  if (range === '7d') return 6;
  if (range === '30d') return 29;
  // The aggregate endpoint only accepts dates, so 12h and 24h both mean today.
  return 0;
}

/**
 * Inclusive date window ending today (UTC) for a range. Subtract whole UTC days
 * so month and year boundaries land on the expected calendar date.
 */
export function activityWindow(range: RangeKey, now: number = Date.now()): ActivityWindow {
  return {
    startDate: isoDate(new Date(now - daysBack(range) * 86400000)),
    endDate: isoDate(new Date(now)),
  };
}

/** An aggregation endpoint that refuses the key (403) or lacks it (404) is informational, not a toast. */
export function activityErrorKind(status?: number): ActivityErrorKind {
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not-found';
  return 'other';
}

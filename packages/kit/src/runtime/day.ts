import type { Period } from '../api';

// Asia/Tokyo has kept a fixed UTC+9 offset since 1951, so no time zone data is needed.
const OFFSET = 9 * 3600_000;
const DAY = 86400_000;

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The platform day at `now`, as `YYYY-MM-DD`. */
export function platformDay(now: number = Date.now()): string {
  return iso(now + OFFSET);
}

export { isDay } from './check';

/** Milliseconds until the next platform day. */
export function msLeftInDay(now: number = Date.now()): number {
  return DAY - ((now + OFFSET) % DAY);
}

/**
 * The key of the period `day` falls in, or null outside a fixed season.
 * Weeks start on Monday and are keyed by that Monday.
 */
export function periodKey(period: Period, day: string): string | null {
  if (typeof period === 'object') {
    return day >= period.from && day <= period.to ? `${period.from}/${period.to}` : null;
  }
  switch (period) {
    case 'all':
      return 'all';
    case 'day':
      return day;
    case 'month':
      return day.slice(0, 7);
    case 'week': {
      const ms = Date.parse(`${day}T00:00:00Z`);
      return `w${iso(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY)}`;
    }
  }
}

/** When the period containing `now` ends, in epoch milliseconds, or null if it never does. */
export function periodEnd(period: Period, now: number = Date.now()): number | null {
  if (period === 'all') return null;
  const start = (day: string) => Date.parse(`${day}T00:00:00Z`) - OFFSET;
  const day = platformDay(now);
  if (typeof period === 'object') return start(period.to) + DAY;
  if (period === 'day') return start(day) + DAY;
  if (period === 'week') return start(periodKey('week', day)!.slice(1)) + 7 * DAY;
  const [y, m] = day.split('-').map(Number);
  return Date.UTC(y, m, 1) - OFFSET;
}

/** The day `by` days after `day`, or before it when negative. */
export const addDays = (day: string, by: number): string =>
  iso(Date.parse(`${day}T00:00:00Z`) + by * DAY);

/** Whole days from `from` to `to`. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

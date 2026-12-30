// Words and addresses for past daily games.
import type { ArchivedDay } from 'zolvery/platform';
import { daysBetween, type Manifest } from 'zolvery/runtime';
import { dailyOutcome, shortDay } from '../boards/format';
import { playPath } from '../play/model';

export const ARCHIVE = 'archive';
export const archiveApi = (slug: string) => `/games/${encodeURIComponent(slug)}/archive`;
export const archivePage = (slug: string) => `/archive/${encodeURIComponent(slug)}`;
export const replayPath = (slug: string, day: string) => playPath(slug, ARCHIVE, { day });

const format = (day: string, o: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { ...o, timeZone: 'UTC' });

/** "Yesterday", or "Monday, Dec 28". */
export const dayName = (day: string, today: string) =>
  daysBetween(day, today) === 1
    ? 'Yesterday'
    : format(day, { weekday: 'long', month: 'short', day: 'numeric' });

export const weekday = (day: string) => format(day, { weekday: 'long' });
export const monthName = (day: string) => format(day, { month: 'long', year: 'numeric' });
export const monthShort = (day: string) => format(day, { month: 'short' });
export const dateOf = (day: string) => Number(day.slice(8));
export { shortDay };

/** What the player did on that day, if anything. */
export function dayStatus({ locked, played, replay }: ArchivedDay, m: Manifest) {
  if (locked) return { detail: undefined, status: 'Locked', strong: false };
  if (replay?.status === 'open') return { detail: undefined, status: 'In progress', strong: true };
  if (played) return { detail: dailyOutcome(played.result, m), status: 'Played', strong: false };
  if (replay?.status === 'finished')
    return { detail: dailyOutcome(replay.result, m), status: 'Replayed', strong: false };
  return { detail: undefined, status: undefined, strong: false };
}

/** Days grouped by month, keeping their order. */
export function byMonth(days: ArchivedDay[]): { month: string; days: ArchivedDay[] }[] {
  const out: { month: string; days: ArchivedDay[] }[] = [];
  for (const d of days) {
    const last = out[out.length - 1];
    if (last && last.days[0].day.slice(0, 7) === d.day.slice(0, 7)) last.days.push(d);
    else out.push({ month: monthName(d.day), days: [d] });
  }
  return out;
}

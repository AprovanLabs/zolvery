// Words and addresses for past daily games, the calendar series.
import type { Archive, SeriesPage } from 'zolvery/platform';
import { daysBetween } from 'zolvery/runtime';
import { shortDay } from '../boards/format';
import { playPath } from '../play/model';

export const ARCHIVE = 'archive';
export const archiveApi = (slug: string) => `/games/${encodeURIComponent(slug)}/archive`;
export const archivePage = (slug: string) => `/archive/${encodeURIComponent(slug)}`;
export const replayPath = (slug: string, day: string) => playPath(slug, ARCHIVE, { day });

/** The address of one page of past days. */
export const pageApi = (slug: string, limit: number, before?: string) =>
  `${archiveApi(slug)}?limit=${limit}${before ? `&before=${before}` : ''}`;

/** Reads the calendar's answer as a page of any series. */
export const toPage = ({ days, before, ...rest }: Archive): SeriesPage => ({
  entries: days.map(({ day, ...d }) => ({ key: day, ...d })),
  next: before,
  ...rest,
});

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

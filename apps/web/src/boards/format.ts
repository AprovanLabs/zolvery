import type { Json, ManifestBoard, Period } from 'zolvery/runtime';

const DAY = 86400_000;
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

/** Durations are milliseconds. */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (ms < 10_000) return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

export const plural = (n: number, word: string) =>
  `${number.format(n)} ${word}${n === 1 ? '' : 's'}`;

export function formatValue(b: ManifestBoard, value: number): string {
  if (b.kind === 'score' && b.format === 'duration') return duration(value);
  return number.format(value);
}

export function describe(b: ManifestBoard): string {
  if (b.kind === 'votes') return b.votes.tally === 'average' ? 'Average rating' : 'Most votes';
  if (b.source === 'time') return b.order === 'asc' ? 'Fastest time' : 'Longest time';
  if (b.keep === 'sum') return 'Running total';
  if (b.keep === 'latest') return 'Latest score';
  if (b.keep === 'first') return 'First score';
  return b.order === 'asc' ? 'Lowest score' : 'Highest score';
}

export function timeLeft(endsAt: number | null, now = Date.now()): string | undefined {
  if (endsAt === null) return undefined;
  const min = Math.ceil((endsAt - now) / 60_000);
  if (min <= 0) return 'Ended';
  if (min < 60) return `${min}m left`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h}h ${min % 60}m left`;
  return `${Math.floor(h / 24)} days left`;
}

const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** A day in the period before or after the one holding `day`. */
export function shift(period: Period, day: string, by: 1 | -1): string {
  if (period === 'month') {
    const [y, m] = day.split('-').map(Number);
    return iso(Date.UTC(y, m - 1 + by, 1));
  }
  return iso(ms(day) + by * (period === 'week' ? 7 : 1) * DAY);
}

export const shortDay = (day: string) =>
  new Date(ms(day)).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

export function periodName(period: Period, day: string, current: boolean): string {
  if (typeof period === 'object') return `${shortDay(period.from)} – ${shortDay(period.to)}`;
  if (period === 'all') return 'All time';
  if (period === 'day') return current ? 'Today' : shortDay(day);
  if (period === 'week') {
    const monday = iso(ms(day) - ((new Date(ms(day)).getUTCDay() + 6) % 7) * DAY);
    return current ? 'This week' : `Week of ${shortDay(monday)}`;
  }
  return current
    ? 'This month'
    : new Date(ms(day)).toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
}

/** The day to show for a board: a finished season shows its final standings. */
export const shownDay = (period: Period, today: string): string | undefined =>
  typeof period === 'object' && period.to < today ? period.to : undefined;

/** Text for a voted entry of any shape. */
export function entryText(v: Json): string {
  if (v === null) return '';
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return v.map(entryText).join('\n');
  return Object.entries(v)
    .map(([k, x]) => `${k}: ${entryText(x)}`)
    .join('\n');
}

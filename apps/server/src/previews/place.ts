// The one account of a place near the top of a leaderboard that its preview's words and picture come from.
import { boardTime, isJudged, ordinal, type Standing, verdict } from 'zolvery/platform';
import { type ManifestBoard, type Period, periodKey } from 'zolvery/runtime';
import { clip } from '../tables/words';
import { score } from './summary';

export interface PlaceSummary {
  game: string;
  player: string;
  rank: number;
  total: number;
  /** The leaderboard's title. */
  board: string;
  /** The result as written, such as "312" or "4:12". */
  value: string;
  /** The time that broke ties, when there is one. */
  time?: string;
  /** Which days it covers, such as "Dec 31, 2026" or "All time". */
  when: string;
}

const date = (day: string, o: Intl.DateTimeFormatOptions = { day: 'numeric' }) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
    ...o,
  });

/** Previews outlive the day they were made, so they name the date. */
export function span(period: Period, day: string): string {
  if (typeof period === 'object') return `${date(period.from)} – ${date(period.to)}`;
  if (period === 'all') return 'All time';
  if (period === 'day') return date(day);
  if (period === 'week') return `Week of ${date(periodKey(period, day)!.slice(1))}`;
  return date(day, { month: 'long' });
}

export function summarizePlace(
  game: string,
  board: ManifestBoard,
  s: Standing,
  total: number,
  day: string,
): PlaceSummary {
  const timed = board.kind === 'score' && board.format === 'duration';
  return {
    game,
    player: s.name,
    rank: s.rank,
    total: Math.max(total, s.rank),
    board: board.title,
    value: isJudged(board)
      ? verdict(board, s.sum ?? 0, s.votes ?? 0)
      : timed
        ? boardTime(s.value)
        : score(s.value),
    ...(s.time !== undefined && !timed ? { time: boardTime(s.time) } : {}),
    when: span(board.period, day),
  };
}

/** "of 40 players", or nothing for someone alone on the board. */
export const field = (p: PlaceSummary) => (p.total > 1 ? `of ${score(p.total)} players` : '');

export const result = (p: PlaceSummary) => (p.time ? `${p.value} in ${p.time}` : p.value);

export function placeWording(p: PlaceSummary) {
  return {
    title: clip(`${p.player} is ${ordinal(p.rank)} in ${p.game}`, 60),
    description: clip(
      [p.total > 1 ? `#${p.rank} ${field(p)}` : '', `${p.board}: ${result(p)}`, p.when]
        .filter(Boolean)
        .join(' · '),
      100,
    ),
  };
}

// Shared pieces of daily puzzles.
import type { Result, ScoreBoard } from '../api';

/**
 * Ranks today's solves by time. A solve that used any `hints` doesn't count,
 * which is what `HintButton` warns players about. Keep `hints: number` in state.
 */
// Typed loosely so that it doesn't narrow the state `defineGame` infers.
export const FASTEST_SOLVE: ScoreBoard<any> = {
  title: 'Fastest solve',
  period: 'day',
  keep: 'first',
  when: (s, f) => f.daily && f.won && s.hints === 0,
  score: 'time',
};

/** A win for the only seat, such as "Solved with 2 hints". */
export function solved(hints = 0, what = 'Solved'): Result {
  const help = hints ? ` with ${hints} ${hints === 1 ? 'hint' : 'hints'}` : '';
  return { winners: [0], label: what + help };
}

/** Days since 1970-01-01 for a `YYYY-MM-DD` day, to rotate through puzzles without repeats. */
export function dayNumber(day: string): number {
  const [y0, m, d] = day.split('-').map(Number);
  // Counts from March so leap days fall at the end of a year.
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * ((m + 9) % 12) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

import {
  type BoardOverview,
  boardTime,
  isJudged,
  isTopPlace,
  ordinal,
  placesShown,
  type Standing,
  TOP_PLACES,
  type VoteSheet,
  verdict,
} from 'zolvery/platform';
import {
  counts,
  type Manifest,
  type ManifestBoard,
  type MatchKind,
  type Observation,
  type Period,
  periodKey,
  platformDay,
  type Result,
  teamOf,
  type VoteManifest,
  type VoteStyle,
} from 'zolvery/runtime';
import { number, plural, timeLeft } from '../app/format';

const DAY = 86400_000;

/** Durations are milliseconds. */
export const duration = boardTime;

export function formatValue(b: ManifestBoard, value: number): string {
  if (b.kind === 'score' && b.format === 'duration') return duration(value);
  return number.format(value);
}

/** How a board ranks, in a sentence. Empty when the highest score simply wins. */
export function describe(b: ManifestBoard): string {
  const what = measure(b);
  if (b.kind !== 'score' || b.tiebreak !== 'time') return what;
  return what ? `${what} Ties go to the faster player.` : 'Ties go to the faster player.';
}

function measure(b: ManifestBoard): string {
  if (b.kind === 'votes' && b.votes.style) {
    if (b.votes.style === 'split') return 'The most even split wins.';
    if (b.votes.style === 'pick') return 'Ranked by how often players picked each entry.';
    return '';
  }
  if (b.kind === 'votes') return b.votes.tally === 'average' ? 'Ranked by average rating.' : '';
  if (b.source === 'time') return b.order === 'asc' ? 'Fastest time wins.' : 'Longest time wins.';
  const low = b.order === 'asc' ? ' Lowest wins.' : '';
  if (b.keep === 'sum') return `Adds up every game.${low}`;
  if (b.keep === 'latest') return `Your latest game counts.${low}`;
  if (b.keep === 'first') return `Your first game counts.${low}`;
  return low.trim();
}

/** A few words on how a match ended for one player. */
export function outcome(
  result: Result | null,
  { won, forfeited }: { won: boolean; forfeited?: boolean },
  m?: Pick<Manifest, 'seats' | 'teams'>,
) {
  if (result?.label) return result.label;
  if (forfeited) return 'Forfeited';
  if (result?.coop) {
    if (result.forfeit !== undefined) return 'Ended early';
    return result.coop === 'won' ? 'Won' : result.coop === 'lost' ? 'Lost' : 'Finished';
  }
  if (won) return result?.forfeit === undefined ? 'Won' : 'Won by forfeit';
  if (!result) return 'Finished';
  if (result.winners.length === 1) return 'Lost';
  const n = m?.teams?.length;
  if (
    n &&
    result.winners.length &&
    result.winners.every((s) => teamOf(s, n) === teamOf(result.winners[0], n))
  )
    return 'Lost';
  // Without a winner, only a game that always seats rivals is surely a draw.
  return (m?.seats.min ?? 0) > 1 ? 'Draw' : 'Finished';
}

/** How a daily match ended for the player, who always sits first. */
export const dailyOutcome = (result: Result | null, m: Pick<Manifest, 'seats'>) =>
  outcome(result, { won: !!result?.winners.includes(0) }, m);

/** Time until a period ends, such as "6h 12m left". */
export function closes(endsAt: number | null, now = Date.now()): string | undefined {
  if (endsAt === null) return undefined;
  const left = endsAt - now;
  if (left <= 0) return 'Ended';
  return left < 2 * DAY ? `${timeLeft(left)} left` : `${Math.floor(left / DAY)} days left`;
}

/** What a board without results says. `past` is true once its period is over. */
export function emptiness(
  b: ManifestBoard,
  { period, past, member }: { period: string | null; past: boolean; member: boolean },
): { title: string; text?: string } {
  if (period === null && typeof b.period === 'object')
    return { title: `Starts ${periodLabel('day', b.period.from, false)}` };
  if (past) return { title: 'No one played then' };
  const title = 'No results yet';
  if (b.kind === 'votes') {
    const need = b.votes.minimum > 1 ? `${b.votes.minimum} votes` : 'votes';
    return { title, text: `Entries appear once they have ${need}.` };
  }
  if (!member) return { title, text: 'Scores from ranked games show up here.' };
  return {
    title,
    text:
      b.only?.length === 1 && b.only[0] === 'online'
        ? 'Finish a game at a ranked table to be first.'
        : 'Finish a ranked game to be first.',
  };
}

/** A game's boards, with the ones that suit the mode first. */
export function boardsFor({ boards, daily }: Manifest, kind: MatchKind): ManifestBoard[] {
  // Boards made for daily or online play lead, then the rest that count.
  const fit = (b: ManifestBoard) => {
    if (!counts(b, kind)) return 3;
    if (kind !== 'solo' && b.only?.length === 1) return 0;
    return daily?.optional && (b.period === 'day') !== (kind === 'daily') ? 2 : 1;
  };
  return [...boards].sort((a, b) => fit(a) - fit(b));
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

/** Adds the year to a date's format when it isn't this year's. */
export const withYear = (day: string, today: string): Intl.DateTimeFormatOptions =>
  day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' };

/** "Dec 28", or "Dec 28, 2025" in another year. */
export const shortDay = (day: string, today = platformDay()) =>
  new Date(ms(day)).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...withYear(day, today),
    timeZone: 'UTC',
  });

export function periodLabel(period: Period, day: string, current: boolean): string {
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

/** The entries to offer next: unrated ones in the server's order. */
export function nextBatch(sheet: VoteSheet, size: number, skip: ReadonlySet<string> = new Set()) {
  return sheet.entries
    .filter((e) => e.mine === null && !skip.has(e.id))
    .slice(0, Math.max(0, Math.min(size, sheet.left)))
    .map((e) => e.id);
}

/** How the viewer's own entry stands. */
export function ownStatus(votes: number | undefined, minimum: number) {
  if (votes === undefined) return null;
  if (votes >= minimum) return plural(votes, 'vote');
  if (minimum === 1) return 'No votes yet';
  return `${votes} of ${minimum} votes needed to rank`;
}

/**
 * A daily result to send to friends, such as
 * "Sudoku · Dec 30\nSolved in 4:12 · #3 of 40".
 * Only a daily board's score joins it, and only when that score is this match's.
 */
export function sharedResult(
  m: Pick<Manifest, 'name' | 'seats'>,
  { day, result }: { day: string; result: Result },
  placed: BoardOverview | undefined,
  onlyAttempt: boolean,
): string {
  let said = dailyOutcome(result, m);
  const b = placed?.board;
  const me = placed?.me;
  if (placed && me && b?.kind === 'score' && b.period === 'day') {
    const value = formatValue(b, me.value);
    const timed = b.format === 'duration';
    const numbers = said.match(/\d[\d,.]*\d|\d/g) ?? [];
    const told = !timed && numbers.some((n) => n === value || n === String(me.value));
    const own = b.keep !== 'sum' && (told || onlyAttempt || b.keep === 'latest');
    const time = timed ? value : me.time !== undefined ? duration(me.time) : null;
    const parts: string[] = [];
    if (own) {
      if (!told && !timed) parts.push(`${b.title}: ${value}`);
      if (time) {
        if (!parts.length && !/\bin\b/.test(said)) said = `${said} in ${time}`;
        else parts.push(time);
      }
    } else parts.push(`${b.title}: ${value}${!timed && time ? ` in ${time}` : ''}`);
    if (placed.total > 1) parts.push(`#${me.rank} of ${placed.total.toLocaleString()}`);
    said = [said, ...parts].join(' · ');
  }
  return `${m.name} · ${shortDay(day)}\n${said}`;
}

/** How one standing reads. */
export const resultOf = (b: ManifestBoard, s: Standing) =>
  isJudged(b) ? verdict(b, s.sum ?? 0, s.votes ?? 0) : formatValue(b, s.value);

/** "Fewest guesses · 2 in 1:05" */
export const standingLine = (b: ManifestBoard, s: Standing) =>
  `${b.title} · ${resultOf(b, s)}${s.time !== undefined ? ` in ${duration(s.time)}` : ''}`;

/** "#3 of 40" */
export const placeLine = (rank: number, total: number) => `#${rank} of ${total.toLocaleString()}`;

/** What a place near the top means to the player who holds it. */
export function cheer(rank: number, total: number, past = false) {
  const who = past ? 'You finished' : "You're";
  if (rank > 1 && total > TOP_PLACES) return `${who} in the top ${TOP_PLACES}`;
  return `${who} in ${ordinal(rank)} place`;
}

/**
 * Whether a finished match earns a celebration of the place shown under it.
 * Losing to someone else or forfeiting earns none, and neither does a match
 * from an earlier period than the one that place is in.
 */
export function earned(
  { board, me: place }: BoardOverview,
  kind: MatchKind,
  { day, result, me, seats }: Pick<Observation, 'day' | 'result' | 'me' | 'seats'>,
  today = platformDay(),
): boolean {
  if (!isTopPlace(place) || !counts(board, kind) || isJudged(board)) return false;
  if (periodKey(board.period, day) !== periodKey(board.period, today)) return false;
  if (!result || me === null || result.forfeit === me) return false;
  return seats.length < 2 || !result.winners.length || result.winners.includes(me);
}

/** A place near the top in the player's own words, to send to friends. */
export function sharedPlace(game: string, { board, total, me }: BoardOverview, day: string) {
  if (!me) return game;
  const when = board.period === 'all' ? '' : ` · ${periodLabel(board.period, day, false)}`;
  const of = total > 1 ? ` of ${total.toLocaleString()}` : '';
  const time = me.time !== undefined ? ` in ${duration(me.time)}` : '';
  if (isJudged(board))
    return `I'm #${me.rank}${of} in ${game}${when}\n${board.title}: ${resultOf(board, me)}`;
  return `I'm #${me.rank}${of} in ${game}${when}\n${board.title}: ${formatValue(board, me.value)}${time}`;
}

/** Words for each way of judging. */
export const JUDGING: Record<VoteStyle, { ask: string; tab: string; more: string; unit: string }> =
  {
    pick: { ask: 'Which do you like best?', tab: 'Vote', more: 'Keep picking', unit: 'pick' },
    rate: { ask: 'How was this one?', tab: 'Vote', more: 'Rate more', unit: 'rating' },
    split: { ask: 'Which would you choose?', tab: 'Answer', more: 'Answer more', unit: 'answer' },
    play: { ask: 'What you played', tab: 'This round', more: '', unit: 'play' },
  };

/** "in 6h 12m" or "in 3 days". */
export function until(at: number, now = Date.now()): string {
  const left = Math.max(0, at - now);
  return `in ${left < 2 * DAY ? timeLeft(left) : `${Math.floor(left / DAY)} days`}`;
}

/** "Today", "Yesterday", or the date of a round. */
export function roundLabel(b: VoteManifest, day: string, today = platformDay()): string {
  if (periodKey(b.period, day) === periodKey(b.period, today))
    return periodLabel(b.period, day, true);
  if (b.period === 'day' && day === shift('day', today, -1)) return 'Yesterday';
  if (b.period === 'week' && periodKey('week', day) === periodKey('week', shift('week', today, -1)))
    return 'Last week';
  return periodLabel(b.period, day, false);
}

/** How the viewer's entry stands while results are sealed. */
export function waitingLine(b: VoteManifest, votes: number, r: { opens: number; closes: number }) {
  const now = Date.now();
  const when =
    r.opens > now ? `Judging starts ${until(r.opens, now)}` : `Results ${until(r.closes, now)}`;
  const { style } = b.votes;
  const seen =
    style === 'play'
      ? `Played ${votes === 1 ? 'once' : `${number.format(votes)} times`}`
      : style === 'pick'
        ? `Shown ${votes === 1 ? 'once' : `${number.format(votes)} times`}`
        : plural(votes, JUDGING[style ?? 'rate'].unit);
  return votes ? `${seen} · ${when}` : when;
}

/** What one player made of an entry they played. */
export function playedLine(b: VoteManifest, mine: number): string {
  const { range, unit } = b.votes;
  if (range[0] === 0 && range[1] === 1) {
    if (!mine) return '';
    return unit ? `${unit[0].toUpperCase()}${unit.slice(1)} you` : 'Scored';
  }
  return `You gave it ${mine} of ${range[1]}`;
}

/** How the viewer's entry did, told kindly to them alone. */
export function kindNote(b: VoteManifest, me: Standing, total: number): string {
  const votes = me.votes ?? 0;
  const sum = me.sum ?? 0;
  if (!votes) return 'Your entry is in the gallery.';
  if (me.rank > 0 && placesShown(total)) {
    if (me.rank <= placesShown(total))
      return `You finished ${ordinal(me.rank)} of ${number.format(total)}`;
    const share = (me.rank / total) * 100;
    const band = [10, 25, 50].find((x) => share <= x);
    if (band) return `Top ${band}% of ${number.format(total)}`;
  }
  const { style, range, unit } = b.votes;
  const people = plural(votes, 'person', 'people');
  if (style === 'pick')
    return sum ? `${plural(sum, 'person', 'people')} picked yours` : `${people} saw yours`;
  if (style === 'split') return `${people} answered yours`;
  if (style === 'play')
    return unit && range[0] === 0 && range[1] === 1 && sum
      ? `Yours ${unit} ${sum} of ${votes}`
      : `${people} played yours`;
  return `${people} rated yours`;
}

// Totals of how matches went. Nothing returned names a player or a match.
import { CHALLENGES, endingOf, lineupOf, opponentsOf, type Traits } from 'zolvery/platform';
import type { MatchOutline, MoveTimes } from '../matches/service';
import { kindOf } from '../telemetry';
import type { Minimum } from './minimum';

export const rate = (n: number, of: number) => (of ? Math.round((n / of) * 1000) / 1000 : 0);
export const mean = (n: number, of: number) => (of ? Math.round((n / of) * 100) / 100 : 0);
/** Whole seconds, for matches that may run for days. */
export const span = (ms: number) => Math.round(Math.max(ms, 0) / 1000);

/** The kind of a match, telling challenges of shared entries apart from other replays. */
export const kind = (m: MatchOutline) =>
  m.archived && m.series === CHALLENGES ? 'challenge' : kindOf(m);

const median = (list: number[]) => {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};

const LENGTHS: [string, number][] = [
  ['under_1m', 60],
  ['under_5m', 300],
  ['under_15m', 900],
  ['under_1h', 3600],
  ['under_1d', 86_400],
  ['over_1d', Number.POSITIVE_INFINITY],
];

/** Everyone who sat in these matches. */
export function sitters(list: readonly MatchOutline[]) {
  const all = new Set<string>();
  for (const m of list) for (const p of m.players) all.add(p);
  return all;
}

/** What a match's figures may draw on besides the match. */
export interface Around {
  teams?: (game: string) => number | undefined;
  times?: ReadonlyMap<string, MoveTimes>;
  /** Whether an id belongs to an account. */
  account?: (id: string) => boolean;
  /** Leaves out move times sampled from too few players. */
  min?: Minimum;
}

/** Counts matches that went the same way. Sums and counts only, so groups can be added up. */
export function tally(list: readonly MatchOutline[], o: Around = {}): Record<string, number> {
  const out: Record<string, number> = {
    started: list.length,
    finished: 0,
    closed: 0,
    open: 0,
    untouched: 0,
    forfeits: 0,
    moves: 0,
    seconds: 0,
    unfinished_moves: 0,
    unfinished_seconds: 0,
  };
  const add = (k: string, n = 1) => {
    out[k] = (out[k] ?? 0) + n;
  };
  const lengths: number[] = [];
  const again = new Set<string>();
  let times = o.times;
  if (times && o.min && !o.min.enough(sitters(list.filter((m) => o.times!.has(m.id))).size))
    times = undefined;
  for (const m of list) {
    out.moves += m.moves;
    if (!m.moves && m.status !== 'finished') out.untouched++;
    if (m.vacant) add('unfilled');
    for (const p of m.players) {
      const k = `${p} ${m.game}`;
      if (again.has(k)) add('replays');
      else again.add(k);
    }
    const t = times?.get(m.id);
    if (t) {
      add('timed');
      add('first_move_seconds', span(t.first));
      add('move_gaps', t.gaps);
      add('gap_seconds', span(t.waited));
      if (m.seats - m.bots > 1 && t.movers < 2) add('one_sided');
    }
    if (m.status !== 'finished' || !m.result) {
      if (m.status === 'open') out.open++;
      else out.closed++;
      out.unfinished_moves += m.moves;
      out.unfinished_seconds += span(m.touchedAt - m.startedAt);
      continue;
    }
    out.finished++;
    if (m.result.forfeit !== undefined) out.forfeits++;
    const s = span((m.endedAt ?? m.startedAt) - m.startedAt);
    out.seconds += s;
    lengths.push(s);
    add(`took_${LENGTHS.find(([, most]) => s < most)![0]}`);
    const teams = o.teams?.(m.game);
    const end = endingOf(m.result, m.person, m.seats, teams);
    // Whether the one person in a match won.
    if (m.seats - m.bots === 1 || m.result.coop) {
      add('decided');
      add('won', end === 'won' ? 1 : 0);
      add('lost', end === 'lost' ? 1 : 0);
      add('drawn', end === 'draw' ? 1 : 0);
    } else if (end === 'draw') add('drawn');
  }
  if (lengths.length) out.median_seconds = median(lengths);
  const who = sitters(list);
  out.match_players = who.size;
  if (o.account) out.match_guests = [...who].filter((p) => !o.account!(p)).length;
  return out;
}

/** The way a match was played, in the words groups of matches are told apart by. */
export function wayOf(m: MatchOutline): Traits {
  const { seats: _, bots: __, ...lineup } = lineupOf(m);
  return { kind: kind(m), ...lineup, matched: m.matched, online: !m.solo };
}

/** Broader labels for groups of matches too small to show alone. */
export const BROADER: ((m: MatchOutline) => Traits)[] = [
  (m) => ({ kind: kind(m), opponents: opponentsOf(m) }),
  () => ({ kind: 'other', opponents: 'other' }),
];

/** Pairs of people who played together, and how many of them played more than once. */
export function pairs(list: readonly MatchOutline[]) {
  const met = new Map<string, number>();
  for (const m of list) {
    const p = m.players.slice(0, 8).sort();
    for (let i = 0; i < p.length; i++)
      for (let j = i + 1; j < p.length; j++) {
        const k = `${p[i]} ${p[j]}`;
        met.set(k, (met.get(k) ?? 0) + 1);
      }
  }
  return { pairs: met.size, repeat_pairs: [...met.values()].filter((n) => n > 1).length };
}

/** How each person mostly played in these matches. */
export function habits(list: readonly MatchOutline[]) {
  const seen = new Map<string, Set<string>>();
  for (const m of list) {
    const who = opponentsOf(m);
    for (const p of m.players) {
      let s = seen.get(p);
      if (!s) {
        s = new Set();
        seen.set(p, s);
      }
      s.add(who === 'mixed' ? 'people' : who);
      if (m.daily && !m.archived) s.add('daily');
      if (m.ranked && !m.daily) s.add('ranked');
    }
  }
  return seen;
}

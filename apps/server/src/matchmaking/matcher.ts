// Decides who plays what with whom. Pure, so it can be tried without a server.
import {
  MATCHMAKING_LIMITS as L,
  MATCH_SKILL_IDS,
  type MatchGame,
  type MatchWishes,
  matchSeats,
  pacesOf,
  type TablePace,
} from 'zolvery/platform';

export interface Seeker {
  id: string;
  wishes: MatchWishes;
  /** When the search began. */
  since: number;
  /** Players this one must not be seated with. */
  apart: ReadonlySet<string>;
  /** Bit `n` is set when `n` people may play the game. */
  seats: Record<TablePace, Map<string, number>>;
}

export interface Group {
  game: string;
  pace: TablePace;
  ranked: boolean;
  players: string[];
}

export const maskOf = (sizes: readonly number[]) => sizes.reduce((m, n) => m | (1 << n), 0);
const largest = (mask: number, most: number) => {
  for (let n = Math.min(most, L.seats); n >= 2; n--) if (mask & (1 << n)) return n;
  return 0;
};

export function seatsFor(w: MatchWishes, games: ReadonlyMap<string, MatchGame>): Seeker['seats'] {
  const seats: Seeker['seats'] = { live: new Map(), unhurried: new Map() };
  for (const pace of pacesOf(w.pace))
    for (const slug of w.games.length ? w.games : games.keys()) {
      const g = games.get(slug);
      const mask = g ? maskOf(matchSeats(slug, g, w, pace)) : 0;
      if (mask) seats[pace].set(slug, mask);
    }
  return seats;
}

/** How far apart two players' own ratings may be after waiting this long. */
export function reach(waited: number, pace: TablePace) {
  const step = L.gatherMs[pace];
  return waited >= 3 * step ? 2 : waited >= step ? 1 : 0;
}

function fit(a: Seeker, b: Seeker, pace: TablePace, now: number) {
  if (a.wishes.ranked !== b.wishes.ranked) return false;
  if (a.apart.has(b.id) || b.apart.has(a.id)) return false;
  const [x, y] = [a.wishes.skill, b.wishes.skill];
  if (!x || !y || x === y) return true;
  const gap = Math.abs(MATCH_SKILL_IDS.indexOf(x) - MATCH_SKILL_IDS.indexOf(y));
  // The more patient of the two decides, so a newcomer isn't what holds up someone waiting long.
  return gap <= reach(now - Math.min(a.since, b.since), pace);
}

/** Whether a seeker is ready for this pace. One open to either holds out for live play first. */
const readyFor = (s: Seeker, pace: TablePace, now: number) =>
  s.seats[pace].size > 0 &&
  (pace === 'live' ||
    s.wishes.pace !== 'either' ||
    !s.seats.live.size ||
    now - s.since >= L.gatherMs.live);

/** Most other seekers weighed for one anchor. */
const WEIGHED = 40;

function best(
  anchor: Seeker,
  others: readonly Seeker[],
  pace: TablePace,
  games: ReadonlyMap<string, MatchGame>,
  now: number,
  random: () => number,
): Group | null {
  const patient = now - anchor.since >= L.gatherMs[pace];
  let top: Group | null = null;
  let high = -Infinity;
  for (const [slug, own] of anchor.seats[pace]) {
    const g = games.get(slug);
    const setup = g?.[pace];
    if (!g || !setup) continue;
    const group = [anchor];
    let mask = own;
    for (const o of others) {
      if (group.length >= L.seats) break;
      const both = mask & (o.seats[pace].get(slug) ?? 0);
      if (!both || !largest(both, L.seats)) continue;
      if (group.some((p) => !fit(p, o, pace, now))) continue;
      group.push(o);
      mask = both;
      if (largest(mask, L.seats) <= group.length) break;
    }
    const n = largest(mask, group.length);
    if (!n) continue;
    // Hold out briefly for the number the game suits best.
    const usual = mask & (1 << setup.players) ? setup.players : n;
    if (n < usual && !patient) continue;
    const seated = group.slice(0, n);
    const asked = seated.filter((s) => s.wishes.games.length).length / n;
    const score =
      asked * 100 +
      // A bigger table serves more waiting players, with less gain past the usual size.
      Math.min(n, usual) * 6 +
      Math.max(0, n - usual) * 2 +
      (g.length === 'long' ? -6 : g.length === 'quick' ? 4 : 0) -
      Math.min(g.order, 200) / 10 +
      random() * 5;
    if (score > high) {
      high = score;
      top = { game: slug, pace, ranked: anchor.wishes.ranked, players: seated.map((s) => s.id) };
    }
  }
  return top;
}

/** Groups to seat now, serving whoever waited longest first.
 * Weighs up to `anchors` seekers for each pace, beginning at `from` when there are more.
 */
export function findGroups(
  seekers: readonly Seeker[],
  games: ReadonlyMap<string, MatchGame>,
  now: number,
  {
    anchors = 100,
    most = Infinity,
    from = 0,
    random = Math.random,
  }: { anchors?: number; most?: number; from?: number; random?: () => number } = {},
): Group[] {
  const line = [...seekers].sort((a, b) => a.since - b.since);
  const taken = new Set<string>();
  const out: Group[] = [];
  for (const pace of ['live', 'unhurried'] as const) {
    const ready = line.filter((s) => readyFor(s, pace, now));
    if (ready.length < 2) continue;
    const start = ready.length > anchors ? from % ready.length : 0;
    let tried = 0;
    for (let i = 0; i < ready.length && tried < anchors; i++) {
      if (out.length >= most) return out;
      const anchor = ready[(start + i) % ready.length];
      if (taken.has(anchor.id)) continue;
      tried++;
      const others: Seeker[] = [];
      for (const o of ready) {
        if (o !== anchor && !taken.has(o.id) && fit(anchor, o, pace, now)) others.push(o);
        if (others.length >= WEIGHED) break;
      }
      if (!others.length) continue;
      const g = best(anchor, others, pace, games, now, random);
      if (!g) continue;
      for (const p of g.players) taken.add(p);
      out.push(g);
    }
  }
  return out;
}

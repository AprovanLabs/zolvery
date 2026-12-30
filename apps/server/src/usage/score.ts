// Pure arithmetic behind the order of the catalog. See docs/decisions.
import { daysBetween } from 'zolvery/runtime';

const DAY = 86_400_000;

export const SCORE = {
  /** Days of play that count. */
  window: 28,
  /** Days after which a day of play counts half. */
  halfLife: 10,
  /** Most one player adds to one game. */
  perPlayer: 3,
  /** Weight of a day played only on the player's device. */
  local: 0.7,
  /** Play on devices counts in full up to this, or up to the play the server saw. */
  localFloor: 20,
  /** Days until a new account counts in full, and what it counts for at first. */
  trustDays: 7,
  newcomer: 0.25,
  /** Weight of an account that plays only one maker's games. */
  narrow: 0.3,
  /** One day adds at most this, or `surge` times a usual day. */
  dayFloor: 10,
  surge: 3,
  /** A day with this many players and `spike` times the usual holds a game's place. */
  spikeFloor: 25,
  spike: 6,
  /** Weight of the hand-set order when nobody plays, and the players at which it halves. */
  prior: 2.5,
  priorFade: 150,
  /** Days a game counts as new, and the places kept for new games. */
  freshDays: 14,
  reserved: [3, 8],
  top: 10,
  perMaker: 2,
};

export interface Played {
  game: string;
  player: string;
  day: string;
  /** True when the server ran a match that day. */
  served: boolean | number;
}

export interface Candidate {
  slug: string;
  ownerId: string | null;
  /** When it joined the catalog. 0 for games there from the start. */
  since: number;
}

export interface Likes {
  up: number;
  down: number;
}

/** Lower end of a 95% Wilson interval for the share of thumbs up. */
export function lowerBound({ up, down }: Likes): number {
  const n = up + down;
  if (!n) return 0;
  const z = 1.96;
  const p = up / n;
  const mid = p + (z * z) / (2 * n);
  const spread = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return Math.max(0, (mid - spread) / (1 + (z * z) / n));
}

/** Between 0.8 and 1.2. Few ratings stay near 1. */
export function likeFactor(l: Likes | undefined): number {
  if (!l) return 1;
  const n = l.up + l.down;
  if (!n) return 1;
  const sure = n / (n + 20);
  return 1 + 0.4 * sure * (lowerBound(l) - 0.5);
}

/** Between 0.9 and 1.2, by the share of players who came back another day. */
export function returnFactor(players: number, back: number): number {
  const share = (back + 1) / (players + 5);
  return 0.9 + 0.3 * Math.min(1, share / 0.6);
}

/** How much an account's play counts, by its age. */
export function trust(joined: number, now: number): number {
  const age = Math.max(0, (now - joined) / DAY);
  return SCORE.newcomer + (1 - SCORE.newcomer) * Math.min(1, age / SCORE.trustDays);
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export interface Scored {
  score: number;
  players: number;
}

/**
 * Scores each candidate from play in the window. `joined` holds when each
 * counted account was made; accounts missing from it don't count.
 */
export function scoreGames(
  games: readonly Candidate[],
  rows: readonly Played[],
  joined: ReadonlyMap<string, number>,
  likes: ReadonlyMap<string, Likes>,
  today: string,
  now: number,
): Map<string, Scored> {
  const owner = new Map(games.map((g) => [g.slug, g.ownerId]));
  // Whose games each player plays. First-party games count as someone else's.
  const makers = new Map<string, Set<string>>();
  const byGame = new Map<string, Played[]>();
  const ages = new Map<string, number>();
  const ageOf = (day: string) => {
    let a = ages.get(day);
    if (a === undefined) {
      a = daysBetween(day, today);
      ages.set(day, a);
    }
    return a;
  };
  for (const r of rows) {
    const age = ageOf(r.day);
    if (!owner.has(r.game) || !joined.has(r.player) || age < 0 || age >= SCORE.window) continue;
    const o = owner.get(r.game)!;
    if (o === r.player) continue;
    let m = makers.get(r.player);
    if (!m) {
      m = new Set();
      makers.set(r.player, m);
    }
    m.add(o ?? '');
    let list = byGame.get(r.game);
    if (!list) {
      list = [];
      byGame.set(r.game, list);
    }
    list.push(r);
  }

  const out = new Map<string, Scored>();
  for (const g of games) {
    const list = byGame.get(g.slug) ?? [];
    const perDay = new Map<string, number>();
    for (const r of list) perDay.set(r.day, (perDay.get(r.day) ?? 0) + 1);
    // The busiest day is left out, so one surge doesn't set its own limit.
    const others = [...perDay.values()].sort((a, b) => a - b).slice(0, -1);
    const limit = Math.max(SCORE.dayFloor, SCORE.surge * median(others));

    const each = new Map<string, { served: number; local: number; n: number }>();
    for (const r of list) {
      const w = 0.5 ** (ageOf(r.day) / SCORE.halfLife) * Math.min(1, limit / perDay.get(r.day)!);
      let e = each.get(r.player);
      if (!e) {
        e = { served: 0, local: 0, n: 0 };
        each.set(r.player, e);
      }
      if (r.served) e.served += w;
      else e.local += w * SCORE.local;
      e.n++;
    }
    let served = 0;
    let local = 0;
    let back = 0;
    for (const [player, e] of each) {
      const narrow = g.ownerId !== null && makers.get(player)!.size === 1;
      const t = trust(joined.get(player)!, now) * (narrow ? SCORE.narrow : 1);
      const s = Math.min(SCORE.perPlayer, e.served);
      served += s * t;
      local += Math.min(SCORE.perPlayer - s, e.local) * t;
      if (e.n > 1) back++;
    }
    const free = Math.max(SCORE.localFloor, served);
    if (local > free) local = free + Math.sqrt((local - free) * free);
    const usage = Math.log1p(served + local);
    out.set(g.slug, {
      score: usage * returnFactor(each.size, back) * likeFactor(likes.get(g.slug)),
      players: each.size,
    });
  }
  return out;
}

/** Whether `count` players on one day is a sudden rise over the week before. */
export function isSpike(count: number, before: readonly number[]): boolean {
  const usual = before.reduce((a, b) => a + b, 0) / Math.max(1, before.length);
  return count >= SCORE.spikeFloor && count > SCORE.spike * Math.max(usual, 1);
}

/**
 * The order players see. `prior` lists first-party slugs best first; games it
 * leaves out start in the middle.
 */
export function arrange(
  games: readonly Candidate[],
  scores: ReadonlyMap<string, number>,
  prior: readonly string[],
  players: number,
  now: number,
): string[] {
  const weight = (SCORE.prior * SCORE.priorFade) / (SCORE.priorFade + players);
  const place = new Map(
    prior.map((s, i) => [s, prior.length > 1 ? 1 - i / (prior.length - 1) : 1]),
  );
  const value = (g: Candidate) =>
    (scores.get(g.slug) ?? 0) +
    weight * ((g.ownerId === null ? place.get(g.slug) : undefined) ?? 0.5);
  const sorted = games
    .map((g, i) => ({ g, i, v: value(g) }))
    .sort((a, b) => b.v - a.v || a.i - b.i)
    .map((x) => x.g);

  // New games that would sit lower take turns in the reserved places.
  const last = SCORE.reserved[SCORE.reserved.length - 1];
  const fresh = sorted
    .filter((g, i) => i > last && g.since > 0 && now - g.since < SCORE.freshDays * DAY)
    .sort((a, b) => a.slug.localeCompare(b.slug));
  const turn = Math.floor(now / DAY) * SCORE.reserved.length;
  const lifted = SCORE.reserved
    .slice(0, fresh.length)
    .map((_, i) => fresh[(turn + i) % fresh.length]);

  const rest = sorted.filter((g) => !lifted.includes(g));
  const out: Candidate[] = [];
  const held = new Map<string, number>();
  const room = (g: Candidate) =>
    out.length >= SCORE.top || !g.ownerId || (held.get(g.ownerId) ?? 0) < SCORE.perMaker;
  const put = (g: Candidate) => {
    out.push(g);
    if (g.ownerId) held.set(g.ownerId, (held.get(g.ownerId) ?? 0) + 1);
  };
  while (rest.length || lifted.length) {
    if (lifted.length && (SCORE.reserved.includes(out.length) || !rest.length)) {
      const i = lifted.findIndex(room);
      if (i >= 0) {
        put(lifted.splice(i, 1)[0]);
        continue;
      }
      if (!rest.length) {
        put(lifted.shift()!);
        continue;
      }
    }
    const i = rest.findIndex(room);
    if (i < 0 && lifted.length) put(lifted.shift()!);
    else put(rest.splice(Math.max(0, i), 1)[0]);
  }
  return out.map((g) => g.slug);
}

/**
 * Games played by the same people. `plays` holds one entry per account and
 * game. Pairs fewer than `least` accounts share are left out.
 */
export function playedTogether(
  plays: readonly { game: string; player: string }[],
  least: number,
  each: number,
  perPlayer = 20,
): Map<string, string[]> {
  const byPlayer = new Map<string, string[]>();
  const size = new Map<string, number>();
  for (const { game, player } of plays) {
    let list = byPlayer.get(player);
    if (!list) {
      list = [];
      byPlayer.set(player, list);
    }
    if (list.length >= perPlayer) continue;
    list.push(game);
    size.set(game, (size.get(game) ?? 0) + 1);
  }
  const pairs = new Map<string, Map<string, number>>();
  const add = (a: string, b: string) => {
    let m = pairs.get(a);
    if (!m) {
      m = new Map();
      pairs.set(a, m);
    }
    m.set(b, (m.get(b) ?? 0) + 1);
  };
  for (const list of byPlayer.values()) {
    const big = list.filter((g) => size.get(g)! >= least);
    for (let i = 0; i < big.length; i++)
      for (let j = i + 1; j < big.length; j++) {
        add(big[i], big[j]);
        add(big[j], big[i]);
      }
  }
  const out = new Map<string, string[]>();
  for (const [a, m] of pairs) {
    const near = [...m]
      .filter(([, n]) => n >= least)
      .map(([b, n]) => [b, n / Math.sqrt(size.get(a)! * size.get(b)!)] as const)
      .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
      .slice(0, each)
      .map(([b]) => b);
    if (near.length) out.set(a, near);
  }
  return out;
}

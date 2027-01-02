// Pure arithmetic behind the order of the catalog. See docs/decisions.
import { PUBLIC_RATINGS } from 'zolvery/platform';
import { daysBetween, platformDay } from 'zolvery/runtime';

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
  /** Share of likes assumed before many ratings exist, and how many ratings that assumption weighs. */
  usualLike: 0.7,
  likePrior: 10,
  /** The same for the share of a game's players who keep it as a favorite. */
  usualKeep: 0.1,
  keepPrior: 20,
  /** Favorites one account may keep before each counts for less. */
  keeps: 20,
  /** Ratings of one kind an account gives before mostly disliking weighs its dislikes down. */
  harsh: 8,
  /** Ratings one way for one game on one day that count in full. */
  ratingFloor: 10,
  /** Accounts that must have played before anything trends. */
  crowd: 50,
  /** Days compared with as many before. */
  trendDays: 7,
  /** Players a trending game needs lately, how far above expected, and how many games trend. */
  trendLeast: 8,
  trendRise: 0.3,
  trendMost: 12,
  /** Quality a top rated game needs. */
  topQuality: 0.75,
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

/** `part` of `whole`, drawn toward `usual` as if `weight` more had gone that way. */
export const shrunk = (part: number, whole: number, usual: number, weight: number) =>
  (part + usual * weight) / (whole + weight);

export const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** The share of likes across the catalog. */
export function usualLike(all: Iterable<Likes>): number {
  let up = 0;
  let n = 0;
  for (const l of all) {
    up += l.up;
    n += l.up + l.down;
  }
  return shrunk(up, n, SCORE.usualLike, 50);
}

/** How well liked a game is likely to be. */
export const quality = (l: Likes | undefined, usual: number = SCORE.usualLike) =>
  shrunk(l?.up ?? 0, (l?.up ?? 0) + (l?.down ?? 0), usual, SCORE.likePrior);

/** Between 0.75 and 1.25. Few or ordinary ratings stay near 1. */
export function likeFactor(l: Likes | undefined, usual: number = SCORE.usualLike): number {
  return clamp(1 + 0.8 * (quality(l, usual) - usual), 0.75, 1.25);
}

/** Between 0.9 and 1.15, by the share of players who keep the game as a favorite. */
export function keepFactor(kept: number, players: number, usual: number = SCORE.usualKeep) {
  const rate = shrunk(kept, players, usual, SCORE.keepPrior);
  return clamp(1 + (rate - usual), 0.9, 1.15);
}

export interface Rated {
  game: string;
  player: string;
  up: boolean | number;
  at: number;
}

/**
 * Ratings weighed against abuse. New accounts, accounts loyal to one maker,
 * accounts that dislike nearly everything, and bursts on one day count less.
 */
export function weighRatings(
  games: readonly Candidate[],
  rows: readonly Rated[],
  joined: ReadonlyMap<string, number>,
  makers: ReadonlyMap<string, ReadonlySet<string>>,
  now: number,
): Map<string, Likes> {
  const owner = new Map(games.map((g) => [g.slug, g.ownerId]));
  const each = new Map<string, Likes>();
  const bursts = new Map<string, { row: Rated; w: number }[]>();
  for (const r of rows) {
    const o = owner.get(r.game);
    const since = joined.get(r.player);
    if (o === undefined || o === r.player || since === undefined) continue;
    const e = each.get(r.player) ?? { up: 0, down: 0 };
    if (r.up) e.up++;
    else e.down++;
    each.set(r.player, e);
    const key = `${r.game} ${r.up ? 1 : 0} ${platformDay(r.at)}`;
    const narrow = o !== null && makers.get(r.player)?.size === 1;
    const list = bursts.get(key) ?? [];
    list.push({ row: r, w: trust(since, now) * (narrow ? SCORE.narrow : 1) });
    bursts.set(key, list);
  }
  // A usual day for each game and direction, leaving out its busiest.
  const sizes = new Map<string, number[]>();
  const side = (key: string) => key.slice(0, key.lastIndexOf(' '));
  for (const [key, list] of bursts) {
    const k = side(key);
    const got = sizes.get(k) ?? [];
    got.push(list.length);
    sizes.set(k, got);
  }
  const limits = new Map([...sizes].map(([k, n]) => [k, dayLimit(n, SCORE.ratingFloor)]));
  const out = new Map<string, Likes>();
  for (const [key, list] of bursts) {
    const cap = Math.min(1, limits.get(side(key))! / list.length);
    for (const { row, w } of list) {
      const l = out.get(row.game) ?? { up: 0, down: 0 };
      if (row.up) l.up += w * cap;
      else {
        const e = each.get(row.player)!;
        const n = e.up + e.down;
        l.down += w * cap * (n >= SCORE.harsh && e.down / n > 0.75 ? 0.5 : 1);
      }
      out.set(row.game, l);
    }
  }
  return out;
}

/** How much one day may add, given how busy each day was. The busiest doesn't set its own limit. */
function dayLimit(counts: number[], floor: number) {
  const others = [...counts].sort((a, b) => a - b).slice(0, -1);
  return Math.max(floor, SCORE.surge * median(others));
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
  playerDays: number;
  returning: number;
  /** Accounts in the last days and in as many before. */
  recent: number;
  previous: number;
  /** Days of play in those spans. */
  recentDays: number;
  previousDays: number;
  /** `recent` and `previous` weighed like play. */
  heat: number;
  was: number;
  favorited: number;
  quality: number;
}

/** Whose games each player plays. First-party games count as someone else's. */
export function makersOf(
  games: readonly Candidate[],
  rows: readonly Played[],
): Map<string, Set<string>> {
  const owner = new Map(games.map((g) => [g.slug, g.ownerId]));
  const makers = new Map<string, Set<string>>();
  for (const r of rows) {
    const o = owner.get(r.game);
    if (o === undefined || o === r.player) continue;
    let m = makers.get(r.player);
    if (!m) {
      m = new Set();
      makers.set(r.player, m);
    }
    m.add(o ?? '');
  }
  return makers;
}

/**
 * Scores each candidate from play in the window. `joined` holds when each
 * counted account was made; accounts missing from it don't count. `kept`
 * holds who keeps each game as a favorite.
 */
export function scoreGames(
  games: readonly Candidate[],
  rows: readonly Played[],
  joined: ReadonlyMap<string, number>,
  likes: ReadonlyMap<string, Likes>,
  today: string,
  now: number,
  kept: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): Map<string, Scored> {
  const owner = new Map(games.map((g) => [g.slug, g.ownerId]));
  const makers = makersOf(games, rows);
  const usual = usualLike(likes.values());
  const keeps = new Map<string, number>();
  for (const who of kept.values()) for (const p of who) keeps.set(p, (keeps.get(p) ?? 0) + 1);
  const keepWeight = (p: string) => Math.min(1, SCORE.keeps / (keeps.get(p) ?? 1));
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
    if (owner.get(r.game) === r.player) continue;
    let list = byGame.get(r.game);
    if (!list) {
      list = [];
      byGame.set(r.game, list);
    }
    list.push(r);
  }

  const pairs = new Set<string>();
  let keptPairs = 0;
  for (const [game, list] of byGame)
    for (const r of list) {
      const k = `${game} ${r.player}`;
      if (pairs.has(k)) continue;
      pairs.add(k);
      if (kept.get(game)?.has(r.player)) keptPairs += keepWeight(r.player);
    }
  const usualKeep = shrunk(keptPairs, pairs.size, SCORE.usualKeep, 100);

  const out = new Map<string, Scored>();
  for (const g of games) {
    const list = byGame.get(g.slug) ?? [];
    const perDay = new Map<string, number>();
    for (const r of list) perDay.set(r.day, (perDay.get(r.day) ?? 0) + 1);
    const limit = dayLimit([...perDay.values()], SCORE.dayFloor);

    const each = new Map<
      string,
      { served: number; local: number; n: number; heat: number; was: number }
    >();
    let recentDays = 0;
    let previousDays = 0;
    for (const r of list) {
      const age = ageOf(r.day);
      const cap = Math.min(1, limit / perDay.get(r.day)!);
      const w = 0.5 ** (age / SCORE.halfLife) * cap;
      let e = each.get(r.player);
      if (!e) {
        e = { served: 0, local: 0, n: 0, heat: 0, was: 0 };
        each.set(r.player, e);
      }
      const once = cap * (r.served ? 1 : SCORE.local);
      if (age < SCORE.trendDays) {
        recentDays++;
        e.heat = Math.max(e.heat, once);
      } else if (age < 2 * SCORE.trendDays) {
        previousDays++;
        e.was = Math.max(e.was, once);
      }
      if (r.served) e.served += w;
      else e.local += w * SCORE.local;
      e.n++;
    }
    let served = 0;
    let local = 0;
    let back = 0;
    let recent = 0;
    let previous = 0;
    let heat = 0;
    let was = 0;
    let favorited = 0;
    let loved = 0;
    const fans = kept.get(g.slug);
    for (const [player, e] of each) {
      const narrow = g.ownerId !== null && makers.get(player)!.size === 1;
      const t = trust(joined.get(player)!, now) * (narrow ? SCORE.narrow : 1);
      if (e.heat > 0) recent++;
      if (e.was > 0) previous++;
      heat += e.heat * t;
      was += e.was * t;
      if (fans?.has(player)) {
        favorited++;
        loved += keepWeight(player);
      }
      const s = Math.min(SCORE.perPlayer, e.served);
      served += s * t;
      local += Math.min(SCORE.perPlayer - s, e.local) * t;
      if (e.n > 1) back++;
    }
    const free = Math.max(SCORE.localFloor, served);
    if (local > free) local = free + Math.sqrt((local - free) * free);
    const usage = Math.log1p(served + local);
    const l = likes.get(g.slug);
    out.set(g.slug, {
      score:
        usage *
        returnFactor(each.size, back) *
        likeFactor(l, usual) *
        keepFactor(loved, each.size, usualKeep),
      players: each.size,
      playerDays: list.length,
      returning: back,
      recent,
      previous,
      recentDays,
      previousDays,
      heat,
      was,
      favorited,
      quality: quality(l, usual),
    });
  }
  return out;
}

/** How much play across the catalog grew between the two spans compared. */
export function growth(heat: number, was: number) {
  return clamp((heat + 10) / (was + 10), 0.5, 4);
}

/** The log of play lately over what the span before and `grew` predict, steadied for small numbers. */
export const rise = (heat: number, was: number, grew: number) =>
  Math.log((heat + 5) / (was * grew + 5));

/**
 * Each game's trend and the games to call trending, best first. Nothing
 * trends while few play or there is no earlier span to compare with.
 */
export function trends(
  games: readonly Candidate[],
  scored: ReadonlyMap<string, Scored>,
  held: ReadonlySet<string>,
  players: number,
  usual: number = SCORE.usualLike,
) {
  let heat = 0;
  let was = 0;
  for (const [slug, s] of scored)
    if (!held.has(slug)) {
      heat += s.heat;
      was += s.was;
    }
  const sparse = players < SCORE.crowd;
  const grew = growth(heat, was);
  const of = new Map<string, number>();
  const rising: { g: Candidate; v: number }[] = [];
  for (const g of games) {
    const s = scored.get(g.slug);
    if (!s) continue;
    const up = rise(s.heat, s.was, grew);
    const v = up * Math.log1p(s.heat) * clamp(1 + (s.quality - usual), 0.75, 1.25);
    of.set(g.slug, v);
    if (held.has(g.slug) || s.heat < SCORE.trendLeast || up < SCORE.trendRise) continue;
    if (s.quality < usual - 0.15) continue;
    rising.push({ g, v });
  }
  const top: string[] = [];
  if (!sparse && was >= SCORE.crowd / 2) {
    const byMaker = new Map<string, number>();
    for (const { g } of rising.sort((a, b) => b.v - a.v || a.g.slug.localeCompare(b.g.slug))) {
      if (top.length >= SCORE.trendMost) break;
      if (g.ownerId) {
        const n = byMaker.get(g.ownerId) ?? 0;
        if (n >= SCORE.perMaker) continue;
        byMaker.set(g.ownerId, n + 1);
      }
      top.push(g.slug);
    }
  }
  return { of, top, sparse };
}

/**
 * The best rated games, best first. `raw` must reach the public minimum and
 * `weighed` must hold up once abuse is discounted.
 */
export function topRated(
  games: readonly Candidate[],
  raw: ReadonlyMap<string, Likes>,
  weighed: ReadonlyMap<string, Likes>,
): string[] {
  const usual = usualLike(weighed.values());
  return games
    .flatMap((g) => {
      const r = raw.get(g.slug);
      const w = weighed.get(g.slug);
      if (!r || !w || r.up + r.down < PUBLIC_RATINGS) return [];
      if (w.up + w.down < PUBLIC_RATINGS / 2) return [];
      const q = quality(w, usual);
      return q >= SCORE.topQuality && lowerBound(r) >= 0.6 ? [{ slug: g.slug, q }] : [];
    })
    .sort((a, b) => b.q - a.q || a.slug.localeCompare(b.slug))
    .map((x) => x.slug);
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

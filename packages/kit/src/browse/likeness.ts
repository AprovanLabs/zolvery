// Pure decisions about finding games: facts, remix families, and likeness.
import {
  type GameMeta,
  type GameSummary,
  isBroad,
  isPublic,
  isTag,
  LENGTHS,
  playersOf,
  TAGS,
  type Tag,
} from 'zolvery/platform';
import { playsLocally } from '../runtime/host';
import type { Manifest } from '../runtime/protocol';
import { standing } from './standing';

/** Why a game can't be played on one device, or null when it can. */
export function localNeed(m: Manifest): 'online' | 'players' | 'content' | null {
  if (m.onlineOnly) return 'online';
  if (m.seats.min > 1 && !m.hasBot && !m.shared) return 'players';
  return playsLocally(m) ? null : 'content';
}

/** Whether a listed game can be played on one device. */
export const canPractice = (g: Pick<GameSummary, 'manifest'>) => !localNeed(g.manifest);

/** Facts read from a game's rules. */
export const facts = ({ manifest: m }: Pick<GameSummary, 'manifest'>) => {
  const { solo, multiplayer } = playersOf(m);
  return {
    solo,
    multiplayer,
    daily: !!m.daily,
    computer: !!m.hasBot && m.seats.max > 1 && !m.onlineOnly,
    offline: canPractice({ manifest: m }),
    realtime: !!m.realtime,
    shared: !!m.shared && m.seats.max > 1 && canPractice({ manifest: m }),
  };
};

export const tagNames = (m: GameMeta | undefined) => (m?.tags ?? []).map((t) => TAGS[t]);

/** The tags that say how a game plays, most important first. */
export const kinds = (g: Pick<GameSummary, 'meta'>): Tag[] =>
  (g.meta?.tags ?? []).filter((t) => isTag(t) && !isBroad(t));

/** How many games must carry a tag before players are offered it. */
export const TAG_LEAST = 3;

/** How many games carry each tag, counting a family of remixes once. */
export function tagCounts(games: readonly GameSummary[]): Map<Tag, number> {
  const n = new Map<Tag, number>();
  for (const g of fold(games.filter(isPublic)).kept)
    for (const t of g.meta?.tags ?? []) if (isTag(t)) n.set(t, (n.get(t) ?? 0) + 1);
  return n;
}

/** Whether enough games carry `tag` to offer it. */
export const offers = (counts: ReadonlyMap<Tag, number>, tag: Tag) =>
  (counts.get(tag) ?? 0) >= TAG_LEAST;

/**
 * The game each remix is folded under. Remixes of remixes join the first
 * original. A remix stands alone when a moderator says so or its original is absent.
 */
export function roots(games: readonly GameSummary[]): Map<string, string> {
  const bySlug = new Map(games.map((g) => [g.slug, g]));
  const out = new Map<string, string>();
  for (const g of games) {
    let at = g;
    const seen = new Set([g.slug]);
    while (!at.standalone && at.parent?.slug) {
      const up = bySlug.get(at.parent.slug);
      if (!up) break;
      if (seen.has(up.slug)) {
        at = g;
        break;
      }
      seen.add(up.slug);
      at = up;
    }
    if (at !== g) out.set(g.slug, at.slug);
  }
  return out;
}

/** Games without their folded remixes, and how many each holds. */
export function fold(games: readonly GameSummary[], family = roots(games)) {
  const here = new Set(games.map((g) => g.slug));
  const count = new Map<string, number>();
  const kept = games.filter((g) => {
    const r = family.get(g.slug);
    if (!r || !here.has(r)) return true;
    count.set(r, (count.get(r) ?? 0) + 1);
    return false;
  });
  return { kept, count };
}

const STEPS = Object.keys(LENGTHS);

type Counts = ReadonlyMap<Tag, number>;

/** What sharing a specific tag is worth: more than a category, and more for rarer tags. */
const worth = (t: Tag, counts?: Counts) => {
  const n = counts?.get(t) ?? 6;
  return Math.max(8, Math.min(10, 11 - Math.log2(Math.max(2, n))));
};
// A game's first tag says most about it.
const lead = (i: number) => [1.4, 0.8, 0.7][i] ?? 0.7;
const echo = (j: number) => [1, 0.95, 0.9][j] ?? 0.9;

/** How alike two games are. Zero or more; about 3 and up is worth suggesting. */
export function likeness(a: GameSummary, b: GameSummary, counts?: Counts): number {
  const x = a.meta ?? {};
  const y = b.meta ?? {};
  let n = 0;
  if (x.category && y.category) n += x.category === y.category ? 3.25 : -1;
  const [mine, theirs] = [kinds(a), kinds(b)];
  const shared = mine
    .flatMap((t, i) => {
      const j = theirs.indexOf(t);
      return j < 0 ? [] : [worth(t, counts) * lead(i) * echo(j)];
    })
    .sort((p, q) => q - p);
  shared.forEach((w, i) => {
    n += i ? w / 2 : w;
  });
  for (const t of x.tags ?? []) if (isTag(t) && isBroad(t) && y.tags?.includes(t)) n += 0.4;
  if (x.length && y.length) {
    const gap = Math.abs(STEPS.indexOf(x.length) - STEPS.indexOf(y.length));
    n += gap === 0 ? 1 : gap === 2 ? -1 : 0;
  }
  const [p, q] = [playersOf(a.manifest), playersOf(b.manifest)];
  if (p.min === q.min && p.max === q.max) n += 1.5;
  else if (p.min <= q.max && q.min <= p.max) n += 0.75;
  if (!!a.manifest.daily === !!b.manifest.daily) n += a.manifest.daily ? 1 : 0.25;
  if (!!a.manifest.realtime !== !!b.manifest.realtime) n -= 2;
  if (a.also?.includes(b.slug)) n += 3;
  return Math.max(0, n);
}

/** The specific tag two games share that matters most. */
export function sharedTag(a: GameSummary, b: GameSummary, counts?: Counts): Tag | undefined {
  const theirs = kinds(b);
  let best: Tag | undefined;
  let top = 0;
  kinds(a).forEach((t, i) => {
    const j = theirs.indexOf(t);
    if (j < 0) return;
    const w = worth(t, counts) * lead(i) * echo(j);
    if (w > top) [best, top] = [t, w];
  });
  return best;
}

/** Listed games a player may be offered. */
export function offerable(
  games: readonly GameSummary[],
  skip: (g: GameSummary) => boolean,
): GameSummary[] {
  const shown = games.filter(isPublic);
  return fold(shown).kept.filter((g) => !skip(g));
}

/** How alike a game must be to suggest. Games without a category have less to go on. */
const enough = (g: GameSummary) => (g.meta?.category ? 3 : 1.75);

const VARIED = 3;

/** The games most like `game`, most popular first among equals. */
export function similar(
  game: GameSummary,
  games: readonly GameSummary[],
  skip: (g: GameSummary) => boolean = () => false,
  most = 3,
): GameSummary[] {
  if (!isPublic(game)) return [];
  const shown = games.filter(isPublic);
  const family = roots(shown.some((g) => g.slug === game.slug) ? shown : [...shown, game]);
  const home = family.get(game.slug) ?? game.slug;
  const counts = tagCounts(shown);
  const ranked = offerable(shown, (g) => g.slug === home || g.slug === game.slug || skip(g))
    .map((g, i) => ({ g, i, n: likeness(game, g, counts) }))
    .filter((c) => c.n >= enough(game))
    .map((c) => ({ ...c, n: c.n + standing(c.g) }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((c) => c.g);
  // A short list that all follows one tag gives its last place to another side of the game.
  const why = (g: GameSummary) => sharedTag(game, g, counts);
  const first = ranked.length >= VARIED ? why(ranked[0]) : undefined;
  if (first && ranked.slice(0, VARIED).every((g) => why(g) === first)) {
    const other = ranked.findIndex((g) => why(g) && why(g) !== first);
    if (other > 0) ranked.splice(VARIED - 1, 0, ...ranked.splice(other, 1));
  }
  return ranked.slice(0, most);
}

export interface Suggestion {
  game: GameSummary;
  /** The favorite or recently played game that led here. */
  because: GameSummary;
  /** True when `because` is a favorite. */
  favorite?: true;
}

/** Favorites weighed when picking games. */
const WEIGHED = 6;

/**
 * Games new to the player like their favorites and those played lately.
 * Favorites weigh most, then the newest play.
 */
export function picks(
  games: readonly GameSummary[],
  recent: readonly string[],
  skip: (g: GameSummary) => boolean = () => false,
  most = 3,
  favorites: readonly string[] = [],
): Suggestion[] {
  const bySlug = new Map(games.filter(isPublic).map((g) => [g.slug, g]));
  const find = (slugs: readonly string[]) => slugs.flatMap((s) => bySlug.get(s) ?? []);
  const loved = find(favorites).slice(0, WEIGHED);
  const played = [...loved, ...find(recent).filter((g) => !loved.includes(g))];
  if (!played.length) return [];
  const known = new Set([...recent, ...favorites]);
  const counts = tagCounts(games);
  const scored = offerable(games, (g) => known.has(g.slug) || skip(g)).flatMap((g, i) => {
    let best = 0;
    let sum = 0;
    let because = played[0];
    played.forEach((p, k) => {
      const raw = likeness(p, g, counts);
      if (raw < enough(p)) return;
      const n = raw * 0.85 ** k;
      sum += n;
      if (n > best) {
        best = n;
        because = p;
      }
    });
    return best ? [{ game: g, because, i, n: best + (sum - best) / 3 + standing(g) }] : [];
  });
  scored.sort((a, b) => b.n - a.n || a.i - b.i);
  // One pick for each game played comes first, so a single taste doesn't fill the list.
  const out: typeof scored = [];
  for (const c of scored)
    if (out.length < most && !out.some((o) => o.because === c.because)) out.push(c);
  for (const c of scored) if (out.length < most && !out.includes(c)) out.push(c);
  return out
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map(({ game, because }) => ({
      game,
      because,
      ...(favorites.includes(because.slug) ? { favorite: true as const } : {}),
    }));
}

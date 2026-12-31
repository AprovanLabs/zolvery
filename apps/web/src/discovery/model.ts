// Pure decisions about finding games: facts, remix families, and likeness.
import {
  CATEGORIES,
  type GameMeta,
  type GameSummary,
  isPublic,
  LENGTHS,
  TAGS,
} from 'zolvery/platform';
import { canPractice } from '../play/model';

/** Facts read from a game's rules. */
export const facts = ({ manifest: m }: Pick<GameSummary, 'manifest'>) => ({
  solo: m.seats.min === 1,
  multiplayer: m.seats.max > 1,
  daily: !!m.daily,
  computer: !!m.hasBot && m.seats.max > 1 && !m.onlineOnly,
  offline: canPractice({ manifest: m }),
});

/** "Cards · 5–20 min" */
export function describe(m: GameMeta | undefined): string {
  if (!m) return '';
  return [m.category && CATEGORIES[m.category], m.length && LENGTHS[m.length]]
    .filter(Boolean)
    .join(' · ');
}

export const tagNames = (m: GameMeta | undefined) => (m?.tags ?? []).map((t) => TAGS[t]);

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

/** How alike two games are. Zero or more; about 3 and up is worth suggesting. */
export function likeness(a: GameSummary, b: GameSummary): number {
  const x = a.meta ?? {};
  const y = b.meta ?? {};
  let n = 0;
  if (x.category && y.category) n += x.category === y.category ? 4 : -1;
  for (const t of x.tags ?? []) if (y.tags?.includes(t)) n += 1.5;
  if (x.length && y.length) {
    const gap = Math.abs(STEPS.indexOf(x.length) - STEPS.indexOf(y.length));
    n += gap === 0 ? 1 : gap === 2 ? -1 : 0;
  }
  const [p, q] = [a.manifest.seats, b.manifest.seats];
  if (p.min === q.min && p.max === q.max) n += 1.5;
  else if (p.min <= q.max && q.min <= p.max) n += 0.75;
  if (!!a.manifest.daily === !!b.manifest.daily) n += a.manifest.daily ? 1 : 0.25;
  if (!!a.manifest.realtime !== !!b.manifest.realtime) n -= 2;
  if (a.also?.includes(b.slug)) n += 3;
  return Math.max(0, n);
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
  return offerable(shown, (g) => g.slug === home || g.slug === game.slug || skip(g))
    .map((g, i) => ({ g, i, n: likeness(game, g) }))
    .filter((c) => c.n >= enough(game))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, most)
    .map((c) => c.g);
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
  const scored = offerable(games, (g) => known.has(g.slug) || skip(g)).flatMap((g, i) => {
    let best = 0;
    let sum = 0;
    let because = played[0];
    played.forEach((p, k) => {
      const raw = likeness(p, g);
      if (raw < enough(p)) return;
      const n = raw * 0.85 ** k;
      sum += n;
      if (n > best) {
        best = n;
        because = p;
      }
    });
    return best ? [{ game: g, because, i, n: best + (sum - best) / 3 }] : [];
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

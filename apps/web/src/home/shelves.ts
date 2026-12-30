import type { GameSummary } from 'zolvery/platform';
import { players } from '../play/model';

export interface Shelf {
  title: string;
  games: GameSummary[];
}

export interface Shelves {
  /** The game in the large card. */
  lead: GameSummary | null;
  /** True when `lead` and `today` are daily games. */
  daily: boolean;
  today: GameSummary[];
  shelves: Shelf[];
}

/** A stable pick that changes with the day. */
function pick<T>(items: T[], day: string): T | null {
  if (!items.length) return null;
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) || 0;
  return items[n % items.length];
}

/** The day's pick, preferring turn-based games to real-time ones. */
function feature(games: GameSummary[], day: string) {
  const calm = games.filter((g) => !g.manifest.realtime);
  return pick(calm.length ? calm : games, day);
}

/**
 * Each game appears once. `optional` includes games that offer a daily match
 * beside ordinary play among today's.
 */
export function arrange(
  games: GameSummary[],
  day: string,
  recent: string[],
  optional = false,
): Shelves {
  const daily = games.filter((g) => g.manifest.daily && (optional || !g.manifest.daily.optional));
  const rest = games.filter((g) => !daily.includes(g));
  const lead = feature(daily.length ? daily : rest, day);
  const others = rest.filter((g) => g !== lead);
  const bySlug = new Map(others.map((g) => [g.slug, g]));
  // A short catalog reads better as one list.
  const again = others.length > 5 ? recent.flatMap((s) => bySlug.get(s) ?? []).slice(0, 3) : [];
  const left = others.filter((g) => !again.includes(g));
  const made = left.filter((g) => g.ownerId !== null);
  const house = left.filter((g) => g.ownerId === null);
  const shelves: Shelf[] = [{ title: 'Recently played', games: again }];
  if (made.length && house.length)
    shelves.push({ title: 'Games', games: house }, { title: 'From the community', games: made });
  else shelves.push({ title: again.length ? 'More games' : 'Games', games: left });
  return {
    lead,
    daily: daily.length > 0,
    today: daily.filter((g) => g !== lead),
    shelves: shelves.filter((s) => s.games.length),
  };
}

export function search(games: GameSummary[], query: string): GameSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const whole = words.join(' ');
  const score = (g: GameSummary) => {
    const name = g.manifest.name.toLowerCase();
    const all = `${name} ${g.manifest.description} ${g.author}`.toLowerCase();
    if (!words.every((w) => all.includes(w))) return 0;
    if (name === whole) return 3;
    return words.every((w) => name.includes(w)) ? 2 : 1;
  };
  return games
    .map((g) => [score(g), g] as const)
    .filter(([n]) => n > 0)
    .sort((a, b) => b[0] - a[0])
    .map(([, g]) => g);
}

export function byline(g: GameSummary): string {
  const { daily, seats } = g.manifest;
  const parts = [];
  if (daily) parts.push('Daily');
  // A daily match has one seat, so only games for more players need their count.
  if (!daily || (daily.optional && seats.max > 1)) parts.push(players(g.manifest));
  if (g.ownerId) parts.push(`by ${g.author}`);
  if (g.liked !== undefined) parts.push(`${g.liked}% liked it`);
  return parts.join(' · ');
}

export interface Filter extends Shelf {
  id: string;
}

/** Catalogs longer than this offer filters. */
export const MANY = 10;

const KINDS: [id: string, title: string, has: (m: GameSummary['manifest']) => boolean][] = [
  ['solo', 'Solo', (m) => m.seats.min === 1],
  ['multiplayer', 'Multiplayer', (m) => m.seats.max > 1],
  ['daily', 'Daily', (m) => !!m.daily],
];

/** Ways to narrow a long catalog. Empty when there is little to choose between. */
export function filters(games: GameSummary[]): Filter[] {
  if (games.length <= MANY) return [];
  const kinds = KINDS.map(([id, title, has]) => ({
    id,
    title,
    games: games.filter((g) => has(g.manifest)),
  })).filter((k) => k.games.length > 0 && k.games.length < games.length);
  return kinds.length ? [{ id: 'all', title: 'All', games }, ...kinds] : [];
}

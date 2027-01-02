// Pure decisions and words for finding players.
import { canPractice } from 'zolvery/browse';
import {
  ANY_MATCH,
  type GameSummary,
  inApp,
  MATCHMAKING_LIMITS as L,
  LENGTHS,
  type Length,
  MATCH_LENGTHS,
  MATCH_SIZE_IDS,
  MATCH_SIZES,
  MATCH_SKILLS,
  type MatchGame,
  type MatchPace,
  type MatchSize,
  type MatchWishes,
  matchGame,
  matchSeats,
  matchSizeOf,
  pacesOf,
  playerCount,
  readWishes,
  type SearchEnd,
  suitsMatch,
} from 'zolvery/platform';

export interface Listed {
  game: GameSummary;
  match: MatchGame;
}
export type Shelf = ReadonlyMap<string, Listed>;

export function shelfOf(games: readonly GameSummary[]): Shelf {
  const out = new Map<string, Listed>();
  for (const game of games) {
    const match = matchGame(game);
    if (match) out.set(game.slug, { game, match });
  }
  return out;
}

/** The games in play: those picked, or all of them. */
export const poolOf = (shelf: Shelf, w: MatchWishes): Listed[] =>
  w.games.length
    ? w.games.flatMap((s) => shelf.get(s) ?? [])
    : [...shelf.values()].filter((g) => w.realtime || !g.match.realtime);

/** The same wishes open to every game one may pick, real-time ones included. */
export const anyPick = (w: MatchWishes): MatchWishes => ({ ...w, games: [], realtime: true });

/** Whether these wishes leave room for real-time games. */
export const realtimeFor = (shelf: Shelf, w: MatchWishes) =>
  w.pace !== 'unhurried' && !w.ranked && [...shelf.values()].some((g) => g.match.realtime);

export const fitting = (shelf: Shelf, w: MatchWishes) =>
  poolOf(shelf, w).filter(({ game, match }) => suitsMatch(game.slug, match, w));

export const slowFor = (pool: readonly Listed[]) => pool.some((g) => g.match.unhurried);
export const rankedFor = (pool: readonly Listed[]) => pool.some((g) => g.match.ranked);

/** The group sizes these games can seat at this pace. */
export function sizesFor(pool: readonly Listed[], pace: MatchPace): MatchSize[] {
  const all = new Set<MatchSize>();
  for (const { match } of pool)
    for (const p of pacesOf(pace)) for (const n of match[p]?.sizes ?? []) all.add(matchSizeOf(n));
  return MATCH_SIZE_IDS.filter((s) => all.has(s));
}

/** The lengths these games come in. */
export function lengthsFor(pool: readonly Listed[], pace: MatchPace): Length[] {
  const all = new Set(
    pool.filter((g) => pacesOf(pace).some((p) => g.match[p])).map((g) => g.match.length),
  );
  return MATCH_LENGTHS.filter((l) => all.has(l));
}

const within = <T>(picked: readonly T[], open: readonly T[]): T[] => {
  const kept = open.filter((o) => picked.includes(o));
  return kept.length === open.length ? [] : kept;
};

/** Drops wishes that mean nothing for the games picked. */
export function tidy(shelf: Shelf, w: MatchWishes): MatchWishes {
  const games = [...new Set(w.games)].filter((s) => shelf.has(s)).slice(0, L.games);
  const pool = poolOf(shelf, { ...w, games });
  const pace = slowFor(pool) ? w.pace : 'live';
  return {
    ...w,
    games,
    pace,
    sizes: within(w.sizes, sizesFor(pool, pace)),
    lengths: within(w.lengths, lengthsFor(pool, pace)),
    ranked: w.ranked && rankedFor(pool),
  };
}

/** What the form opens with. Coming from a game asks for that game alone. */
export function opening(
  shelf: Shelf,
  last: unknown,
  from: { game?: string | null; pace?: string | null; ranked?: boolean } = {},
): MatchWishes {
  const was = readWishes(last) ?? ANY_MATCH;
  if (!from.game || !shelf.has(from.game)) return tidy(shelf, was);
  const pace = from.pace === 'live' || from.pace === 'unhurried' ? from.pace : was.pace;
  return tidy(shelf, {
    ...ANY_MATCH,
    games: [from.game],
    pace,
    skill: was.skill,
    ranked: !!from.ranked,
  });
}

/** "2–4 players, 5–20 min" */
export function aboutGame({ game, match }: Listed, w: MatchWishes): string {
  const open = anyPick(w);
  let seats = pacesOf(w.pace).flatMap((p) => matchSeats(game.slug, match, open, p));
  if (!seats.length) seats = match.live.sizes;
  const who = playerCount(Math.min(...seats), Math.max(...seats));
  if (match.realtime) return `${who}, real-time`;
  return match.length ? `${who}, ${LENGTHS[match.length].toLowerCase()}` : who;
}

export const PACE_NAMES: Record<MatchPace, string> = {
  live: 'Live',
  unhurried: 'Turn-based',
  either: 'Live or turn-based',
};

const either = new Intl.ListFormat('en', { type: 'disjunction' });

export function gamesWords(shelf: Shelf, w: MatchWishes) {
  const all = poolOf(shelf, w).map((g) => g.game.manifest.name);
  if (!w.games.length) return 'Any game';
  if (all.length <= 2) return either.format(all);
  return `${all[0]}, ${all[1]}, or ${all.length - 2} more`;
}

/** The preferences that narrow a search, as labelled values. */
export function wishRows(w: MatchWishes): [string, string][] {
  const rows: [string, string][] = [['Pace', PACE_NAMES[w.pace]]];
  if (w.realtime && !w.games.length && !w.ranked && w.pace !== 'unhurried')
    rows.push(['Real-time games', 'Included']);
  rows.push([
    'Players',
    w.sizes.length ? either.format(w.sizes.map((s) => MATCH_SIZES[s].label)) : 'Any',
  ]);
  if (w.lengths.length) rows.push(['Game length', either.format(w.lengths.map((l) => LENGTHS[l]))]);
  if (w.skill) rows.push(['Your level', MATCH_SKILLS[w.skill]]);
  if (w.ranked) rows.push(['Ranked', 'On']);
  return rows;
}

/** One step that lets more players in, or null when the search is as wide as it gets. */
export function wider(
  shelf: Shelf,
  w: MatchWishes,
): { label: string; about: string; wishes: MatchWishes } | null {
  if (w.games.length)
    return {
      label: 'Play any game',
      about: 'Being open to any game is the quickest way to find players.',
      wishes: w.games.some((s) => shelf.get(s)?.match.realtime) ? anyPick(w) : { ...w, games: [] },
    };
  if (w.sizes.length || w.lengths.length || w.ranked)
    return {
      label: 'Clear preferences',
      about: 'Fewer preferences give you more players to match with.',
      wishes: { ...w, sizes: [], lengths: [], ranked: false },
    };
  if (w.pace === 'live' && slowFor(poolOf(shelf, w)))
    return {
      label: 'Allow turn-based',
      about: "A turn-based game can start while you're away.",
      wishes: { ...w, pace: 'either' },
    };
  return null;
}

/** Games to play alone meanwhile: practice for those picked, then quick ones. */
export function meanwhile(games: readonly GameSummary[], w: MatchWishes, most = 4): GameSummary[] {
  const alone = games.filter(
    (g) =>
      inApp(g) &&
      canPractice(g) &&
      !g.manifest.group &&
      (g.manifest.seats.min === 1 || g.manifest.hasBot),
  );
  const picked = w.games.flatMap((s) => alone.find((g) => g.slug === s) ?? []).slice(0, 2);
  const score = (g: GameSummary) =>
    (g.meta?.length === 'quick' ? 0 : g.meta?.length === 'long' ? 4 : 2) +
    (g.manifest.seats.max === 1 ? 0 : 1) +
    (g.featured ? 0 : 0.5);
  const rest = alone
    .filter((g) => !picked.includes(g) && g.meta?.length !== 'long')
    .sort((a, b) => score(a) - score(b));
  return [...picked, ...rest].slice(0, most);
}

/** "0:42", "12:05", or "3 h". */
export function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s >= 86400 * 2) return `${Math.floor(s / 86400)} days`;
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const lifeOf = (w: MatchWishes) => (w.pace === 'live' ? L.liveMs : L.unhurriedMs);

export const looking = (n: number) =>
  n === 1 ? '1 other player is looking' : `${n} other players are looking`;

export const ENDS: Record<SearchEnd, string> = {
  missed: "You didn't accept in time, so we stopped looking.",
  absent: "You didn't make it into the game in time, so we stopped looking.",
  expired: 'Nobody turned up in time, so we stopped looking.',
  away: 'You were away for a while, so we stopped looking.',
  unavailable:
    "We couldn't seat you, so we stopped looking. Check that you don't have too many games open.",
};

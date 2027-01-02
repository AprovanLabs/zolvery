import { expect, it } from 'vitest';
import {
  ANY_MATCH,
  type GameSummary,
  type MatchWishes,
  matchBots,
  peopleNeeded,
} from 'zolvery/platform';
import { normalizeManifest, RUNTIME_VERSION } from 'zolvery/runtime';
import {
  aboutGame,
  anyPick,
  clock,
  fitting,
  gamesWords,
  lengthsFor,
  meanwhile,
  opening,
  realtimeFor,
  shelfOf,
  sizesFor,
  tidy,
  wider,
  wishRows,
} from './model';

const game = (
  slug: string,
  o: { max?: number; min?: number; chat?: boolean; length?: string; tags?: string[] } = {},
  more: Partial<GameSummary> = {},
): GameSummary =>
  ({
    slug,
    version: 'v',
    author: 'Zolvery',
    ownerId: null,
    icon: null,
    app: o.chat ? { chat: {} } : {},
    playerContent: {},
    meta: { category: 'board', tags: o.tags ?? [], length: o.length ?? 'quick' },
    manifest: normalizeManifest({
      runtime: RUNTIME_VERSION,
      name: slug,
      seats: { min: o.min ?? 2, max: o.max ?? 2 },
      shared: true,
      hasBot: true,
      moves: [],
      settings: {},
    }),
    ...more,
  }) as GameSummary;

const games = [
  game('duel', { chat: true }),
  game('crowd', { max: 8, length: 'long' }),
  game('clues', { tags: ['clue-giving'] }),
  game('made', {}, { ownerId: 'ada' }),
  game('solo', { min: 1, max: 1 }),
  game('words', {}, { playerContent: { words: 'limited' } }),
  game('unsaid', {}, { playerContent: undefined }),
];
const shelf = shelfOf(games);
const w = (more: Partial<MatchWishes>): MatchWishes => ({ ...ANY_MATCH, ...more });

it('offers only games strangers can play', () => {
  expect([...shelf.keys()]).toEqual(['duel', 'crowd']);
  expect(shelf.get('crowd')!.match.live.sizes).toEqual([2, 3, 4, 5, 6]);
  expect(fitting(shelf, w({ pace: 'unhurried' })).map((g) => g.game.slug)).toEqual(['duel']);
});

it('drops wishes that mean nothing for the games picked', () => {
  const all = [...shelf.values()];
  expect(sizesFor(all, 'live')).toEqual(['two', 'few', 'many']);
  expect(lengthsFor(all, 'live')).toEqual(['quick', 'long']);
  expect(
    tidy(shelf, w({ games: ['crowd', 'gone'], pace: 'unhurried', lengths: ['long'] })),
  ).toEqual(w({ games: ['crowd'] }));
  expect(tidy(shelf, w({ games: ['duel'], sizes: ['two'], ranked: true }))).toEqual(
    w({ games: ['duel'] }),
  );
});

it('opens on the game it came from, keeping only the level', () => {
  const last = w({ games: ['crowd', 'duel'], sizes: ['few'], skill: 'keen', pace: 'either' });
  expect(opening(shelf, last)).toEqual(last);
  expect(opening(shelf, last, { game: 'duel', pace: 'unhurried' })).toEqual(
    w({ games: ['duel'], pace: 'unhurried', skill: 'keen' }),
  );
  expect(opening(shelf, 'nonsense')).toEqual(ANY_MATCH);
});

it('widens a search one step at a time', () => {
  let now = w({ games: ['duel'], lengths: ['quick'] });
  const seen: string[] = [];
  for (let step = wider(shelf, now); step; step = wider(shelf, now)) {
    seen.push(step.label);
    now = step.wishes;
  }
  expect(seen).toEqual(['Play any game', 'Clear preferences', 'Allow turn-based']);
  expect(now).toEqual(w({ pace: 'either' }));
});

it('suggests practice for picked games first', () => {
  expect(meanwhile(games, w({ games: ['crowd'] })).map((g) => g.slug)).toEqual([
    'crowd',
    'solo',
    'duel',
    'clues',
  ]);
});

it('puts choices into words', () => {
  expect(aboutGame(shelf.get('crowd')!, w({ sizes: ['few'] }))).toBe('3–4 players, over 20 min');
  expect(gamesWords(shelf, w({ games: ['duel', 'crowd'] }))).toBe('duel or crowd');
  expect(gamesWords(shelf, ANY_MATCH)).toBe('Any game');
  expect(wishRows(w({ sizes: ['two', 'few'], skill: 'new' }))).toEqual([
    ['Pace', 'Live'],
    ['Players', '2 or 3–4'],
    ['Your level', 'Learning'],
  ]);
  expect([clock(42_000), clock(725_000), clock(3 * 86400_000)]).toEqual([
    '0:42',
    '12:05',
    '3 days',
  ]);
});

it('adds real-time games only when asked', () => {
  const race = game('race', { max: 6 });
  race.manifest.realtime = { rate: 30, maxSteps: 3000 };
  const mixed = shelfOf([...games, race]);
  const slugs = (x: MatchWishes) => fitting(mixed, x).map((g) => g.game.slug);
  expect(slugs(ANY_MATCH)).toEqual(['duel', 'crowd']);
  expect(slugs(w({ realtime: true }))).toEqual(['duel', 'crowd', 'race']);
  expect(slugs(anyPick(ANY_MATCH))).toContain('race');
  expect(slugs(w({ games: ['race'] }))).toEqual(['race']);
  expect(slugs(w({ realtime: true, pace: 'unhurried' }))).toEqual(['duel']);
  expect(realtimeFor(mixed, ANY_MATCH)).toBe(true);
  expect(realtimeFor(mixed, w({ ranked: true }))).toBe(false);
  expect(realtimeFor(shelf, ANY_MATCH)).toBe(false);
  expect(aboutGame(mixed.get('race')!, ANY_MATCH)).toBe('2 players, real-time');
  expect(wishRows(w({ realtime: true }))).toContainEqual(['Real-time games', 'Included']);
  expect(wider(mixed, w({ games: ['race'] }))!.wishes.realtime).toBe(true);
  expect(wider(mixed, w({ games: ['duel'] }))!.wishes.realtime).toBeUndefined();
  const bots = matchBots(race.manifest);
  expect(bots).toEqual({ strength: 'medium', seats: 4 });
  expect(matchBots(games[1].manifest)).toBeNull();
  expect(peopleNeeded(race.manifest, bots, 1, true)).toBe(2);
});

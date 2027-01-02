import { afterEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import type { PopularityReport } from 'zolvery/platform';
import { addDays, platformDay } from 'zolvery/runtime';
import { insertRows } from '../core/store';
import favorites from '../favorites';
import { arena } from '../matches/testing';
import { fakePublishing } from '../publish/testing';
import stats from '../stats';
import usage from '.';
import {
  type Candidate,
  keepFactor,
  likeFactor,
  type Played,
  quality,
  scoreGames,
  topRated,
  trends,
  weighRatings,
} from './score';
import { type RatingEvent, USAGE } from './service';

const game = defineGame({
  name: 'Quick',
  setup: () => ({ done: false }),
  moves: {
    win(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
  boards: { best: { title: 'Best', score: () => 1 } },
});

let s: Awaited<ReturnType<typeof arena>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

async function start() {
  const pub = fakePublishing();
  s = await arena({ one: game, two: game }, ['ann', 'bo'], [pub.feature, stats, favorites, usage]);
  return { s, svc: s.app.services.get(USAGE) };
}

const crowd = async (n: number) => {
  const ids = Array.from({ length: n }, (_, i) => `x${i}`);
  await insertRows(
    s!.app.store,
    'players',
    ids.map((id) => ({ id, subject: id, email: '', name: id, name_key: id, created: 0 })),
  );
  return ids;
};

it('reports rates to moderators and other features without naming players', async () => {
  const { s, svc } = await start();
  (await s.app.catalog.get('one'))!.meta = { category: 'logic' };
  const heard: RatingEvent[] = [];
  const reports: PopularityReport[] = [];
  svc.onRating((e) => heard.push(e));
  const stop = svc.onPopularity((r) => reports.push(r));

  const ann = s.as('ann');
  await s.play('ann', 'one', ['win']);
  await s.play('bo', 'one', ['win']);
  await ann('/games/one/rating/ask', {});
  await s.as('bo')('/games/one/rating/ask', {});
  await s.as('bo')('/games/one/rating/dismiss', {});
  await ann('/games/one/rating', { up: true });
  await ann('/games/one/rating', { up: false, reason: 'hard' });
  await ann('/favorites/one', { account: s.ids.ann, on: true });
  await s.as('maker')('/favorites/one', { account: s.ids.maker, on: true });
  expect(heard.map((e) => [e.slug, e.up, e.changed])).toEqual([
    ['one', true, false],
    ['one', false, true],
  ]);

  expect((await ann('/usage/popularity')).status).toBe(403);
  expect((await ann('/usage/popularity/one')).status).toBe(403);
  const r: PopularityReport = (await s.as('mod')('/usage/popularity', {})).body;
  expect(reports.at(-1)?.games).toEqual(r.games);
  stop();
  expect(r).toMatchObject({ players: 2, sparse: true, windowDays: 28 });
  expect(r.games[0]).toMatchObject({
    slug: 'one',
    rank: 1,
    category: 'logic',
    players: 2,
    recent: 2,
    likes: 0,
    dislikes: 1,
    likeRate: 0,
    dislikeRate: 1,
    reasons: { hard: 1 },
    favorites: 1,
    favorited: 1,
    favoriteRate: 0.5,
    asked: 2,
    dismissed: 1,
    responseRate: 0.5,
    plays: 2,
    completionRate: 1,
    trending: false,
  });
  expect(r.games[1]).toMatchObject({ slug: 'two', likeRate: null, favoriteRate: null });
  expect(r.categories).toMatchObject([{ category: 'logic', games: 1, recent: 2, dislikes: 1 }]);
  expect(JSON.stringify(r)).not.toContain(s.ids.ann);

  const h = (await s.as('mod')('/usage/popularity/one?days=7')).body;
  expect(h.days).toHaveLength(7);
  expect(h.days[6]).toMatchObject({ players: 2, dislikes: 1, asked: 2, dismissed: 1, plays: 2 });
  expect(await svc.history('one', 1000)).toHaveLength(90);
  expect((await s.as('mod')('/usage/popularity/none')).status).toBe(404);

  const raters = (await svc.raters(5)).get('one')!;
  expect(raters.rated).toHaveLength(1);
  expect(raters.asked).toHaveLength(2);
  expect((await svc.raters(1)).get('one')!.asked).toHaveLength(1);

  await s.as('mod')(`/usage/exclude/${s.ids.ann}`, { excluded: true });
  expect(await svc.popularityOf('one')).toMatchObject({ players: 1, favorites: 0, ratings: 0 });
});

it('marks trending and top rated games in the catalog', async () => {
  const { s, svc } = await start();
  for (const slug of ['one', 'two']) (await s.app.catalog.get(slug))!.ownerId = null;
  const ids = await crowd(80);
  const today = platformDay();
  const row = (g: string, player: string, ago: number) => ({
    game: g,
    player,
    day: addDays(today, -ago),
    served: 1,
    at: Date.now(),
  });
  await insertRows(s.app.store, 'usage_days', [
    ...ids.slice(0, 40).map((p, i) => row('two', p, 7 + (i % 7))),
    ...ids.slice(0, 30).map((p, i) => row('two', p, i % 7)),
    ...ids.slice(40).map((p, i) => row('one', p, i % 7)),
  ]);
  await insertRows(
    s.app.store,
    'usage_ratings',
    ids.slice(0, 30).map((player, i) => ({
      game: 'two',
      player,
      up: 1,
      at: Date.now() - (i % 5) * 86_400_000,
    })),
  );
  await svc.recompute();
  const list = (await s.as(null)('/games')).body;
  const one = list.find((g: any) => g.slug === 'one');
  const two = list.find((g: any) => g.slug === 'two');
  expect(one).toMatchObject({ trending: 1 });
  expect(one.score).toBeUndefined();
  expect(two).toMatchObject({ topRated: 1, liked: 100 });
  expect(two.trending).toBeUndefined();
  expect((await svc.popularity()).sparse).toBe(false);
});

const now = Date.parse('2026-12-30T00:00:00Z');
const today = platformDay(now);
const cand = (slug: string, ownerId: string | null = null): Candidate => ({
  slug,
  ownerId,
  since: 0,
});
const ids = (n: number, p = 'p') => Array.from({ length: n }, (_, i) => `${p}${i}`);
const old = (list: string[]) => new Map(list.map((i) => [i, 0]));
const rows = (g: string, who: string[], ago: number): Played[] =>
  who.map((player, i) => ({ game: g, player, day: addDays(today, -(ago + (i % 7))), served: 1 }));

it('draws few ratings toward the average', () => {
  expect(likeFactor(undefined)).toBe(1);
  expect(likeFactor({ up: 3, down: 0 })).toBeGreaterThan(1);
  expect(likeFactor({ up: 3, down: 0 })).toBeLessThan(likeFactor({ up: 60, down: 0 }));
  expect(likeFactor({ up: 0, down: 500 })).toBe(0.75);
  expect(quality({ up: 2, down: 0 })).toBeLessThan(quality({ up: 45, down: 5 }));
  expect(keepFactor(0, 0)).toBeCloseTo(1);
  expect(keepFactor(50, 100)).toBe(1.15);
});

it('discounts new accounts, bursts, and harsh raters', () => {
  const games = [cand('a'), ...ids(10, 'g').map((g) => cand(g))];
  const who = ids(100);
  const vote = (player: string, up = 0, g = 'a', at = now) => ({ game: g, player, up, at });
  const weigh = (list: ReturnType<typeof vote>[], joined = old(who)) =>
    weighRatings(games, list, joined, new Map(), now).get('a')!;
  expect(weigh([vote('p0')]).down).toBe(1);
  expect(weigh([vote('p0')], new Map([['p0', now]])).down).toBe(0.25);
  expect(weigh(who.map((p) => vote(p))).down).toBeCloseTo(10);
  expect(
    weigh(
      ids(10, 'g')
        .map((g) => vote('p0', 0, g))
        .concat(vote('p0')),
    ).down,
  ).toBe(0.5);

  const raw = new Map([['a', { up: 30, down: 0 }]]);
  expect(topRated(games, raw, raw)).toEqual(['a']);
  expect(topRated(games, raw, new Map([['a', { up: 7, down: 0 }]]))).toEqual([]);
});

it('finds trends beyond overall growth and none while sparse', () => {
  const games = ['a', 'b', 'c'].map((g) => cand(g));
  const who = ids(200);
  const run = (list: Played[], held: string[] = [], players = 200) =>
    trends(games, scoreGames(games, list, old(who), new Map(), today, now), new Set(held), players);
  const list = [
    ...rows('a', who.slice(0, 10), 7),
    ...rows('a', who.slice(0, 50), 0),
    ...rows('b', who.slice(0, 60), 7),
    ...rows('b', who.slice(0, 60), 0),
  ];
  expect(run(list).top).toEqual(['a']);
  expect(run(list, ['a']).top).toEqual([]);
  expect(run(list, [], 20)).toMatchObject({ top: [], sparse: true });
  const everyone = games.flatMap((g) => [
    ...rows(g.slug, who.slice(0, 30), 7),
    ...rows(g.slug, who.slice(0, 60), 0),
  ]);
  expect(run(everyone).top).toEqual([]);
  expect(run(rows('a', who.slice(0, 60), 0)).top).toEqual([]);
});

it('lifts games their players keep as favorites', () => {
  const games = [cand('a'), cand('b')];
  const who = ids(40);
  const list = [...rows('a', who, 0), ...rows('b', who, 0)];
  const m = scoreGames(
    games,
    list,
    old(who),
    new Map(),
    today,
    now,
    new Map([['a', new Set(who.slice(0, 20))]]),
  );
  expect(m.get('a')!.favorited).toBe(20);
  expect(m.get('a')!.score).toBeGreaterThan(m.get('b')!.score);
});

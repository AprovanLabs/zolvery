import { afterEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { TERMS_VERSION } from 'zolvery/platform';
import { addDays, platformDay } from 'zolvery/runtime';
import { cookieFrom, rewrite } from '../auth/testing';
import { PLAYERS } from '../core/app';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { fakeListings, fakePublishing } from '../publish/testing';
import stats from '../stats';
import tables from '../tables';
import usage, { QUIET_MS, usageFeature } from '.';
import { arrange, type Candidate, isSpike, lowerBound, type Played, scoreGames } from './score';
import { USAGE } from './service';

const DAY = 86_400_000;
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
const duel = defineGame({
  name: 'Duel',
  seats: 2,
  setup: () => ({ done: false }),
  moves: {
    win(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
});

let s: Awaited<ReturnType<typeof arena>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

async function start(more = [] as any[], feature = usage) {
  const pub = fakePublishing();
  s = await arena(
    { one: game, two: game, duel },
    ['ann', 'bo'],
    [pub.feature, stats, feature, ...more],
  );
  pub.add('d1', s.ids.maker, { slug: 'one' });
  return { s, pub, svc: s.app.services.get(USAGE) };
}
const local = async (who: string | null, slug = 'one') => {
  await s!.as(who)(`/games/${slug}/activity`, { kind: 'start' });
  await s!.as(who)(`/games/${slug}/activity`, { kind: 'finish' });
};
const days = async () =>
  s!.app.store.all<{ game: string; player: string; served: number; testing: number }>(
    'SELECT game, player, served, testing FROM usage_days ORDER BY game, player',
  );

it('counts one day per account and game, leaving out makers, guests, and forfeits', async () => {
  const { s } = await start();
  await local('ann');
  await local('ann');
  await local('maker');
  await local(null);
  await s.as('bo')('/games/one/activity', { kind: 'finish' });
  expect(await days()).toEqual([{ game: 'one', player: s.ids.ann, served: 0, testing: 0 }]);

  await s.play('ann', 'one', ['win']);
  await s.play('maker', 'one', ['win']);
  const matches = s.app.services.get(MATCHES);
  const m = await matches.create({
    game: (await s.app.catalog.get('duel'))!,
    seats: [
      { player: s.ids.ann, name: 'Ann' },
      { player: s.ids.bo, name: 'Bo' },
    ],
  });
  await matches.forfeit(m.id, s.ids.bo);
  await s.as('ann')('/games/one/rating');
  expect(await days()).toEqual([{ game: 'one', player: s.ids.ann, served: 1, testing: 0 }]);
});

it('ranks some games from a hand-set order of their own', async () => {
  const { s, svc } = await start([], usageFeature({ shortest: 0 }));
  await svc.recompute();
  expect(svc.rank(['one', 'two'], ['two', 'one'])).toEqual(['two', 'one']);
  await s.play('ann', 'one', ['win']);
  await s.play('bo', 'one', ['win']);
  await svc.recompute();
  const crowd = Array.from({ length: 40 }, (_, i) => `x${i}`);
  expect(svc.rank(['one', ...crowd], [...crowd, 'one']).indexOf('one')).toBeLessThan(40);
});

it('neither counts nor asks guests who joined with a name', async () => {
  const { s } = await start([moderation, tables]);
  const ann = s.as('ann');
  const t = (await ann('/tables', { game: 'duel' })).body;
  const res = await fetch(`${s.url}/api/tables/${t.id}/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Gus', terms: TERMS_VERSION }),
  });
  s.cookies.gus = cookieFrom(res, 'session')!;
  const gus = s.as('gus');
  const id = (await gus('/session')).body.actor.id;
  const { match } = (await ann(`/tables/${t.id}`)).body;
  expect((await ann(`/matches/${match.id}/moves`, { move: ['win'], seq: 0 })).body.ok).toBe(true);
  await local('gus');
  expect((await ann('/games/duel/rating/ask', {})).body).toEqual({ ask: true });
  expect((await days()).map((d) => d.player)).toEqual([s.ids.ann]);
  expect((await gus('/games/duel/rating/ask', {})).status).toBe(403);
  expect((await gus('/games/duel/rating', { up: true })).status).toBe(403);
  expect((await s.app.services.get(PLAYERS).joined([id])).size).toBe(0);
});

it('leaves out matches that are too short', async () => {
  const { s } = await start([], usageFeature({ shortest: 60_000 }));
  await local('ann');
  await s.play('ann', 'one', ['win']);
  expect((await s.as('ann')('/games/one/rating')).body).toEqual({
    can: false,
    rating: null,
    ask: 60_000,
  });
});

it('asks once per game, rests after skips, and keeps one changeable rating', async () => {
  const { s, pub } = await start();
  const ann = s.as('ann');
  expect((await ann('/games/one/rating', { up: true })).status).toBe(403);
  expect((await s.as('maker')('/games/one/rating', { up: true })).status).toBe(403);
  expect((await s.as(null)('/games/one/rating')).status).toBe(401);

  await s.play('ann', 'one', ['win']);
  await local('ann', 'two');
  expect((await ann('/games/one/rating')).body.ask).toBe(0);
  expect((await ann('/games/one/rating/ask', {})).body).toEqual({ ask: true });
  expect((await ann('/games/one/rating/ask', {})).body).toEqual({ ask: false });
  expect((await ann('/games/one/rating')).body.ask).toBeUndefined();

  expect((await ann('/games/one/rating', { up: false, reason: 'rude' })).status).toBe(400);
  expect((await ann('/games/one/rating', { up: true, reason: 'hard' })).status).toBe(400);
  await ann('/games/one/rating', { up: true });
  await ann('/games/one/rating', { up: false, reason: 'confusing' });
  expect((await ann('/games/one/rating')).body.rating).toEqual({ up: false, reason: 'confusing' });

  const seen = await s.as('maker')('/usage/ratings/d1');
  expect(seen.body).toEqual({
    up: 0,
    down: 1,
    reasons: { confusing: 1 },
    testing: { up: 0, down: 0, reasons: {} },
  });
  expect((await ann('/usage/ratings/d1')).status).toBe(404);

  await s.app.store.run('UPDATE usage_asked SET at = at - ?', 2 * DAY);
  expect((await ann('/games/two/rating/ask', {})).body).toEqual({ ask: true });
  await ann('/games/two/rating/dismiss', {});
  await local('ann', 'duel');
  // One skip leaves other games alone.
  expect((await ann('/games/duel/rating')).body.ask).toBe(0);
  for (const g of ['x', 'y'])
    await s.app.store.run(
      'INSERT INTO usage_asked (player, game, at, dismissed) VALUES (?, ?, ?, ?)',
      s.ids.ann,
      g,
      Date.now(),
      Date.now(),
    );
  expect((await ann('/games/duel/rating/ask', {})).body).toEqual({ ask: false });
  await s.app.store.run('UPDATE usage_asked SET dismissed = dismissed - ?', QUIET_MS);
  expect((await ann('/games/duel/rating/ask', {})).body).toEqual({ ask: true });

  await s.remove('ann');
  expect(await s.app.store.all('SELECT 1 FROM usage_ratings')).toEqual([]);
  expect(await s.app.store.all('SELECT 1 FROM usage_asked')).toEqual([]);
  expect(await days()).toEqual([]);
  await pub.retire('one');
});

it('shows the share who liked a game from 20 ratings', async () => {
  const { s, svc } = await start();
  const add = async (i: number, up: number) =>
    s.app.store.run(
      "INSERT INTO usage_ratings (game, player, up, at) VALUES ('one', ?, ?, ?)",
      `p${i}`,
      up,
      Date.now(),
    );
  for (let i = 0; i < 19; i++) await add(i, i < 15 ? 1 : 0);
  await svc.recompute();
  expect((await s.as(null)('/games/one')).body.liked).toBeUndefined();
  await local('ann');
  await s.as('ann')('/games/one/rating', { up: true });
  expect((await s.as(null)('/games/one')).body.liked).toBe(80);
  const list = (await s.as(null)('/games')).body;
  expect(list.find((g: any) => g.slug === 'one').liked).toBe(80);

  await s.app.services.get(PLAYERS).setHidden(s.ids.ann, true);
  await svc.recompute();
  expect((await s.as(null)('/games/one')).body.liked).toBeUndefined();
});

it('orders by play, holds a spike, and lets moderators exclude accounts', async () => {
  const { s, svc } = await start();
  await rewrite(s, 'UPDATE players SET created = created - ?', 30 * DAY);
  const today = platformDay();
  const put = async (slug: string, player: string, day = today) =>
    s.app.store.run(
      'INSERT INTO usage_days (game, player, day, served, testing, at) VALUES (?, ?, ?, 1, 0, ?)',
      slug,
      player,
      day,
      Date.now(),
    );
  await put('two', s.ids.ann);
  await put('two', s.ids.bo, addDays(today, -100));
  await svc.recompute();
  expect((await s.as(null)('/games')).body[0].slug).toBe('two');
  expect(await days()).toHaveLength(1);

  const mod = s.as('mod');
  expect((await s.as('ann')('/usage/review')).status).toBe(403);
  await mod(`/usage/exclude/${s.ids.ann}`, { excluded: true });
  expect((await s.as(null)('/games')).body[0].slug).toBe('one');
  expect((await mod('/usage/review')).body.excluded).toEqual([{ id: s.ids.ann, name: 'Ann' }]);
  await mod(`/usage/exclude/${s.ids.ann}`, { excluded: false });

  for (let i = 0; i < 30; i++) {
    await s.app.store.run(
      "INSERT INTO players (id, subject, email, name, name_key, created) VALUES (?, ?, '', ?, ?, 0)",
      `x${i}`,
      `x${i}`,
      `x${i}`,
      `x${i}`,
    );
    await put('duel', `x${i}`);
  }
  await svc.recompute();
  const review = (await mod('/usage/review')).body;
  expect(review.held).toMatchObject([{ slug: 'duel', players: 30, usual: 0 }]);
  expect(review.held[0].sample).toHaveLength(8);
  expect((await s.as(null)('/games')).body[0].slug).toBe('two');
  expect((await mod('/usage/release/duel', {})).body.held).toEqual([]);
  expect((await s.as(null)('/games')).body[0].slug).toBe('duel');
});

it('keeps play and ratings from private testing out of the public score', async () => {
  let at: number | null = null;
  const listings = fakeListings(async (slug) => (slug === 'one' ? at : 1));
  const { s, svc } = await start([listings.feature]);
  const g = await s.publish('one', game);
  g.private = true;
  await local('ann');
  await s.play('bo', 'one', ['win']);
  await s.as('ann')('/games/one/rating', { up: true });
  expect((await days()).map((d) => d.testing)).toEqual([1, 1]);
  expect(await svc.ratings('one')).toMatchObject({ up: 0, testing: { up: 1 } });

  delete g.private;
  at = Date.now();
  await s.app.store.run(
    `INSERT INTO usage_games (game, since, score, held) VALUES ('one', 0, 5, '2026-01-01')
     ON CONFLICT (game) DO UPDATE SET score = excluded.score, held = excluded.held`,
  );
  await listings.change('one', true);
  expect(await s.app.store.get("SELECT score, held FROM usage_games WHERE game = 'one'")).toEqual({
    score: 0,
    held: null,
  });
  expect((await s.as('ann')('/games/one/rating')).body).toMatchObject({ can: false, rating: null });
  await local('ann');
  await s.as('ann')('/games/one/rating', { up: false });
  expect(await svc.ratings('one')).toMatchObject({ up: 0, down: 1, testing: { up: 1 } });
  expect(await svc.since('one')).toBe(at);
});

const now = Date.parse('2026-12-30T00:00:00Z');
const today = platformDay(now);
const cand = (slug: string, ownerId: string | null = null, since = 0): Candidate => ({
  slug,
  ownerId,
  since,
});
const old = (ids: string[]) => new Map(ids.map((i) => [i, 0]));
const row = (game: string, player: string, ago = 0, served = true): Played => ({
  game,
  player,
  day: addDays(today, -ago),
  served,
});
const score = (games: Candidate[], rows: Played[], joined = old(rows.map((r) => r.player))) =>
  scoreGames(games, rows, joined, new Map(), today, now);

it('scores recent, returning, and trusted play higher', () => {
  const g = [cand('a'), cand('b')];
  const cmp = (rows: Played[], joined?: Map<string, number>) => {
    const m = score(g, rows, joined);
    return m.get('a')!.score - m.get('b')!.score;
  };
  expect(cmp([row('a', 'x'), row('b', 'y', 20)])).toBeGreaterThan(0);
  expect(cmp([row('a', 'x'), row('a', 'x', 1), row('b', 'z'), row('b', 'w', 1)])).toBeGreaterThan(
    0,
  );
  expect(cmp([row('a', 'x'), row('b', 'y', 0, false)])).toBeGreaterThan(0);
  expect(cmp([row('a', 'x'), row('b', 'y', 40)])).toBeGreaterThan(0);
  expect(
    cmp(
      [row('a', 'x'), row('b', 'y')],
      new Map([
        ['x', 0],
        ['y', now],
      ]),
    ),
  ).toBeGreaterThan(0);
  const made = score(
    [cand('a', 'm'), cand('b', 'n'), cand('c')],
    [row('a', 'x'), row('c', 'x'), row('b', 'y')],
  );
  expect(made.get('a')!.score).toBeGreaterThan(made.get('b')!.score);
});

it('caps a surge and trusts many ratings over few', () => {
  const many = Array.from({ length: 200 }, (_, i) => row('a', `p${i}`));
  const few = many.slice(0, 20);
  expect(score([cand('a')], many).get('a')!.score).toBeLessThan(
    score([cand('a')], few).get('a')!.score * 1.2,
  );
  expect(lowerBound({ up: 90, down: 10 })).toBeGreaterThan(lowerBound({ up: 3, down: 0 }));
  expect(isSpike(40, [2, 3, 2, 1, 0, 2, 3])).toBe(true);
  expect(isSpike(40, [20, 30, 25, 20, 20, 30, 25])).toBe(false);
  expect(isSpike(10, [0, 0, 0, 0, 0, 0, 0])).toBe(false);
});

it('blends the hand-set order, limits one maker, and makes room for new games', () => {
  const list = ['a', 'b', 'c'].map((x) => cand(x));
  expect(arrange(list, new Map(), ['c', 'a'], 0, now)).toEqual(['c', 'b', 'a']);
  expect(arrange(list, new Map([['a', 5]]), ['c', 'a'], 500, now)[0]).toBe('a');

  const house = Array.from({ length: 12 }, (_, i) => cand(`h${i}`));
  const mine = Array.from({ length: 5 }, (_, i) => cand(`m${i}`, 'm'));
  const scores = new Map(mine.map((g) => [g.slug, 9]));
  const top = arrange([...house, ...mine], scores, [], 100, now).slice(0, 10);
  expect(top.filter((x) => x.startsWith('m'))).toHaveLength(2);
  expect(arrange(mine, scores, [], 100, now)).toHaveLength(5);

  const fresh = ['n1', 'n2', 'n3'].map((x) => cand(x, null, now - DAY));
  const busy = new Map(house.map((g) => [g.slug, 9]));
  const a = arrange([...house, ...fresh], busy, [], 100, now);
  const b = arrange([...house, ...fresh], busy, [], 100, now + DAY);
  expect([a[3], a[8]].every((x) => x.startsWith('n'))).toBe(true);
  expect(a[3]).not.toBe(b[3]);
});

import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Actor, can, dailyAction, GUEST, TERMS_VERSION } from 'zolvery/platform';
import { addDays, type Game, platformDay } from 'zolvery/runtime';
import { cookieFrom, signInFrom } from '../auth/testing';
import { BUDGET } from '../core/config';
import moderation from '../moderation';
import tables from '../tables';
import { MATCHES } from './service';
import { arena } from './testing';

const daily = defineGame({
  name: 'Daily',
  daily: { attempts: 2 },
  setup: ({ random, content, daily }) => ({
    n: (content as number | null) ?? random.int(0, 1e9),
    daily,
    done: false,
  }),
  moves: {
    add(s) {
      s.n++;
    },
    stop(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
  boards: { today: { title: 'Today', period: 'day', score: (s) => s.n } },
});
const variant = (o: object): Game => defineGame({ ...daily, ...o } as any);
const games = {
  daily,
  other: variant({ daily: {} }),
  authored: variant({ daily: { content: 'authored' } }),
  both: variant({ daily: { optional: true } }),
  plain: variant({ daily: undefined }),
  slam: variant({
    daily: {},
    boards: {
      today: {
        title: 'Crowd',
        period: 'day',
        entry: () => 'A line',
        votes: { range: [1, 5], perPlayer: 2, tally: 'average', minimum: 1 },
      },
    },
  }),
  duel: variant({
    daily: undefined,
    seats: 2,
    turn: () => 0,
  }),
};

let a: Awaited<ReturnType<typeof arena>>;
const limits = { ...BUDGET.guests.daily };
beforeEach(async () => {
  a = await arena(games, ['ann'], [tables, moderation]);
});
afterEach(async () => {
  Object.assign(BUDGET.guests.daily, limits);
  await a.close();
});

const matches = () => a.app.services.get(MATCHES);
const open = async (who: string, game = 'daily', o = {}) =>
  (await a.as(who)('/matches', { game, ...o })).body;
const move = async (who: string, m: any, name = 'stop') =>
  (await a.as(who)(`/matches/${m.id}/moves`, { move: [name], seq: m.observation.seq })).body.match;
const seatOf = async (m: any) => (await matches().get(m.id))!.seats[0].player!;
const upgrade = async (who: string, code: string) => {
  const r = await signInFrom(a, code, a.cookies[who], '/play/daily');
  a.cookies[who] = r.cookie;
  return r.to;
};
const guests = async () =>
  (await a.app.store.get<{ n: number }>(
    'SELECT count(*) AS n FROM players WHERE guest IS NOT NULL',
  ))!.n;
const board = async (game = 'daily') => (await a.as(null)(`/games/${game}/boards/today`)).body;

it('opens only public daily matches to people without an account', () => {
  const g: Actor = { ...GUEST, id: 'g', guest: { until: 1 } };
  const me: Actor = { ...GUEST, id: 'me' };
  expect(dailyAction(me)).toBe('game.rank');
  for (const x of [GUEST, g]) {
    expect(dailyAction(x)).toBe('game.daily');
    expect(can(x, 'game.daily')).toBe(true);
    expect(can(x, 'game.daily', { hidden: true })).toBe(false);
    expect(can(x, 'game.daily', { private: true, invited: true })).toBe(false);
    expect(can(x, 'game.daily', { unlisted: true })).toBe(false);
  }
  expect(can({ ...g, hidden: true }, 'game.daily')).toBe(false);
});

it("gives visitors everyone's daily match and keeps it off the boards", async () => {
  const m = await a.visitor('v', 'daily');
  const theirs = await open('ann');
  expect(m).toMatchObject({ daily: true, ranked: false, guest: true });
  expect(theirs.guest).toBeUndefined();
  expect(m.observation.state).toEqual(theirs.observation.state);
  expect(m.observation.day).toBe(platformDay());
  const seed = (await matches().get(m.id))!.match!.seed;
  expect(seed).toBe((await matches().get(theirs.id))!.match!.seed);
  expect(JSON.stringify(m)).not.toContain(seed);

  const v = a.as('v');
  const moved = await move('v', m, 'add');
  expect((await open('v')).id).toBe(m.id);
  expect((await v(`/matches/${m.id}`)).body.observation.seq).toBe(1);
  expect((await v('/today')).body).toEqual({ daily: { status: 'open', rank: null } });
  const done = await move('v', moved);
  expect(done.status).toBe('finished');
  expect((await v('/games/daily/today')).body).toMatchObject({
    used: 1,
    match: { id: m.id, status: 'finished' },
  });
  expect((await open('v')).id).toBe(m.id);
  await a.play('v', 'daily', ['stop']);
  expect((await open('v', 'daily', { fresh: true })).today.used).toBe(2);
  expect((await board()).rows).toHaveLength(0);
  expect((await matches().stats('daily')).started).toBe(1);
  expect((await matches().daily('daily', platformDay()))[0].started).toBe(1);
});

it('keeps visitors apart and out of sight', async () => {
  const m = await a.visitor('v', 'daily');
  const other = await a.visitor('w', 'daily');
  expect(other.id).not.toBe(m.id);
  expect((await a.as('w')(`/matches/${m.id}`)).status).toBe(404);
  expect((await a.as(null)(`/matches/${m.id}`)).status).toBe(401);
  expect((await a.as(null)('/today')).body).toEqual({});
  const v = a.as('v');
  expect((await v('/session')).body.actor.id).toBeNull();
  expect((await v('/account')).status).toBe(401);
  expect((await v('/matches', { game: 'plain' })).status).toBe(401);
  expect((await v('/matches', { game: 'both', daily: false })).status).toBe(401);
  const id = await seatOf(m);
  expect((await a.as(null)(`/players/${id}`)).status).toBe(404);
  await move('v', m);
  expect((await a.as(null)(`/players/${id}/matches`)).body.played).toBe(0);
});

it("serves only today's authored content", async () => {
  const g = (await a.app.catalog.get('authored'))!;
  await matches().content.set(g, addDays(platformDay(), 1), 222);
  expect((await a.as(null)('/matches', { game: 'authored' })).status).toBe(404);
  expect(await guests()).toBe(0);
  await matches().content.set(g, platformDay(), 111);
  const m = await a.visitor('v', 'authored');
  expect(m.observation.state.n).toBe(111);
  const asked = await open('v', 'authored', { day: addDays(platformDay(), 1) });
  expect(asked.id).toBe(m.id);
  expect((await a.as('v')('/games/authored/content')).status).toBe(401);
});

it('carries results into a new account, unranked', async () => {
  const m = await move('v', await a.visitor('v', 'daily'));
  await open('v', 'daily', { fresh: true });
  const idle = await open('v', 'other');
  const id = await seatOf(m);
  expect(await upgrade('v', 'new')).toContain('/welcome');
  const v = a.as('v');
  const { actor } = (await v('/session')).body;
  expect(actor).toMatchObject({ id, terms: { version: TERMS_VERSION } });
  expect(actor.guest).toBeUndefined();
  expect(actor.name).not.toBe('Guest');

  await v('/account/terms', { version: TERMS_VERSION });
  const back = await open('v');
  expect(back).toMatchObject({ id: m.id, guest: true, ranked: false });
  expect(back.today.used).toBe(1);
  expect((await v(`/players/${id}/matches`)).body.played).toBe(0);
  expect((await v(`/players/${id}/matches?casual=1`)).body.matches[0]).toMatchObject({
    id: m.id,
    daily: true,
    ranked: false,
  });

  const next = await a.play('v', 'daily', ['stop']);
  expect(next.ranked).toBe(true);
  expect((await board()).rows).toHaveLength(1);
  // A match nobody moved in gives way to a ranked one.
  const fresh = await open('v', 'other');
  expect(fresh.id).not.toBe(idle.id);
  expect(fresh).toMatchObject({ ranked: true, today: { used: 1 } });
});

it('lets a new account finish a match begun as a visitor', async () => {
  const m = await move('v', await a.visitor('v', 'daily'), 'add');
  await upgrade('v', 'new');
  await a.as('v')('/account/terms', { version: TERMS_VERSION });
  expect((await open('v')).id).toBe(m.id);
  expect((await move('v', m)).status).toBe('finished');
  expect((await board()).rows).toHaveLength(0);
});

it('carries a private entry into the vote once its author has an account', async () => {
  const sheet = async (who: string) => (await a.as(who)('/games/slam/boards/today/entries')).body;
  const m = await move('v', await a.visitor('v', 'slam'));
  await upgrade('v', 'new');
  // Publishing waits for the terms.
  expect((await a.as('v')('/matches', { game: 'slam' })).status).toBe(403);
  expect((await sheet('v')).own).toBeNull();
  await a.as('v')('/account/terms', { version: TERMS_VERSION });
  const back = await open('v', 'slam');
  expect(back).toMatchObject({ id: m.id, status: 'finished', ranked: true, today: { used: 1 } });
  expect(back.guest).toBeUndefined();
  expect((await sheet('v')).own).toBe('A line');
  expect((await open('v', 'slam')).id).toBe(m.id);
});

it('ranks an entry begun as a guest and finished in an existing account', async () => {
  const m = await move('v', await a.visitor('v', 'slam'), 'add');
  await upgrade('v', 'ann');
  const back = await open('v', 'slam');
  expect(back).toMatchObject({ id: m.id, status: 'open', ranked: true });
  await move('v', back);
  expect((await a.as('ann')('/games/slam/boards/today/entries')).body.own).toBe('A line');
});

it('moves results to an existing account on days it has not played', async () => {
  const mine = await open('ann');
  const lost = await move('v', await a.visitor('v', 'daily'));
  const kept = await a.play('v', 'other', ['stop']);
  await open('v', 'both');
  expect(await upgrade('v', 'ann')).toBe('/play/daily');
  expect(await guests()).toBe(0);
  expect((await open('v')).id).toBe(mine.id);
  expect(await matches().get(lost.id)).toBeNull();
  expect(await open('v', 'other')).toMatchObject({ id: kept.id, guest: true, ranked: false });
  expect((await open('v', 'both')).ranked).toBe(true);
  const h = (await a.as('v')(`/players/${a.ids.ann}/matches?casual=1`)).body;
  expect(h.matches.map((x: any) => x.id)).toEqual([kept.id]);
});

it('keeps results when a visitor joins a table as a guest', async () => {
  const m = await move('v', await a.visitor('v', 'daily'));
  const t = (await a.as('ann')('/tables', { game: 'duel' })).body;
  const res = await fetch(`${a.url}/api/tables/${t.id}/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: a.cookies.v },
    body: JSON.stringify({ name: 'Gus', terms: TERMS_VERSION }),
  });
  expect(res.status).toBe(200);
  a.cookies.v = cookieFrom(res, 'session')!;
  expect(await guests()).toBe(1);
  expect((await open('v')).id).toBe(m.id);
  const next = await a.play('v', 'other', ['stop']);
  expect(next).toMatchObject({ guest: true, ranked: false });
  expect((await a.as('v')('/matches', { game: 'plain' })).status).toBe(403);
  // Only the table's match counts against a guest's limit there.
  expect((await matches().count(await seatOf(next), 0)).all).toBe(1);
});

it('bounds what guests start', async () => {
  BUDGET.guests.daily.each = 2;
  await a.visitor('v', 'daily');
  await open('v', 'other');
  expect((await open('v')).status).toBe('open');
  expect(await a.as('v')('/matches', { game: 'both' })).toMatchObject({
    status: 429,
    body: { code: 'limit' },
  });
  BUDGET.guests.daily.visitors = 1;
  expect(await a.as(null)('/matches', { game: 'daily' })).toMatchObject({
    status: 429,
    body: { code: 'limit' },
  });
  expect((await open('ann')).ranked).toBe(true);
});

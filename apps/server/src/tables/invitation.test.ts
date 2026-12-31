import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Table, type TableBrief, TERMS_VERSION } from 'zolvery/platform';
import { cookieFrom } from '../auth/testing';
import { MATCH_LIMITS } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { wordsFor } from '../notifications/alerts';
import tables from '.';
import { TABLES, type TableEvent } from './events';
import { atTable, rally } from './testing';
import { details, headline } from './words';

const group = defineGame({ ...rally, seats: [2, 4] } as any);
const second = defineGame({ ...rally, setup: () => ({ n: [0, 0], turn: 1, secret: 's' }) } as any);
const ranked = defineGame({
  ...rally,
  boards: {
    wins: { title: 'Wins', keep: 'sum', when: (_: unknown, f: any) => f.won, score: () => 1 },
  },
} as any);

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
beforeEach(async () => {
  a = await arena({ rally, group, second, ranked }, ['ann', 'bob', 'cy'], [tables, moderation]);
  t = atTable(a);
});
afterEach(async () => {
  vi.useRealTimers();
  await a.close();
});
const invite = (o: object = {}, who = 'ann') => t.open(who, { players: 2, ...o });
const brief = async (x: Table): Promise<TableBrief> =>
  (await a.as(null)(`/tables/${x.id}/brief`)).body;

it('lets the host move first and seats whoever accepts', async () => {
  const heard: TableEvent[] = [];
  a.app.services.get(TABLES).on((e) => void heard.push(e));
  const x = await invite();
  expect(x).toMatchObject({ status: 'playing', left: [], invitation: { players: 2, open: [1] } });
  expect((await invite()).id).toBe(x.id);
  expect((await a.as('ann')('/tables')).body[0]).toMatchObject({ myTurn: true, others: [] });

  const moved = await t.move('ann', x);
  expect(moved.claim).toBeNull();
  const b = await brief(x);
  expect(b).toMatchObject({ status: 'playing', free: 1 });
  expect(b.match!.seats[1]).toMatchObject({ player: null, open: true });
  expect(headline(b)).toBe('Ann invited you to play Rally');
  expect(details(b)).toBe('Ann made the first move. Accept to play yours.');

  const seen = await t.see('bob', x);
  expect(seen.match!.observation.me).toBeNull();
  expect(JSON.stringify(seen)).not.toContain('hidden-hand');
  expect(
    (await a.as('bob')(`/matches/${x.match!.id}/moves`, { move: ['go'], seq: 1 })).status,
  ).toBe(404);

  const on: Table = (await t.act('bob', x, 'join')).body;
  expect(on.invitation).toBeUndefined();
  expect(on.match!.id).toBe(x.match!.id);
  expect(on.match!.observation).toMatchObject({ me: 1, seq: 1, turn: [1] });
  expect(on.match!.observation.seats[1].name).toBe('Bob');
  expect((await t.act('cy', x, 'join')).status).toBe(409);
  await t.move('bob', x);
  await vi.waitFor(() => expect(heard).toHaveLength(3));
  expect(heard.map((e) => e.kind)).toEqual(['joined', 'started', 'turn']);
  const news = { kind: 'started', table: x.id, to: a.ids.ann, by: a.ids.bob, match: x.match!.id };
  expect(wordsFor(news as any, heard[1].table)?.title).toBe('Bob joined your Rally game');
});

it('waits where the host has no first move or the game is ranked', async () => {
  for (const o of [{ game: 'second' }, { game: 'ranked', casual: false }]) {
    const x = await invite(o);
    expect(x).toMatchObject({ status: 'waiting', match: null, invitation: { players: 2 } });
    expect((await t.act('bob', x, 'join')).body.status).toBe('playing');
  }
});

it('starts a group once everyone asked for has joined', async () => {
  const ask = (o: object) => a.as('ann')('/tables', { game: 'group', pace: 'unhurried', ...o });
  expect((await ask({ players: 5 })).status).toBe(400);
  expect((await ask({ players: 1 })).status).toBe(400);
  expect((await ask({ players: 3, pace: 'live' })).status).toBe(400);
  const x = await invite({ game: 'group', players: 3 });
  expect(x.status).toBe('waiting');
  expect((await brief(x)).free).toBe(2);
  expect((await t.act('bob', x, 'join')).body.status).toBe('waiting');
  expect((await t.act('cy', x, 'join')).body.match.observation.seats).toHaveLength(3);
});

it('starts when the host asks for only those already there', async () => {
  const x = await invite({ game: 'group', players: 4 });
  await t.act('bob', x, 'join');
  await t.act('cy', x, 'join');
  expect((await t.act('ann', x, 'setup', { players: 2 })).status).toBe(409);
  expect((await t.act('ann', x, 'setup', { players: 3 })).body.status).toBe('playing');
});

it('turns a live table into an invitation', async () => {
  const x = await t.open('ann', { pace: 'live' });
  expect(x.invitation).toBeUndefined();
  const y = (await t.act('ann', x, 'setup', { pace: 'unhurried', players: 2 })).body;
  expect(y.invitation).toEqual({ players: 2, open: [1] });
});

it('refuses a move that would end the game before anyone accepts', async () => {
  const x = await invite();
  for (let i = 0; i < 11; i++) await t.move('ann', x, 'again');
  const r = await a.as('ann')(`/matches/${x.match!.id}/moves`, { move: ['again'], seq: 11 });
  expect(r.body).toMatchObject({ ok: false, reason: 'Wait for someone to join first' });
});

it('takes back an invitation, and keeps one whose match lapsed', async () => {
  const x = await invite();
  expect((await t.act('ann', x, 'leave')).status).toBe(200);
  expect((await a.as('ann')(`/tables/${x.id}`)).status).toBe(404);

  const y = await invite();
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + MATCH_LIMITS.idleMs - 5000 });
  await t.act('ann', y, 'forfeit', { match: y.match!.id });
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10_000 });
  expect(await t.see('ann', y)).toMatchObject({ status: 'waiting', match: null });
  expect((await t.act('bob', y, 'join')).body.status).toBe('playing');
});

it('carries invitations between people who played before', async () => {
  const first = await t.started();
  await t.act('ann', first, 'forfeit', { match: first.match!.id });
  const x = await invite();
  expect((await t.act('ann', x, 'invite', { player: a.ids.bob })).status).toBe(200);
  expect((await a.as('bob')('/table-invites')).body).toMatchObject([{ table: x.id }]);
  await t.act('bob', x, 'join');
  expect((await a.as('bob')('/table-invites')).body).toEqual([]);
});

it('works between guests', async () => {
  const post = (path: string, o: object) =>
    fetch(`${a.url}/api${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ terms: TERMS_VERSION, ...o }),
    });
  const made = await post('/tables/guest', { name: 'Gus', game: 'rally', players: 2 });
  const x: Table = await made.json();
  a.cookies.gus = cookieFrom(made, 'session')!;
  await t.move('gus', x);
  const on: Table = await (await post(`/tables/${x.id}/guest`, { name: 'Ivy' })).json();
  expect(on.match!.observation).toMatchObject({ me: 1, turn: [1] });
});

it('keeps a finished game over when the other player is deleted', async () => {
  const x = await invite();
  await t.act('bob', x, 'join');
  await t.act('ann', x, 'forfeit', { match: x.match!.id });
  await a.remove('bob');
  const left = await t.see('ann', x);
  expect(left.status).toBe('over');
  expect(left.invitation).toBeUndefined();
});

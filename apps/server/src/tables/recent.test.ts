import type { IncomingMessage } from 'node:http';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Actor, GUEST, type Table } from 'zolvery/platform';
import { PLAYERS } from '../core/app';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '.';
import { TABLES, type Tables } from './events';
import { atTable, rally } from './testing';

const ranked = defineGame({
  ...rally,
  settings: { big: { type: 'toggle', label: 'Big', default: false } },
  boards: { wins: { title: 'Wins', keep: 'sum', score: () => 1 } },
} as any);

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
let service: Tables;
let ann: Actor;
let bob: Actor;
const req = { headers: {}, socket: {} } as IncomingMessage;
const actor = async (who: string) => (await a.app.services.get(PLAYERS).get(a.ids[who]))!;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  a = await arena({ rally, ranked }, ['ann', 'bob', 'cy'], [tables, moderation]);
  t = atTable(a);
  service = a.app.services.get(TABLES);
  [ann, bob] = [await actor('ann'), await actor('bob')];
});
afterEach(async () => {
  vi.useRealTimers();
  await a.close();
});
const tick = () => vi.setSystemTime(Date.now() + 1000);
const recent = (who = ann, endedSince = 0, limit = 10) =>
  service.recent(who, { endedSince, limit });
const ids = async (who = ann, since = 0, limit = 10) =>
  (await recent(who, since, limit)).map((r) => r.brief.id);
const end = (x: Table, who = 'bob') => t.act(who, x, 'forfeit', { match: x.match!.id });

it('lists unhurried matches by their last move, finished ones too', async () => {
  const one = await t.started();
  tick();
  const two = await t.started({ game: 'ranked', casual: false });
  await t.started({ pace: 'live', direct: false });
  await t.open();
  expect(await ids()).toEqual([two.id, one.id]);
  expect((await recent())[0]).toMatchObject({ ranked: true, ended: null, rematch: false });
  tick();
  await t.move('ann', one);
  expect(await ids()).toEqual([one.id, two.id]);
  expect(await ids(ann, 0, 1)).toEqual([one.id]);
  tick();
  await end(two);
  const [done] = await recent();
  expect(done).toMatchObject({ ended: Date.now(), rematch: true, game: { slug: 'ranked' } });
  expect(done.brief.match).toMatchObject({ id: two.match!.id, winners: [0] });
  expect(await ids(ann, Date.now() + 1)).toEqual([one.id]);
  expect(await ids(await actor('cy'))).toEqual([]);
  expect(await ids(GUEST)).toEqual([]);
  await a.app.services.get(MATCHES).close(one.match!.id);
  expect(await ids()).toEqual([two.id]);
  a.unpublish('ranked');
  expect(await ids()).toEqual([]);
});

it('leaves out matches with someone either side blocked', async () => {
  const x = await t.started();
  await end(x);
  await a.as('bob')(`/blocks/${a.ids.ann}`, { blocked: true });
  expect(await ids(ann)).toEqual([]);
  expect(await ids(bob)).toEqual([]);
});

it('asks for a rematch once, after the match shown', async () => {
  const x = await t.started();
  const id = x.match!.id;
  await service.rematch(ann, req, x.id, id);
  expect((await t.see('ann', x)).players.some((p) => p.ready)).toBe(false);
  await end(x);
  await service.rematch(ann, req, x.id, 'another');
  expect((await recent())[0].rematch).toBe(true);
  await service.rematch(ann, req, x.id, id);
  await service.rematch(ann, req, x.id, id);
  expect((await recent())[0].rematch).toBe(false);
  await service.rematch(bob, req, x.id, id);
  const next = await t.see('ann', x);
  expect(next.status).toBe('playing');
  expect(next.match!.id).not.toBe(id);
  await end(next);
  await service.rematch(ann, req, x.id, id);
  expect((await t.see('ann', x)).players.some((p) => p.ready)).toBe(false);
  await t.act('bob', x, 'leave');
  expect((await recent())[0].rematch).toBe(false);
});

it('offers no rematch once the table changed kind or settings', async () => {
  const x = await t.started({ game: 'ranked' });
  await end(x);
  await t.act('ann', x, 'setup', { casual: false });
  expect((await recent(bob))[0]).toMatchObject({ ranked: false, rematch: false });
  await service.rematch(bob, req, x.id, x.match!.id);
  expect((await t.see('bob', x)).players.some((p) => p.ready)).toBe(false);
  await t.act('ann', x, 'setup', { casual: true });
  expect((await recent(bob))[0].rematch).toBe(true);
  await t.act('ann', x, 'settings', { settings: { big: true } });
  expect((await recent(bob))[0].rematch).toBe(false);
});

it('checks and limits rematches as the route does', async () => {
  const x = await t.started();
  const id = x.match!.id;
  await end(x);
  const due = { ...ann, terms: {} as Actor['terms'] };
  expect((await recent(due))[0].rematch).toBe(false);
  await expect(service.rematch(due, req, x.id, id)).rejects.toMatchObject({ code: 'terms' });
  await expect(service.rematch(GUEST, req, x.id, id)).rejects.toMatchObject({ status: 401 });
  await expect(service.rematch(ann, req, 'nope', id)).rejects.toMatchObject({ status: 404 });
  await expect(service.rematch(await actor('cy'), req, x.id, id)).rejects.toMatchObject({
    status: 403,
  });
  for (let i = 0; i < 89; i++) await service.rematch(ann, req, x.id, 'another');
  await expect(service.rematch(ann, req, x.id, id)).rejects.toMatchObject({ status: 429 });
  expect((await t.act('ann', x, 'rematch')).status).toBe(429);
});

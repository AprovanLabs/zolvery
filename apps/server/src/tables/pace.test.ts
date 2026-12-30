import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { GUEST, type TableBrief } from 'zolvery/platform';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '.';
import { TABLES, type TableEvent } from './events';
import { INVITE_LIMITS } from './invites';
import { TABLE_LIMITS } from './service';
import { atTable, rally } from './testing';

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
const trio = defineGame({ ...rally, seats: [2, 3] } as any);
beforeEach(async () => {
  a = await arena({ rally, trio }, ['ann', 'bob', 'cy'], [tables, moderation]);
  t = atTable(a);
});
afterEach(async () => {
  vi.useRealTimers();
  await a.close();
});
const later = (ms: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms + 1000 });
const brief = async (who: string | null, id: string): Promise<TableBrief> =>
  (await a.as(who)(`/tables/${id}/brief`)).body;

it('gives each turn days and stays on the server', async () => {
  expect((await a.as('ann')('/tables', { game: 'rally', pace: 'slow' })).status).toBe(400);
  const on = await t.started({ direct: true });
  expect(on).toMatchObject({ status: 'playing', pace: 'unhurried', direct: false });
  expect((await a.as('ann')('/tables')).body[0].pace).toBe('unhurried');
  const o = { match: on.match!.id };
  later(TABLE_LIMITS.idleMs);
  expect((await t.act('bob', on, 'claim', o)).status).toBe(409);
  later(TABLE_LIMITS.unhurried.claimMs);
  expect((await t.act('bob', on, 'claim', o)).body.status).toBe('over');
});

it('keeps waiting tables and invitations for days', async () => {
  const first = await t.started();
  await t.act('ann', first, 'forfeit', { match: first.match!.id });
  const next = await t.open();
  await t.act('ann', next, 'invite', { player: a.ids.bob });
  later(TABLE_LIMITS.idleMs + INVITE_LIMITS.keepMs);
  expect((await a.as('bob')('/table-invites')).body).toMatchObject([
    { table: next.id, pace: 'unhurried' },
  ]);
  expect((await t.see('bob', next)).invitedBy).toBe('Ann');
  later(TABLE_LIMITS.unhurried.idleMs);
  expect((await a.as('ann')(`/tables/${next.id}`)).status).toBe(404);
});

it('changes pace between matches and keeps the choice of direct play', async () => {
  const x = await t.open('ann', { game: 'trio', pace: 'live' });
  expect(x.pace).toBeUndefined();
  expect(x.direct).toBe(true);
  const slow = (await t.act('ann', x, 'setup', { pace: 'unhurried' })).body;
  expect(slow).toMatchObject({ pace: 'unhurried', direct: false });
  expect((await t.act('ann', x, 'setup', { direct: true })).status).toBe(409);
  await t.act('ann', x, 'setup', { bots: null });
  expect((await t.act('ann', x, 'setup', { pace: 'live' })).body.direct).toBe(true);
  await t.act('bob', x, 'join');
  expect((await t.act('ann', x, 'setup', { pace: 'unhurried' })).body.pace).toBe('unhurried');
  expect((await t.act('ann', x, 'setup', { pace: 'live' })).status).toBe(409);
});

it('counts unhurried tables apart from live ones', async () => {
  const most = TABLE_LIMITS.unhurried.perPlayer;
  TABLE_LIMITS.unhurried.perPlayer = 1;
  try {
    await t.open();
    expect((await a.as('ann')('/tables', { game: 'trio', pace: 'unhurried' })).status).toBe(409);
    const live = await t.open('ann', { game: 'trio', pace: 'live' });
    expect((await t.act('ann', live, 'setup', { pace: 'unhurried' })).status).toBe(409);
  } finally {
    TABLE_LIMITS.unhurried.perPlayer = most;
  }
});

it('briefs anyone who may watch, without game state', async () => {
  const x = await t.open();
  expect(await brief(null, x.id)).toMatchObject({
    title: 'Rally',
    pace: 'unhurried',
    status: 'waiting',
    host: { id: a.ids.ann, name: 'Ann' },
    free: 1,
    match: null,
  });
  await t.act('bob', x, 'join');
  expect((await t.see('ann', x)).mover).toBeUndefined();
  expect((await t.move('ann', x)).mover).toBe(0);
  const b = await brief('bob', x.id);
  expect(b.match).toMatchObject({ seq: 1, turn: [1], mover: 0, winners: null });
  expect(JSON.stringify(b)).not.toContain('hidden-hand');
  await t.act('bob', x, 'forfeit', { match: b.match!.id });
  expect((await brief(null, x.id)).match).toMatchObject({ winners: [0], forfeit: 1, turn: [] });

  await a.as('cy')(`/blocks/${a.ids.ann}`, { blocked: true });
  expect((await a.as('cy')(`/tables/${x.id}/brief`)).status).toBe(403);
  expect((await a.as(null)('/tables/nope/brief')).status).toBe(404);
  expect(await a.app.services.get(TABLES).brief(GUEST, 'nope')).toBeNull();
});

it('tells other features what happens', async () => {
  const heard: TableEvent[] = [];
  const service = a.app.services.get(TABLES);
  service.on((e) => void heard.push(e));
  const { ann, bob } = a.ids;
  const x = await t.started();
  await t.move('ann', x, 'again');
  await t.move('ann', x);
  await t.act('bob', x, 'forfeit', { match: x.match!.id });
  await t.act('ann', x, 'rematch', {});
  await t.act('bob', x, 'rematch', {});
  const y = await t.open('ann', { game: 'trio' });
  await t.act('ann', y, 'invite', { player: bob });
  await vi.waitFor(() => expect(heard).toHaveLength(7));
  expect(heard.map(({ table: _, ...e }) => e)).toEqual([
    { kind: 'joined', player: bob },
    { kind: 'started', by: bob },
    { kind: 'turn', players: [bob] },
    { kind: 'over', by: bob },
    { kind: 'rematch', player: ann },
    { kind: 'started', by: bob },
    { kind: 'invited', player: bob, from: ann },
  ]);
  expect(heard[2].table.match).toMatchObject({ seq: 2, mover: 0 });
  expect(service.here(x.id, ann)).toBe(false);
});

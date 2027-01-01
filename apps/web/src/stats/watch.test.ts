import { expect, it } from 'vitest';
import { type Activity, type GameDetail, GUEST } from 'zolvery/platform';
import { ExecError, type MatchHost } from 'zolvery/runtime';
import { watchGame } from './watch';

const game = { slug: 'g', version: 'v1', ownerId: 'me' } as GameDetail;

function fake() {
  const log: { seat: number }[] = [];
  let seen: any = { seq: 0, result: null, seats: [{ local: true }, { local: false }] };
  let hear = () => {};
  const host = {
    log,
    get: () => seen,
    subscribe: (l: () => void) => {
      hear = l;
      return () => {};
    },
  } as unknown as MatchHost;
  const step = (seat: number, end = false) => {
    log.push({ seat });
    seen = { ...seen, seq: log.length, result: end ? {} : null };
    hear();
  };
  return { host, step };
}

it('counts a practice play from the first move', () => {
  const got: Activity[] = [];
  const { host, step } = fake();
  watchGame(game, 'local', (a) => got.push(a))!.open!(host);
  step(1);
  expect(got).toEqual([]);
  step(0);
  step(0, true);
  expect(got.map((a) => a.kind)).toEqual(['start', 'finish']);
});

it('counts daily matches only for players without an account', () => {
  const got: Activity[] = [];
  const one = fake();
  watchGame(game, 'daily', (a) => got.push(a), { ...GUEST, id: 'ann' })!.open!(one.host);
  one.step(0, true);
  expect(got).toEqual([]);
  const two = fake();
  watchGame(game, 'daily', (a) => got.push(a), GUEST)!.open!(two.host);
  two.step(0, true);
  expect(got.map((a) => a.kind)).toEqual(['start', 'finish']);
});

it('reports one real failure per match', () => {
  const got: Activity[] = [];
  const w = watchGame(game, 'ranked', (a) => got.push(a))!;
  const host = { live: { version: 'v0' } } as unknown as MatchHost;
  w.fail!('rules', new Error('server knows'), host);
  w.fail!('view', new Error('The frame took too long to start'), host);
  w.fail!('view', new Error('boom'), host);
  w.fail!('view', new Error('again'), host);
  watchGame(game, 'local', (a) => got.push(a))!.fail!('rules', new ExecError('engine', 'x'), null);
  expect(got).toEqual([{ kind: 'error', source: 'view', message: 'boom', version: 'v0' }]);
  expect(watchGame({ ...game, ownerId: null }, 'local')).toBeNull();
});

it('counts a real-time practice run from its start', async () => {
  const got: Activity[] = [];
  const { host } = fake();
  const calls: unknown[] = [];
  const run = {
    begin: async () => void calls.push('begin'),
    finish: async (tape: unknown) => {
      calls.push(tape);
      return { ok: true as const };
    },
  };
  host.run = run;
  const off = watchGame(game, 'local', (a) => got.push(a))!.open!(host)!;
  await host.run.begin();
  await host.run.begin();
  await host.run.finish({ steps: 1, inputs: [] });
  expect(got).toEqual([{ kind: 'start' }]);
  expect(calls).toEqual(['begin', 'begin', { steps: 1, inputs: [] }]);
  off();
  expect(host.run).toBe(run);
});

it('reports signed-in play of first-party games, resumed matches included', () => {
  const got: Activity[] = [];
  const me = { id: 'p', name: 'P', maker: false, moderator: false };
  const house = { ...game, ownerId: null };
  const { host, step } = fake();
  step(0);
  const w = watchGame(house, 'local', (a) => got.push(a), me)!;
  w.open!(host);
  w.fail!('view', new Error('boom'), host);
  step(0, true);
  expect(got.map((a) => a.kind)).toEqual(['resume', 'finish']);
  expect(watchGame(house, 'ranked', () => {}, me)).toBeNull();
  expect(watchGame(house, 'local', () => {}, { ...me, guest: { until: 1 } })).toBeNull();
});

import { afterEach, expect, it, vi } from 'vitest';
import { collector } from 'zolvery/telemetry/testing';
import { api } from '../app/api';
import { pacing, timedMoves } from '../app/progress';
import { measure, W } from './measure';

const config = {
  token: 'phc_x',
  host: 'https://ph.test',
  consent: 'ask' as const,
  replay: 0,
  telemetry: { sample: 0.5, flags: ['zolvery-voice', 'zolvery-friends'] },
};
const known = { origin: 'https://z.test', game: () => true, topic: () => true };

const made: { stop(): void }[] = [];
function make(path = { now: '/' }, take = () => true) {
  const to = collector();
  const m = measure(config, known, 'b1', { to, take, random: () => 0.1, path: () => path.now })!;
  made.push(m);
  return { m, to, path };
}
afterEach(() => {
  for (const m of made.splice(0)) m.stop();
  vi.unstubAllGlobals();
});

it('measures only sampled visits', () => {
  expect(measure(config, known, 'b1', { random: () => 0.6 })).toBeNull();
  expect(pacing()).toBeNull();
});

it('sends totals with fixed labels and no identifiers', async () => {
  const { m, to } = make();
  vi.stubGlobal('fetch', async (u: string) =>
    Response.json({}, { status: u.includes('bad') ? 500 : 200 }),
  );
  m.page('/play/chess');
  m.page('/invite/tokensecret');
  await api('/tables/t1/join', {});
  await api('/games/bad').catch(() => {});
  await api('/mystery/x');
  await api('/widgets/chess', {});
  await api('/games/chess/activity', {});
  vi.stubGlobal('fetch', () => Promise.reject(new Error('down')));
  await api('/friends').catch(() => {});

  m.play({ mode: 'daily', open: true, since: performance.now() });
  pacing()!.shown();
  pacing()!.shown();
  m.play({ mode: 'daily', event: 'start' });
  const call = timedMoves(() => ({ ok: true }));
  await call('match', 'move', {});
  m.play({ mode: 'daily', closed: true });
  await call('match', 'move', {});
  m.fail('view');
  await m.flush();

  const got = to.read();
  expect(got.points[0].resource).toMatchObject({
    'service.name': 'zolvery-web',
    'service.version': 'b1',
    'zolvery.flags': 'zolvery-friends,zolvery-voice',
  });
  expect(got.sum(W.visits.name)).toBe(1);
  expect(got.sum(W.pages.name, { route: '/play/:slug' })).toBe(1);
  expect(got.sum(W.pages.name, { route: '/invite/:token' })).toBe(1);
  expect(got.sum(W.actions.name, { area: 'tables' })).toBe(1);
  expect(got.sum(W.request.name)).toBe(3);
  expect(got.sum(W.request.name, { area: 'other' })).toBe(1);
  expect(got.sum(W.failed.name, { area: 'games', outcome: 'failed' })).toBe(1);
  expect(got.sum(W.failed.name, { area: 'friends', outcome: 'unreachable' })).toBe(1);
  expect(got.sum(W.open.name, { mode: 'daily' })).toBe(1);
  expect(got.sum(W.move.name, { mode: 'daily' })).toBe(1);
  expect(got.sum(W.plays.name, { mode: 'daily', event: 'start' })).toBe(1);
  expect(got.sum(W.errors.name, { source: 'view' })).toBe(1);
  expect(got.spans).toEqual([]);
  expect(got.logs).toEqual([]);
  for (const word of ['chess', 'tokensecret', 't1', 'mystery'])
    expect(got.text).not.toContain(word);
});

it('drops what it holds when stopped and honors the daily cap', async () => {
  const { m, to, path } = make();
  path.now = '/widget/pick';
  m.fail('page');
  path.now = '/';
  m.stop();
  expect(pacing()).toBeNull();
  m.fail('page');
  await m.flush();
  m.resume();
  await m.flush();
  expect(to.batches).toEqual([]);

  const capped = make(path, () => false);
  await capped.m.flush();
  expect(capped.to.batches).toEqual([]);
});

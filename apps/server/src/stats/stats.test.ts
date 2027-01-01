import { afterEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { rewrite } from '../auth/testing';
import { arena } from '../matches/testing';
import { fakePublishing } from '../publish/testing';
import stats, { CLIENT_FAULTS } from '.';

const game = defineGame({
  name: 'Boom',
  setup: () => ({ done: false }),
  moves: {
    win(s) {
      s.done = true;
    },
    boom() {
      throw new Error('Kaboom');
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
  boards: { best: { title: 'Best', score: () => 1 } },
});

let s: Awaited<ReturnType<typeof arena>>;
afterEach(() => s.close());

it('counts plays and errors for the maker', async () => {
  const pub = fakePublishing();
  s = await arena({ boom: game }, ['ann'], [pub.feature, stats]);
  const { version } = (await s.app.catalog.get('boom'))!;
  pub.add('d1', s.ids.maker, { slug: 'boom' });
  pub.releases.set(version, { slug: 'boom', number: 1 });

  await s.play('ann', 'boom', ['win']);
  const m = await s.play('ann', 'boom');
  expect((await s.as('ann')(`/matches/${m.id}/moves`, { move: ['boom'], seq: 0 })).status).toBe(
    422,
  );

  const guest = (a: object) => s.as(null)('/games/boom/activity', a);
  await guest({ kind: 'start' });
  await guest({ kind: 'start' });
  await guest({ kind: 'finish' });
  await guest({ kind: 'error', source: 'view', message: 'Oops\nthere', version });
  await guest({ kind: 'error', source: 'view', message: 'Forged', version: 'other' });
  expect((await guest({ kind: 'nope' })).status).toBe(400);
  expect((await guest({ kind: 'error' })).status).toBe(400);

  const total = { plays: 4, finished: 2, errors: 2 };
  expect((await s.as('maker')('/stats')).body).toEqual({ d1: total });
  const d = (await s.as('maker')('/stats/d1')).body;
  expect(d).toMatchObject({
    ...total,
    ranked: { plays: 2, finished: 1, players: 1 },
    practice: { plays: 2, finished: 1 },
  });
  expect(d.days).toHaveLength(14);
  expect(d.days[13]).toMatchObject(total);
  expect(d.recent).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ source: 'rules', message: expect.stringContaining('Kaboom') }),
      expect.objectContaining({ source: 'view', message: 'Oops there', version: 1 }),
    ]),
  );

  expect((await s.as('ann')('/stats/d1')).status).toBe(403);
  await rewrite(s, 'UPDATE players SET maker = 1 WHERE id = ?', s.ids.ann);
  expect((await s.as('ann')('/stats/d1')).status).toBe(404);

  await pub.retire('boom');
  expect(await s.app.store.all('SELECT 1 FROM stats_errors')).toEqual([]);
});

it('counts a repeated error and keeps the 20 most recent', async () => {
  const pub = fakePublishing();
  s = await arena({ boom: game }, [], [pub.feature, stats]);
  const { version } = (await s.app.catalog.get('boom'))!;
  pub.add('d1', s.ids.maker, { slug: 'boom' });
  pub.releases.set(version, { slug: 'boom', number: 1 });
  for (let i = 0; i < 20; i++)
    await s.app.store.run(
      "INSERT INTO stats_errors (game, source, message, count, last, version) VALUES ('boom', ?, ?, 1, ?, 1)",
      i % 2 ? 'rules' : 'view',
      `old ${i >> 1}`,
      i,
    );
  const send = () =>
    s.as(null)('/games/boom/activity', { kind: 'error', source: 'view', message: 'new', version });
  await send();
  await send();
  const { recent } = (await s.as('maker')('/stats/d1')).body;
  expect(recent).toHaveLength(20);
  expect(recent[0]).toEqual({
    message: 'new',
    source: 'view',
    count: 2,
    lastAt: expect.any(Number),
    version: 1,
  });
  expect(recent[19]).toMatchObject({ message: 'old 0', source: 'rules', lastAt: 1 });
});

it('limits errors from one address', async () => {
  const pub = fakePublishing();
  s = await arena({ boom: game }, [], [pub.feature, stats], undefined, true);
  const { version } = (await s.app.catalog.get('boom'))!;
  pub.releases.set(version, { slug: 'boom', number: 1 });
  let ip = '192.0.2.1';
  s.app.clientIp = () => ip;
  const send = async () =>
    (
      await s.as(null)('/games/boom/activity', {
        kind: 'error',
        source: 'view',
        message: 'x',
        version,
      })
    ).status;
  for (let i = 0; i < CLIENT_FAULTS; i++) expect(await send()).toBe(200);
  expect(await send()).toBe(429);
  ip = '192.0.2.2';
  expect(await send()).toBe(200);
});

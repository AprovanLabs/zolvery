import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Archive, DEFAULT_PLANS, grantedBy } from 'zolvery/platform';
import { addDays, periodEnd, platformDay } from 'zolvery/runtime';
import archive, { ARCHIVE } from '../archive';
import { billing as billingOf, PLAYERS } from '../core/app';
import { arena } from '../matches/testing';
import { BILLING_ON, billing, flags, subscribe } from './testing';

const game = defineGame({
  name: 'Daily',
  daily: { optional: true, content: ({ random }) => random.int(0, 100) },
  setup: () => ({ done: false }),
  moves: {
    stop(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
});

let a: Awaited<ReturnType<typeof arena>>;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(periodEnd('day')! - 3600_000);
  a = await arena({ g: game }, ['ann'], [archive, flags, billing], BILLING_ON);
});
afterEach(async () => {
  vi.useRealTimers();
  await a.close();
});

const FREE_ARCHIVE_DAYS = grantedBy(DEFAULT_PLANS, 'free', 'archive.days')!;
const ALLOWANCES = {
  serverMatches: {
    free: grantedBy(DEFAULT_PLANS, 'free', 'match.ranked')!,
    paid: grantedBy(DEFAULT_PLANS, 'pro', 'match.ranked')!,
  },
};
const past = (n: number) => addDays(platformDay(), -n);
const list = async (): Promise<Archive> => (await a.as('ann')('/games/g/archive')).body;
const replay = (n: number, fresh = false) => a.as('ann')(`/games/g/archive/${past(n)}`, { fresh });
const play = (daily: boolean, fresh = false) =>
  a.as('ann')('/matches', { game: 'g', daily, fresh });
const used = async () =>
  (await a.app.store.get<{ used: number }>('SELECT used FROM billing_usage'))?.used ?? 0;
const use = async (n: number) =>
  a.app.store.run(
    `INSERT INTO billing_usage (player, kind, day, used) VALUES (?, ?, ?, ?)
     ON CONFLICT (player, kind) DO UPDATE SET day = excluded.day, used = excluded.used`,
    a.ids.ann,
    'match.ranked',
    platformDay(),
    n,
  );

it('opens the latest days to everyone and the rest with a plan', async () => {
  const free = await list();
  expect(free.days.filter((d) => !d.locked)).toHaveLength(FREE_ARCHIVE_DAYS);
  expect(free.unlock).toBe('archive.days');
  expect((await replay(FREE_ARCHIVE_DAYS)).status).toBe(200);
  expect(await replay(FREE_ARCHIVE_DAYS + 1)).toMatchObject({
    status: 403,
    body: { code: 'plan', entitlement: 'archive.days' },
  });

  // Just after midnight, before yesterday settles, as many days stay open.
  vi.setSystemTime(periodEnd('day')! + 60_000);
  expect((await list()).days.filter((d) => !d.locked)).toHaveLength(FREE_ARCHIVE_DAYS);

  expect((await a.as('maker')(`/games/g/archive/${past(20)}`, {})).status).toBe(200);

  // Nothing is offered when no older days exist.
  const archives = a.app.services.get(ARCHIVE);
  await archives.startOn('g', past(FREE_ARCHIVE_DAYS));
  expect((await list()).note).toBeUndefined();
  await archives.startOn('g', past(30));

  await subscribe(a, a.ids.ann);
  const paid = await list();
  expect(paid.unlock).toBeUndefined();
  expect(paid.days.some((d) => d.locked)).toBe(false);
  expect((await replay(20)).status).toBe(200);
});

it('limits the matches one player starts in a day', async () => {
  await play(true);
  expect(await used()).toBe(0);
  await play(false);
  await play(false);
  await replay(2);
  await replay(2);
  await replay(2, true);
  expect(await used()).toBe(3);

  await use(ALLOWANCES.serverMatches.free);
  expect(await play(false, true)).toMatchObject({
    status: 429,
    body: { code: 'limit', entitlement: 'match.ranked' },
  });
  expect((await replay(3)).status).toBe(429);
  expect((await play(false)).status).toBe(200);
  expect((await replay(2)).status).toBe(200);
  expect((await play(true)).status).toBe(200);

  await subscribe(a, a.ids.ann);
  expect((await play(false, true)).status).toBe(200);
  await use(ALLOWANCES.serverMatches.paid);
  expect((await replay(3)).status).toBe(429);
  vi.setSystemTime(periodEnd('day')! + 3600_000);
  expect((await replay(3, true)).status).toBe(200);
  expect(await used()).toBe(1);
});

it("doesn't count work that failed", async () => {
  const ann = (await a.app.services.get(PLAYERS).get(a.ids.ann))!;
  const b = billingOf(a.app);
  await expect(
    b.spend(ann, 'match.ranked', () => Promise.reject(new Error('no')), 'x'),
  ).rejects.toThrow('no');
  expect(await used()).toBe(0);
});

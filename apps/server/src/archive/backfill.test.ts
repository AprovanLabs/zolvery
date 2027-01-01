import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Archive, type BackfillStatus, type DailyContent, dayRef } from 'zolvery/platform';
import { addDays, type Game, periodEnd, platformDay } from 'zolvery/runtime';
import { BILLING_ON, billing, billingPreview, flags } from '../billing/testing';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { everyDay } from '../matches/series';
import { MATCH_LIMITS, MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import archive, { ARCHIVE } from '.';
import { createBackfill } from './backfill';
import { createCalendar } from './calendar';

const L = BUDGET.backfill;
const START = BUDGET.archive.backfillDays;

const game = (daily: object, earliest = '0000'): Game =>
  defineGame({
    name: 'Daily',
    daily,
    setup: ({ content, day }: any) => {
      if (day < earliest) throw new Error('Too early');
      if (content === 'bad') throw new Error('Bad puzzle');
      return { n: content ?? 'own', done: false };
    },
    moves: {
      stop(s: any) {
        s.done = true;
      },
    },
    end: (s: any) => (s.done ? { winners: [0] } : null),
  } as any);
const own = () => 'own';

let a: Awaited<ReturnType<typeof arena>>;
const matches = () => a.app.services.get(MATCHES);
const past = (n: number) => addDays(platformDay(), -n);

async function boot(env?: NodeJS.ProcessEnv, f = flags) {
  a = await arena(
    {
      daily: game({ content: own }),
      few: game({ content: own, distinct: 3 }),
      many: game({ content: own, distinct: 5000 }),
      seeded: game({}),
      late: game({ content: own }, past(START + 2)),
      authored: game({ content: 'authored' }),
      official: game({ content: own }),
      plain: game(undefined as any),
    },
    ['ann'],
    [archive, f, billing],
    env,
  );
  (await a.app.catalog.get('official'))!.ownerId = null;
}
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(periodEnd('day')! - 3600_000);
  await boot();
});
afterEach(async () => {
  vi.useRealTimers();
  await a.close();
});

const status = async (g: string, who = 'maker') =>
  (await a.as(who)(`/games/${g}/backfill`)).body as BackfillStatus;
const fill = (g: string, body: object, who = 'maker') =>
  a.as(who)(`/games/${g}/backfill`, { confirm: true, ...body });
const up = (...list: unknown[]) => ({
  source: 'upload',
  entries: list.map((content) => ({ content })),
});
const days = async (g: string, before?: string) =>
  (
    (await a.as('ann')(`/games/${g}/archive?limit=31${before ? `&before=${before}` : ''}`))
      .body as Archive
  ).days;
const replay = (g: string, day: string) => a.as('ann')(`/games/${g}/archive/${day}`, {});

it('is for authors of games with an archive', async () => {
  expect((await a.as('ann')('/games/daily/backfill')).status).toBe(403);
  expect((await fill('daily', { source: 'builtin', count: 1 }, 'ann')).status).toBe(403);
  expect((await fill('official', { source: 'builtin', count: 1 })).status).toBe(403);
  expect((await fill('official', { source: 'builtin', count: 1 }, 'mod')).status).toBe(200);
  expect((await a.as('maker')('/games/plain/backfill')).status).toBe(404);
  expect((await fill('daily', { source: 'generate', count: 1 })).status).toBe(503);
});

it('moves the start earlier after a preview', async () => {
  expect(await status('daily')).toMatchObject({
    first: past(START),
    next: past(START + 1),
    builtin: { batch: L.builtinDefault, used: 0, most: L.builtinDefault },
  });
  expect((await status('seeded')).upload).toBeUndefined();
  expect((await status('many')).builtin!.most).toBe(L.builtin);

  const ask = { source: 'builtin', count: 2 };
  const preview = await fill('few', { ...ask, confirm: false });
  const keys = [past(START + 1), past(START + 2)];
  expect(preview.body).toEqual({ keys, done: false });
  expect((await replay('few', keys[0])).status).toBe(404);

  expect((await fill('few', { ...ask, expect: keys })).body).toEqual({ keys, done: true });
  expect((await fill('few', { source: 'builtin', count: 1, expect: [keys[0]] })).status).toBe(409);
  expect((await days('few', past(START - 1))).slice(0, 2)).toEqual([
    { day: past(START) },
    { day: keys[0], backfill: true },
  ]);
  expect((await replay('few', keys[1])).body.info).toEqual({ backfill: true });
  expect((await replay('few', past(START))).body.info).toBeUndefined();

  expect((await fill('few', ask)).status).toBe(400);
  expect((await fill('few', { source: 'builtin', count: 1 })).status).toBe(200);
  expect((await fill('few', { source: 'builtin', count: 1 })).status).toBe(409);
});

it('refuses days the game cannot start', async () => {
  const r = await fill('late', { source: 'builtin', count: 20 });
  expect(r.status).toBe(422);
  expect(r.body.error).toMatch(/can't start on .*Too early/);
  expect((await status('late')).first).toBe(past(START));
});

it('assigns uploads to empty days, newest first, with titles', async () => {
  await matches().series.store(dayRef('authored', past(2)), { content: 'live' });
  const r = await fill('authored', {
    source: 'upload',
    entries: [{ content: 'a', title: ' Warm-up ' }, { content: 'b' }],
  });
  expect(r.body.keys).toEqual([past(1), past(3)]);
  expect(await days('authored')).toEqual([
    { day: past(1), title: 'Warm-up', backfill: true },
    { day: past(2) },
    { day: past(3), backfill: true },
  ]);
  const m = (await replay('authored', past(1))).body;
  expect(m.info).toEqual({ title: 'Warm-up', backfill: true });
  expect(m.observation.state.n).toBe('a');
  expect((await status('authored')).entries[0]).toEqual({
    key: past(1),
    content: 'a',
    title: 'Warm-up',
    backfill: true,
  });
  // The ordinary route still refuses past days.
  expect(
    (await a.as('maker')(`/games/authored/content/${past(5)}`, { content: 'x' }, 'PUT')).status,
  ).toBe(400);
});

it('extends a built-in archive with uploads', async () => {
  expect((await fill('daily', up('a', 'b'))).body.keys).toEqual([past(START + 1), past(START + 2)]);
  expect((await replay('daily', past(START + 2))).body.observation.state.n).toBe('b');
  expect(await status('daily')).toMatchObject({
    first: past(START + 2),
    builtin: { used: 0 },
    upload: { used: 2 },
  });
});

it('bounds uploads and stores all or none', async () => {
  const bad = await fill('authored', up('a', 'bad'));
  expect(bad).toMatchObject({ status: 422, body: { error: 'Puzzle 2: Bad puzzle' } });
  expect(await days('authored')).toEqual([]);
  expect((await fill('authored', up(...Array(L.uploadBatch + 1).fill('a')))).status).toBe(400);
  expect((await fill('authored', up('a'.repeat(L.chars)))).status).toBe(413);
  const titled = (title: string) => ({ source: 'upload', entries: [{ content: 'a', title }] });
  expect((await fill('authored', titled('t'.repeat(L.title + 1)))).status).toBe(400);
  expect((await fill('authored', titled('see www.example.com'))).status).toBe(400);
  expect((await fill('seeded', up('a'))).status).toBe(400);
  for (let i = 0; i < L.uploads - 1; i++)
    await matches().series.store(dayRef('authored', past(i + 1)), { content: 'x', backfill: true });
  expect((await fill('authored', up('a', 'b'))).body.error).toMatch(/room for 1/);
  expect((await fill('authored', up('a'))).status).toBe(200);
  expect((await fill('authored', up('a'))).status).toBe(409);
});

it('never fills today, the grace period, or an offered day', async () => {
  const { fill } = matches();
  const how = { backfill: true };
  expect(await fill.fillable('authored', platformDay(), how)).toBe(false);
  expect(await fill.fillable('authored', past(1), how)).toBe(true);
  expect(await fill.fillable('authored', past(1))).toBe(false);
  expect(await fill.fillable('authored', platformDay())).toBe(true);
  expect(await fill.fillable('authored', platformDay(), { lead: 1 })).toBe(false);
  vi.setSystemTime(periodEnd('day')! + MATCH_LIMITS.graceMs - 1000);
  expect(await fill.fillable('authored', past(1), how)).toBe(false);
});

it('lets moderators replace unplayed built-in days before billing opens', async () => {
  expect((await fill('daily', { ...up('a'), replace: true })).status).toBe(403);
  await replay('official', past(1));
  // The record outlives the replay.
  await a.remove('ann');
  expect(await matches().fill.fillable('official', past(2), { backfill: true })).toBe(false);
  expect((await status('official', 'mod')).replace).toBe(true);
  const r = await fill('official', { ...up('a', 'b'), replace: true }, 'mod');
  expect(r.body.keys).toEqual(everyDay(past(3), past(2), 2));
  expect(await matches().content.get('official', past(1))).toBeNull();

  const drop = (who: string, g: string, d: string) =>
    a.as(who)(`/games/${g}/backfill/${d}`, {}, 'DELETE');
  await fill('authored', up('a'));
  expect((await drop('maker', 'authored', past(1))).status).toBe(403);
  expect((await drop('mod', 'official', past(2))).status).toBe(200);
  expect((await drop('mod', 'official', past(2))).status).toBe(404);
});

it.each([
  ['everyone', () => boot(BILLING_ON)],
  ['some', () => boot({}, billingPreview())],
])('replaces nothing once billing is on for %s', async (_, again) => {
  await a.close();
  await again();
  expect((await status('official', 'mod')).replace).toBeUndefined();
  expect((await fill('official', { ...up('a'), replace: true }, 'mod')).status).toBe(403);
  expect(
    await matches().fill.fillable('official', past(2), { backfill: true, replace: true }),
  ).toBe(false);
});

it('skips days waiting for review and carries days through a first listing', async () => {
  const { content } = matches();
  const held = new Map<string, DailyContent>();
  content.hold({
    async keep(_, __, day, c, info) {
      // Like review's table, this keeps only what commits.
      a.app.store.afterCommit(() => held.set(day, { day, content: c, ...info }));
      return true;
    },
    list: async () => [...held.values()],
    drop: async (_, day) => held.delete(day),
  });
  matches().fill.claim({ waiting: true, has: async (_, day) => held.has(day) });
  expect((await fill('daily', up('a'))).body.held).toBe(true);
  expect((await fill('daily', up('b'))).body.keys).toEqual([past(START + 2)]);
  expect((await fill('daily', { source: 'builtin', count: 1 })).status).toBe(409);
  // Released oldest first, the newer day can still follow.
  for (const d of [...held.values()].reverse())
    expect(await content.put('daily', d.day, d.content, d)).toBe(true);
  held.clear();

  await replay('daily', past(START + 1));
  const [one, two] = await content.pending('daily');
  expect(await content.replace('daily', [one])).toEqual([two]);
  expect((await status('daily')).first).toBe(one.day);
  expect(await content.put('daily', two.day, two.content, two)).toBe(true);
  expect((await status('daily')).first).toBe(two.day);
});

it('forgets built-in days added when the archive starts over', async () => {
  const start = async () =>
    a.app.store.get('SELECT day, origin, built FROM archive_starts WHERE game = ?', 'official');
  expect((await fill('official', { source: 'builtin', count: 2 }, 'mod')).status).toBe(200);
  expect(await start()).toMatchObject({ built: 2 });
  await a.app.services.get(ARCHIVE).startOn('official', past(5));
  expect(await start()).toEqual({ day: past(5), origin: past(5), built: 0 });
});

it('keeps the first start stored when two callers look at once', async () => {
  const calendar = createCalendar(a.app);
  const g = (await a.app.catalog.get('daily'))!;
  await a.app.store.run("DELETE FROM archive_starts WHERE game = 'daily'");
  vi.spyOn(matches(), 'firstDaily').mockImplementationOnce(async () => {
    await calendar.startOn('daily', '2020-01-01');
    return null;
  });
  expect(await calendar.oldest(g, 'daily')).toBe('2020-01-01');
  expect(await calendar.oldest(g, 'daily')).toBe('2020-01-01');
});

it('holds concurrent backfills to the limits', async () => {
  const maker = (await a.app.services.get(PLAYERS).get(a.ids.maker))!;
  // Separate instances share no queue, so only the transaction keeps them apart.
  const both = [1, 2].map(() => createBackfill(a.app, createCalendar(a.app)));
  const race = async (slug: string, body: object) => {
    const g = (await a.app.catalog.get(slug))!;
    const got = await Promise.allSettled(
      both.map((b) => b.backfill(maker, g, { confirm: true, ...body })),
    );
    return got.filter((r) => r.status === 'fulfilled').length;
  };
  expect(await race('few', { source: 'builtin', count: 3 })).toBe(1);
  expect((await status('few')).builtin).toMatchObject({ used: 3 });
  const most = L.uploads;
  L.uploads = 3;
  try {
    expect(await race('daily', up('one', 'two'))).toBe(1);
    expect((await status('daily')).upload).toMatchObject({ used: 2 });
  } finally {
    L.uploads = most;
  }
});

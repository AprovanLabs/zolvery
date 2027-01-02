import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Archive, CALENDAR, dayRef, hasArchive } from 'zolvery/platform';
import { addDays, deriveSeed, type Game, periodEnd, platformDay } from 'zolvery/runtime';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { openStore, type Step, stepSql } from '../core/store';
import generate from '../generate';
import matchesFeature from '../matches';
import { everyDay } from '../matches/series';
import { MATCH_LIMITS, MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import review from '../review';
import archive, { ARCHIVE, type SeriesKind } from '.';

const daily = defineGame({
  name: 'Daily',
  settings: { hard: { type: 'toggle', label: 'Hard', default: false } },
  daily: { optional: true, content: ({ random }) => random.int(0, 1e9) },
  setup: ({ content, random, daily, day }) => ({
    n: (content as number) ?? -1,
    roll: random.int(0, 1e9),
    daily,
    day,
    done: false,
  }),
  moves: {
    bump(s) {
      s.n++;
    },
    stop(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0], label: 'Done' } : null),
  boards: {
    today: { title: 'Today', period: 'day', keep: 'sum', score: () => 1 },
    all: { title: 'All', keep: 'sum', score: () => 1 },
  },
});
const variant = (o: object): Game => defineGame({ ...daily, ...o } as any);

let a: Awaited<ReturnType<typeof arena>>;
const matches = () => a.app.services.get(MATCHES);
const past = (n: number) => addDays(platformDay(), -n);

beforeEach(async () => {
  // Well past the grace period, so yesterday is settled.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(periodEnd('day')! - 3600_000);
  a = await arena(
    {
      daily,
      authored: variant({ daily: { content: 'authored' } }),
      plain: variant({ daily: undefined }),
      vote: variant({
        daily: {},
        boards: {
          v: { title: 'V', entry: () => 'x', votes: { range: [1, 5], perPlayer: 3 } },
        },
      }),
    },
    ['ann', 'bob'],
    [archive],
  );
});
afterEach(async () => {
  vi.useRealTimers();
  await a.close();
});

const list = async (who: string | null, game = 'daily', q = ''): Promise<Archive> =>
  (await a.as(who)(`/games/${game}/archive${q}`)).body;
const replay = (who: string | null, day: string, body = {}, game = 'daily') =>
  a.as(who)(`/games/${game}/archive/${day}`, body);
async function move(who: string, m: any, name = 'stop') {
  const r = await a.as(who)(`/matches/${m.id}/moves`, { move: [name], seq: m.observation.seq });
  expect(r.body.ok).toBe(true);
  return r.body.match;
}
const board = async (id: string, day: string) =>
  (await a.as(null)(`/games/daily/boards/${id}?day=${day}`)).body;

it('replays the same puzzle without touching boards, attempts, or history', async () => {
  const day = platformDay();
  const original = (await a.as('ann')('/matches', { game: 'daily', daily: true })).body;
  await move('ann', original);
  vi.setSystemTime(periodEnd('day')! + MATCH_LIMITS.graceMs);

  const { body: again } = await replay('ann', day);
  expect(again).toMatchObject({ ranked: false, daily: true, archived: true, status: 'open' });
  expect(again.observation.state).toEqual(original.observation.state);
  expect(JSON.stringify(again)).not.toContain((await matches().get(again.id))!.match!.seed);

  const other = (await replay('bob', day)).body;
  expect((await move('bob', other)).status).toBe('finished');
  await move('ann', again);

  expect((await board('today', day)).total).toBe(1);
  expect((await board('all', day)).rows.map((r: any) => r.value)).toEqual([1]);
  expect((await matches().history(a.ids.bob)).played).toBe(0);
  expect((await matches().history(a.ids.bob, { casual: true })).played).toBe(0);
  expect((await matches().history(a.ids.ann)).played).toBe(1);
  expect((await matches().stats('daily')).started).toBe(1);
  expect(await matches().daily('daily', day)).toEqual([{ day, started: 1, finished: 1 }]);
  expect((await a.as('bob')('/games/daily/today')).body.used).toBe(0);

  expect((await list('ann')).days[0]).toEqual({
    day,
    played: { result: { winners: [0], label: 'Done' } },
    replay: { status: 'finished', result: { winners: [0], label: 'Done' } },
  });
  expect((await list(null)).days[0]).toEqual({ day });
});

it('waits until the day can no longer be finished', async () => {
  const day = platformDay();
  const end = periodEnd('day')!;
  expect((await replay('ann', day)).status).toBe(404);
  expect((await replay('ann', addDays(day, 1))).status).toBe(404);
  vi.setSystemTime(end + MATCH_LIMITS.graceMs - 1000);
  expect((await replay('ann', day)).status).toBe(404);
  expect((await list('ann')).days[0].day).toBe(addDays(day, -1));
  vi.setSystemTime(end + MATCH_LIMITS.graceMs);
  expect((await replay('ann', day)).status).toBe(200);
});

it('discards an unfinished replay and keeps finished ones', async () => {
  const drop = (who: string | null, day = past(2)) =>
    a.as(who)(`/games/daily/archive/${day}`, {}, 'DELETE');
  const m = await move('ann', (await replay('ann', past(2))).body, 'bump');
  expect((await drop(null)).status).toBe(401);
  expect((await drop('ann', 'soon')).status).toBe(400);
  expect((await drop('bob')).status).toBe(200);
  expect((await list('ann')).unfinished).toBe(past(2));

  expect((await drop('ann')).status).toBe(200);
  expect((await list('ann')).unfinished).toBeUndefined();
  expect((await list('ann')).days[1].replay).toBeUndefined();
  const next = (await replay('ann', past(2))).body;
  expect(next.id).not.toBe(m.id);

  await move('ann', next);
  await drop('ann');
  expect((await replay('ann', past(2))).body).toMatchObject({ id: next.id, status: 'finished' });
});

it('resumes a replay apart from the daily match and keeps one per day', async () => {
  const today = (await a.as('ann')('/matches', { game: 'daily', daily: true })).body;
  const m = await move('ann', (await replay('ann', past(2))).body, 'bump');
  expect((await replay('ann', past(2))).body.id).toBe(m.id);
  expect((await list('ann')).unfinished).toBe(past(2));
  expect((await list('bob')).unfinished).toBeUndefined();
  expect((await matches().archived('daily', CALENDAR, a.ids.ann))?.id).toBe(m.id);
  expect((await a.as('ann')('/matches', { game: 'daily', daily: true })).body.id).toBe(today.id);
  expect((await list('ann')).days[1].replay).toEqual({ status: 'open', result: null });

  const next = (await replay('ann', past(2), { fresh: true })).body;
  expect((await list('ann')).unfinished).toBeUndefined();
  expect(next.id).not.toBe(m.id);
  expect(await matches().get(m.id)).toBeNull();

  await move('ann', next);
  expect((await list('ann')).unfinished).toBeUndefined();
  expect((await replay('ann', past(2))).body).toMatchObject({ id: next.id, status: 'finished' });
  const last = (await replay('ann', past(2), { fresh: true })).body;
  expect(last.status).toBe('open');

  await a.remove('ann');
  expect(await matches().get(last.id)).toBeNull();
});

it('bounds the replays one player keeps', async () => {
  const game = (await a.app.catalog.get('daily'))!;
  const seats = [{ player: a.ids.ann, name: 'Ann' }];
  const first = await matches().create({ game, seats, entry: dayRef('daily', past(1)) });
  for (let i = 0; i < BUDGET.archive.keptPerPlayer; i++)
    await matches().create({ game, seats, entry: dayRef('daily', past(i + 2)) });
  expect(await matches().get(first.id)).toBeNull();
  expect(await matches().archived('daily', CALENDAR, a.ids.ann, past(2))).not.toBeNull();
});

it('pages back to the first day', async () => {
  const seen: string[] = [];
  let page = await list(null, 'daily', '?limit=12');
  seen.push(...page.days.map((d) => d.day));
  while (page.before) {
    page = await list(null, 'daily', `?limit=12&before=${page.before}`);
    seen.push(...page.days.map((d) => d.day));
  }
  expect(seen).toEqual(everyDay(past(BUDGET.archive.backfillDays), past(1), 1000));
  expect((await replay('ann', past(BUDGET.archive.backfillDays + 1))).status).toBe(404);
  expect((await a.as(null)('/games/daily/archive?before=soon')).status).toBe(400);
  expect((await replay('ann', 'soon')).status).toBe(400);
  expect((await replay(null, past(1))).status).toBe(401);
});

it('reads content from authors and from any other source', async () => {
  expect((await list('ann', 'authored')).days).toEqual([]);
  expect((await replay('ann', past(3), {}, 'authored')).status).toBe(404);
  await matches().series.store(dayRef('authored', past(3)), { content: 7 });
  const made = new Map([
    [past(3), 1],
    [past(5), 5],
    [platformDay(), 9],
  ]);
  matches().series.supply({
    get: async (g, _, day) => (g.slug === 'authored' ? (made.get(day) ?? null) : null),
    list: async (g, _, from, to) =>
      g.slug === 'authored'
        ? [...made.keys()].filter((d) => d >= from && d <= to).map((key) => ({ key }))
        : [],
  });
  expect((await list('ann', 'authored')).days.map((d) => d.day)).toEqual([past(3), past(5)]);
  expect((await replay('ann', past(3), {}, 'authored')).body.observation.state.n).toBe(7);
  expect((await replay('ann', past(5), {}, 'authored')).body.observation.state.n).toBe(5);
  expect((await a.as('ann')('/games/authored/today')).body.available).toBe(true);
  const now = await a.as('ann')('/matches', { game: 'authored' });
  expect(now.body.observation.state.n).toBe(9);
});

it('offers an archive only where a replay makes sense', async () => {
  for (const g of ['plain', 'vote']) {
    expect(hasArchive((await a.app.catalog.get(g))!.manifest)).toBe(false);
    expect((await a.as('ann')(`/games/${g}/archive`)).status).toBe(404);
  }
  const m = (await a.app.catalog.get('daily'))!.manifest;
  expect(hasArchive({ ...m, seats: { min: 2, max: 2 }, hasBot: false })).toBe(false);
  expect(hasArchive({ ...m, boards: [] })).toBe(true);
});

const secret = async () =>
  (await a.app.store.get<{ value: string }>("SELECT value FROM match_secrets WHERE name = 'seed'"))!
    .value;

it('keeps the seed each day had before series', async () => {
  const { body } = await replay('ann', past(4));
  const r = (await matches().get(body.id))!;
  expect(r.entry).toEqual({ game: 'daily', series: 'daily', key: past(4) });
  expect(r.match!.seed).toBe(await deriveSeed(await secret(), 'daily', past(4)));
  const today = (await a.as('ann')('/matches', { game: 'daily', daily: true })).body;
  expect((await matches().get(today.id))!.match!.seed).toBe(
    await deriveSeed(await secret(), 'daily', platformDay()),
  );
});

it('carries stored days and matches over as calendar entries', async () => {
  const db = openStore(':memory:');
  const before = async (f: { name: string; migrations?: Step[] }) =>
    db.migrate(
      f.name,
      f.migrations!.slice(
        0,
        f.migrations!.findIndex((m) => stepSql(m).includes('_next (')),
      ),
    );
  const after = async (f: { name: string; migrations?: Step[] }) =>
    db.migrate(f.name, f.migrations!);
  await before(matchesFeature);
  await before(generate);
  await before(review);
  await db.run("INSERT INTO daily_content (game, day, content) VALUES ('g', '2026-03-03', '7')");
  await db.run("INSERT INTO review_held (game, day, content) VALUES ('g', '2026-03-04', '8')");
  await db.run(
    "INSERT INTO generate_days (game, day, status, content, at) VALUES ('g', '2026-03-05', 'stored', '9', 5)",
  );
  await db.run("INSERT INTO match_versions (version, manifest, frame) VALUES ('v', '{}', '')");
  for (const [id, daily] of [
    ['m1', 1],
    ['m2', 0],
  ] as const)
    await db.run(
      `INSERT INTO matches (id, game, version, mode, day, status, ranked, solo, daily, seq, started, touched, expires, casual)
       VALUES (?, 'g', 'v', 'live', '2026-03-03', 'open', 0, 1, ?, 0, 0, 0, 0, 1)`,
      id,
      daily,
    );
  await after(matchesFeature);
  await after(generate);
  await after(review);
  const row = (key: string, content: string, added = 0) => ({
    game: 'g',
    series: 'daily',
    key,
    title: null,
    added,
    backfill: 0,
    content,
  });
  expect(await db.all('SELECT * FROM daily_content')).toEqual([row('2026-03-03', '7')]);
  expect(await db.all('SELECT * FROM review_held')).toEqual([row('2026-03-04', '8')]);
  expect(await db.get('SELECT * FROM generate_days')).toMatchObject({
    ...row('2026-03-05', '9', 5),
    status: 'stored',
  });
  expect(await db.all('SELECT series, entry FROM matches ORDER BY id')).toEqual([
    { series: 'daily', entry: '2026-03-03' },
    { series: null, entry: null },
  ]);
  expect(await db.all('SELECT * FROM played_entries')).toEqual([
    { game: 'g', series: 'daily', key: '2026-03-03' },
  ]);
  await db.close();
});

describe('another kind of series', () => {
  const ref = (key: string) => ({ game: 'authored', series: 'set', key });
  const archives = () => a.app.services.get(ARCHIVE);
  const who = async (name: string) => (await a.app.services.get(PLAYERS).get(a.ids[name]))!;
  const game = async () => (await a.app.catalog.get('authored'))!;

  beforeEach(async () => {
    const kind: SeriesKind = {
      offers: () => true,
      valid: (key) => /^\d\d$/.test(key),
      open: async (g, series, key) =>
        key < '09' && (await matches().series.has(g, { ...ref(key), series })),
      list: async (g, series, after, limit) =>
        matches().series.list(g, series, after ? `${after}~` : '00', '08', limit, 'asc'),
      allows: (actor, _, __, { key }) => key === '01' || actor.id === a.ids.bob,
      note: async (actor) => (actor.id === a.ids.bob ? null : 'The first is free.'),
      start: (g, series, { key }) => ({ day: '2026-03-03', seedParts: [g.slug, series, key] }),
    };
    archives().addKind((g, series) => (g === 'authored' && series === 'set' ? kind : null));
    await matches().series.store(ref('01'), { content: 11, title: 'Warm-up' });
    await matches().series.store(ref('02'), { content: 22 });
    await matches().series.store(ref('09'), { content: 99 });
    await matches().series.store(dayRef('authored', '2026-03-03'), { content: 5 });
  });

  it('lists and guards entries through the shared code', async () => {
    const g = await game();
    expect(await archives().page(await who('ann'), g, 'set', null, 1)).toEqual({
      entries: [{ key: '01', title: 'Warm-up' }],
      next: '01',
      note: 'The first is free.',
    });
    expect((await archives().page(await who('ann'), g, 'set', '01', 5)).entries).toEqual([
      { key: '02', locked: true },
    ]);
    await expect(archives().play(await who('ann'), g, 'set', '02')).rejects.toMatchObject({
      status: 403,
    });
    await expect(archives().play(await who('bob'), g, 'set', '09')).rejects.toMatchObject({
      status: 404,
    });
    await expect(archives().play(await who('bob'), g, 'set', 'x')).rejects.toMatchObject({
      status: 400,
    });
    await expect(archives().page(await who('bob'), g, 'other', null, 5)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('keeps its matches apart from the calendar', async () => {
    const g = await game();
    const one = await archives().play(await who('bob'), g, 'set', '01');
    const two = await archives().play(await who('bob'), g, 'set', '02');
    expect(one).toMatchObject({ ranked: false, daily: true, archived: true });
    expect(one.observation.state).toMatchObject({ n: 11, day: '2026-03-03', daily: true });
    expect((await matches().get(one.id))!.match!.seed).toBe(
      await deriveSeed(await secret(), 'authored', 'set', '01'),
    );
    const day = (await replay('bob', '2026-03-03', {}, 'authored')).body;
    expect(day.observation.state.n).toBe(5);
    expect((await list('bob', 'authored')).days).toEqual([
      { day: '2026-03-03', replay: { status: 'open', result: null } },
    ]);

    vi.setSystemTime(Date.now() + 1000);
    await move('bob', one, 'bump');
    expect((await archives().play(await who('bob'), g, 'set', '01')).id).toBe(one.id);
    const page = await archives().page(await who('bob'), g, 'set', null, 5);
    expect(page.unfinished).toBeDefined();
    expect(page.entries[0].replay).toEqual({ status: 'open', result: null });

    await matches().discardArchived(ref('02'));
    expect(await matches().get(two.id)).toBeNull();
    expect(await matches().get(one.id)).not.toBeNull();
    expect(await matches().get(day.id)).not.toBeNull();
    expect(await matches().content.list('authored', '0', '9999')).toHaveLength(1);
  });
});

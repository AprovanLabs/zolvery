import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Archive, hasArchive } from 'zolvery/platform';
import { addDays, type Game, periodEnd, platformDay } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { everyDay } from '../matches/days';
import { MATCH_LIMITS, MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import archive, { ARCHIVE } from '.';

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
  expect(JSON.stringify(again)).not.toContain(matches().get(again.id)!.match!.seed);

  const other = (await replay('bob', day)).body;
  expect((await move('bob', other)).status).toBe('finished');
  await move('ann', again);

  expect((await board('today', day)).total).toBe(1);
  expect((await board('all', day)).rows.map((r: any) => r.value)).toEqual([1]);
  expect(matches().history(a.ids.bob).played).toBe(0);
  expect(matches().history(a.ids.bob, { casual: true }).played).toBe(0);
  expect(matches().history(a.ids.ann).played).toBe(1);
  expect(matches().stats('daily').started).toBe(1);
  expect(matches().daily('daily', day)).toEqual([{ day, started: 1, finished: 1 }]);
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

it('resumes a replay apart from the daily match and keeps one per day', async () => {
  const today = (await a.as('ann')('/matches', { game: 'daily', daily: true })).body;
  const m = await move('ann', (await replay('ann', past(2))).body, 'bump');
  expect((await replay('ann', past(2))).body.id).toBe(m.id);
  expect((await list('ann')).unfinished).toBe(past(2));
  expect((await list('bob')).unfinished).toBeUndefined();
  expect(matches().archived('daily', a.ids.ann)?.id).toBe(m.id);
  expect((await a.as('ann')('/matches', { game: 'daily', daily: true })).body.id).toBe(today.id);
  expect((await list('ann')).days[1].replay).toEqual({ status: 'open', result: null });

  const next = (await replay('ann', past(2), { fresh: true })).body;
  expect((await list('ann')).unfinished).toBeUndefined();
  expect(next.id).not.toBe(m.id);
  expect(matches().get(m.id)).toBeNull();

  await move('ann', next);
  expect((await list('ann')).unfinished).toBeUndefined();
  expect((await replay('ann', past(2))).body).toMatchObject({ id: next.id, status: 'finished' });
  const last = (await replay('ann', past(2), { fresh: true })).body;
  expect(last.status).toBe('open');

  await a.remove('ann');
  expect(matches().get(last.id)).toBeNull();
});

it('bounds the replays one player keeps', async () => {
  const game = (await a.app.catalog.get('daily'))!;
  const seats = [{ player: a.ids.ann, name: 'Ann' }];
  const first = await matches().create({ game, seats, archive: past(1) });
  for (let i = 0; i < BUDGET.archive.keptPerPlayer; i++)
    await matches().create({ game, seats, archive: past(i + 2) });
  expect(matches().get(first.id)).toBeNull();
  expect(matches().archived('daily', a.ids.ann, past(2))).not.toBeNull();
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

it('follows one access policy', async () => {
  a.app.services.get(ARCHIVE).setPolicy({ freeDays: 7, full: (p) => p.id === a.ids.bob });
  const free = await list('ann');
  expect(free.reach).toBe(7);
  expect(free.days.filter((d) => !d.locked)).toHaveLength(7);
  expect((await replay('ann', past(7))).status).toBe(200);
  expect((await replay('ann', past(8))).status).toBe(403);
  expect((await list('bob')).reach).toBeNull();
  expect((await replay('bob', past(8))).status).toBe(200);
});

it('reads content from authors and from any other source', async () => {
  expect((await list('ann', 'authored')).days).toEqual([]);
  expect((await replay('ann', past(3), {}, 'authored')).status).toBe(404);
  a.app.store.run('INSERT INTO daily_content VALUES (?, ?, ?)', 'authored', past(3), '7');
  const made = new Map([
    [past(3), 1],
    [past(5), 5],
    [platformDay(), 9],
  ]);
  matches().days.supply({
    get: async (g, day) => (g.slug === 'authored' ? (made.get(day) ?? null) : null),
    days: (g, from, to) =>
      g.slug === 'authored' ? [...made.keys()].filter((d) => d >= from && d <= to) : [],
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

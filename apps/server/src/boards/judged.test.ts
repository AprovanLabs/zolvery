import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { openRounds, readEntryLink, roundOf, verdict } from 'zolvery/platform';
import {
  addDays,
  cadenceDay,
  cadenceOf,
  type Game,
  type Json,
  periodEnd,
  platformDay,
  type VoteManifest,
} from 'zolvery/runtime';
import { signInFrom } from '../auth/testing';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { BOARDS, type Boards, createBoards } from './service';
import { votes } from './votes';

const creative = (board: object, daily: object = {}): Game =>
  defineGame({
    name: 'Creative',
    daily,
    setup: ({ dealt, personal, content, entered }) => ({
      dealt,
      entered,
      content: content ?? null,
      mine: personal.int(0, 1e9),
      line: null as string | null,
      done: false,
    }),
    moves: {
      enter(s: any, line: string | null) {
        s.line = line;
        s.done = true;
      },
    },
    end: (s) => (s.done ? { winners: [0] } : null),
    boards: {
      today: {
        title: 'Today',
        period: 'day',
        prompt: () => 'A prompt',
        entry: (s: any) => s.line,
        examples: () => ['House one', 'House two', 'House three'],
        ...(board as any),
      },
    },
  });
const riddle = (after = false, period = 'day') =>
  creative({
    period,
    entry: (s: any) => s.line && { text: s.line, reveal: 'cat' },
    examples: () => [{ entry: 'House riddle', secret: 'dog' }],
    votes: { style: 'play', unit: 'fooled', judging: { after } },
    deal: {
      count: 2,
      each: 1,
      secret: (s: any) => `secret ${s.line}`,
      group: (s: any) => s.line[0],
      judge: (s: any) => s.dealt.map(() => 1),
    },
  });
const games = {
  pick: creative({ votes: { style: 'pick', perPlayer: 3 } }),
  rate: creative({ votes: { style: 'rate' } }),
  split: creative({
    examples: undefined,
    votes: { style: 'split', entrantsOnly: false, minimum: 2 },
  }),
  riddle: riddle(),
  later: riddle(true),
  snares: riddle(false, 'week'),
  weekly: creative({ period: 'week', votes: { style: 'pick' } }, { content: () => 'Built in' }),
};

const HOUR = 3600_000;
const DAY = '2027-03-10';
const start = periodEnd('day', Date.parse(`${DAY}T00:00:00Z`))! - 24 * HOUR;
let clock = start;
let a: Awaited<ReturnType<typeof arena>>;
let b: Boards;

beforeEach(async () => {
  a = await arena(games, ['ann', 'bo', 'cy'], [moderation]);
  clock = start + HOUR;
  a.app.rankings.set(
    'votes',
    votes(a.app.store, () => clock),
  );
  b = createBoards(a.app, () => clock);
});
afterEach(async () => {
  vi.useRealTimers();
  await a.close();
});

const manifest = async (g: string) => (await a.app.catalog.get(g))!.manifest;
const def = async (g: string) => (await manifest(g)).boards[0] as VoteManifest;
const put = async (g: string, player: string, entry: Json, more: object = {}, day = DAY) => {
  const game: any = games[g as keyof typeof games];
  await b.record({
    game: g,
    match: `m-${player}-${day}`,
    manifest: await manifest(g),
    day,
    durationMs: 0,
    entries: [
      {
        board: 'today',
        seat: 0,
        kind: 'votes',
        entry,
        player,
        prompt: 'A prompt',
        ...(g === 'riddle' || g === 'later' ? {} : { examples: game.boards.today.examples?.() }),
        ...more,
      },
    ],
  });
};
const many = async (g: string, n: number) => {
  for (let i = 0; i < n; i++) await put(g, `p${i}`, `Line ${i}`);
};
const cast = async (g: string, who: string, value = 1) => {
  const d = await def(g);
  const s = await b.sheet(g, d, who);
  await b.vote(g, d, who, s.entries[0].id, value);
  return s.entries;
};

it('deals a stable pair, counts one final pick, and keeps results sealed', async () => {
  const d = await def('pick');
  await many('pick', 6);
  expect(await b.sheet('pick', d, 'stranger')).toMatchObject({ locked: true, entries: [] });
  expect(await b.sheet('pick', d, null)).toMatchObject({ locked: true, entries: [] });
  const s = await b.sheet('pick', d, 'p0');
  expect(s).toMatchObject({ left: 3, own: 'Line 0', round: { day: DAY, prompt: 'A prompt' } });
  expect(s.entries).toHaveLength(2);
  expect(s.entries.some((e) => e.example || e.entry === 'Line 0')).toBe(false);
  expect((await b.sheet('pick', d, 'p0')).entries).toEqual(s.entries);

  const other = readEntryLink((await b.sheet('pick', d, 'p1')).ownLink)!.id;
  const stray = (await a.app.store.all<{ id: string }>('SELECT id FROM board_entries')).find(
    (r) => !s.entries.some((e) => e.id === r.id) && r.id !== other,
  )!;
  await expect(b.vote('pick', d, 'p0', stray.id, 1)).rejects.toThrow();
  await b.vote('pick', d, 'p0', s.entries[0].id, 1);
  await expect(b.vote('pick', d, 'p0', s.entries[1].id, 1)).rejects.toThrow(/already/);
  await cast('pick', 'p0');
  await cast('pick', 'p0');
  expect(await b.sheet('pick', d, 'p0')).toMatchObject({ left: 0, entries: [] });

  for (let i = 1; i < 6; i++) for (let k = 0; k < 3; k++) await cast('pick', `p${i}`);
  const counts = await a.app.store.all<{ votes: number }>(
    'SELECT votes FROM board_entries WHERE house = 0',
  );
  const n = counts.map((c) => c.votes);
  expect(n.reduce((x, y) => x + y)).toBe(30);
  expect(Math.max(...n) - Math.min(...n)).toBeLessThanOrEqual(3);

  expect(await b.list('pick', d, { day: DAY, viewer: 'p0' })).toMatchObject({
    total: 0,
    rows: [],
    me: null,
    round: { sealed: true },
  });
  expect(await b.standing('pick', d, 'p0', DAY)).toBeNull();
  expect(await b.standings([{ game: 'pick', board: d }], 'p0', DAY)).toEqual([null]);

  clock = start + 36 * HOUR;
  const out = await b.list('pick', d, { viewer: 'p0' });
  expect(out.round).toMatchObject({ day: DAY, prompt: 'A prompt' });
  expect(out.total).toBe(6);
  expect(out.rows[0].sum).toBeGreaterThanOrEqual(out.rows[5].sum!);
  expect(out.me?.player).toBe('p0');
  expect((await b.overview('pick', await manifest('pick'), 'p0'))[0].me).toEqual(out.me);
  await expect(b.vote('pick', d, 'p0', out.rows[1].id!, 1)).rejects.toThrow(/closed/);
  await b.sweep();
  expect(await a.app.store.all('SELECT voter FROM board_ballots')).toEqual([]);
});

it('fills gaps with examples and never ranks them', async () => {
  const d = await def('rate');
  await put('rate', 'x', 'Only one');
  await put('rate', 'y', 'Second');
  const first = await cast('rate', 'x', 3);
  expect(first[0].entry).toBe('Second');
  expect((await cast('rate', 'x', 3))[0].example).toBe(true);
  await cast('rate', 'y', 2);
  await cast('rate', 'y', 2);
  clock = start + 25 * HOUR;
  // After entries close anyone may judge.
  for (const who of ['j1', 'j2']) for (let i = 0; i < 5; i++) await cast('rate', who, 3);
  clock = start + 40 * HOUR;
  const out = await b.list('rate', d);
  expect(out.rows.map((r) => r.player)).toEqual(['y', 'x']);
  expect(out.rows[1]).toMatchObject({ votes: 3, sum: 8 });
  expect(out.rows[1].value).toBeCloseTo((8 + 6) / 6);
});

it('sends the first picks to entries of the last round that need them', async () => {
  const d = await def('pick');
  await many('pick', 3);
  clock = start + 25 * HOUR;
  const next = addDays(DAY, 1);
  for (const p of ['p0', 'q1', 'q2']) await put('pick', p, `New ${p}`, {}, next);
  const s = await b.sheet('pick', d, 'p0');
  expect(s).toMatchObject({ round: { day: DAY }, own: 'New p0', ownRound: { day: next } });
  await b.vote('pick', d, 'p0', s.entries[0].id, 1);
  expect((await b.sheet('pick', d, 'p0')).round?.day).toBe(next);
  expect((await b.entry('pick', d, { entry: s.entries[0].id }))?.day).toBe(DAY);
});

it('ranks the most even split first and shows the split once answered', async () => {
  const d = await def('split');
  await put('split', 'even', { choices: ['Tea', 'Coffee'] });
  await put('split', 'lean', { choices: ['Cake', 'Mud'] });
  for (let i = 0; i < 4; i++)
    for (let k = 0; k < 2; k++) {
      const [e] = (await b.sheet('split', d, `v${i}`)).entries;
      expect(e.votes).toBeUndefined();
      await b.vote('split', d, `v${i}`, e.id, (e.entry as any).choices[0] === 'Tea' ? i % 2 : 0);
    }
  expect(
    await b.answered(
      'split',
      d,
      'v0',
      readEntryLink((await b.sheet('split', d, 'even')).ownLink)!.id,
    ),
  ).toMatchObject({ votes: 4, sum: 2 });
  clock = start + 40 * HOUR;
  const out = await b.list('split', d);
  expect(out.rows.map((r) => r.player)).toEqual(['even', 'lean']);
  expect(verdict(d, out.rows[0].sum!, 4)).toBe('50% / 50%');
});

it('lists unranked entries of a small round', async () => {
  await many('pick', 2);
  clock = start + 40 * HOUR;
  const out = await b.list('pick', await def('pick'), { viewer: 'p1' });
  expect(out.rows).toEqual([]);
  expect(out.round?.rest?.map((r) => (r.name === 'Example' ? '~' : r.player))).toEqual([
    'p1',
    'p0',
    '~',
    '~',
    '~',
  ]);
});

it('deals entries of the round before and counts what matches judged', async () => {
  const d = await def('later');
  await put('later', 'x', 'alpha', { secret: 's1', group: 'a' });
  await put('later', 'y', 'apple', { secret: 's2', group: 'a' });
  await put('later', 'z', 'beta', { secret: 's3', group: 'b' });
  expect(await b.deal('later', d, 'j', DAY)).toEqual([]);
  clock = start + 25 * HOUR;
  const next = addDays(DAY, 1);
  const dealt = await b.deal('later', d, 'j', next);
  expect(dealt.map((e) => e.group).sort()).toEqual(['a', 'b']);
  expect(dealt.every((e) => e.secret)).toBe(true);
  await put('later', 'j', null, { dealing: dealt.map((e) => e.id), judged: [1, null] }, next);
  await put('later', 'k', 'mine', { dealing: dealt.map((e) => e.id), judged: [0, 1] }, next);
  const s = await b.sheet('later', d, 'k');
  expect(s).toMatchObject({ own: 'mine', round: { day: DAY }, ownRound: { day: next } });
  expect(s.entries).toHaveLength(2);
  expect(
    s.entries.every((e) => e.entry === 'alpha' || e.entry === 'apple' || e.entry === 'beta'),
  ).toBe(true);
  expect(await b.deal('later', d, 'k', next)).toHaveLength(1);
  clock = start + 49 * HOUR;
  const out = await b.list('later', d);
  expect(out.rows).toHaveLength(1);
  expect(verdict(d, out.rows[0].sum!, out.rows[0].votes!)).toBe('Fooled 1 of 2');
});

it('forgets a player and their ballots', async () => {
  await many('pick', 3);
  await cast('pick', 'p0');
  await b.sheet('pick', await def('pick'), 'p1');
  await b.forget('p0');
  await b.drain('p1');
  expect(await a.app.store.all('SELECT voter FROM board_ballots')).toEqual([]);
  expect(await a.app.store.all('SELECT voter FROM board_votes')).toEqual([]);
});

it('works out judging windows', async () => {
  const d = await def('pick');
  expect(openRounds(d, start + HOUR).map((r) => r.day)).toEqual([addDays(DAY, -1), DAY]);
  expect(openRounds(d, start + 13 * HOUR).map((r) => r.day)).toEqual([DAY]);
  const week = roundOf({ ...d, period: 'week' }, DAY)!;
  expect(week.day).toBe('2027-03-08');
  expect(week.ends - week.opens).toBe(7 * 24 * HOUR);
});

it('runs matches with dealt entries and refuses unfit text', async () => {
  a.app.rankings.set('votes', votes(a.app.store));
  const live = a.app.services.get(BOARDS);
  const one = await a.play('ann', 'riddle', ['enter', 'Whiskers']);
  const m = await a.play('bo', 'riddle');
  expect(m.observation.state.mine).not.toBe(one.observation.state.mine);
  expect(m.observation.state.dealt[0]).toMatchObject({ secret: 'secret Whiskers', example: false });
  expect(m.observation.state.dealt[1].example).toBe(true);
  expect(JSON.stringify(m)).not.toContain('dealing');

  const send = (line: string) =>
    a.as('bo')(`/matches/${m.id}/moves`, { move: ['enter', line], seq: 0 });
  expect((await send('visit www.example.com')).body).toMatchObject({
    ok: false,
    reason: 'Leave out links',
  });
  expect((await send('Paws')).body.ok).toBe(true);
  const s = (await a.as('bo')('/games/riddle/boards/today/entries')).body;
  expect(s.entries).toMatchObject([{ entry: { text: 'Whiskers' }, mine: 1 }]);
  expect(s.entries[0].entry.reveal).toBeUndefined();
  expect(JSON.stringify(s)).not.toContain('secret');
  const report = await a.as('bo')('/reports', {
    target: { kind: 'entry', game: 'riddle', board: 'today', entry: s.entries[0].id },
    reason: 'spam',
  });
  expect(report.status, JSON.stringify(report.body)).toBeLessThan(300);

  // Guests get examples only, and their entry counts once they sign in.
  const g = await a.visitor('v', 'riddle');
  expect(g.observation.state.dealt.every((e: any) => e.example)).toBe(true);
  await a.as('v')(`/matches/${g.id}/moves`, { move: ['enter', 'Claws'], seq: 0 });
  a.cookies.v = (await signInFrom(a, 'cy', a.cookies.v, '/')).cookie;
  expect((await a.as('v')('/matches', { game: 'riddle' })).body).toMatchObject({
    id: g.id,
    ranked: true,
  });
  const d = await def('riddle');
  expect((await live.sheet('riddle', d, a.ids.cy)).own).toMatchObject({ text: 'Claws' });

  // A guest who wrote nothing gets the attempt back.
  const h = await a.visitor('w', 'later');
  await a.as('w')(`/matches/${h.id}/moves`, { move: ['enter', null], seq: 0 });
  a.cookies.w = (await signInFrom(a, 'cy', a.cookies.w, '/')).cookie;
  const fresh = (await a.as('w')('/matches', { game: 'later' })).body;
  expect(fresh).toMatchObject({ status: 'open', ranked: true });
});

it('gives everyone one match for the whole of a weekly round', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const end = periodEnd('week')!;
  const monday = platformDay(end - 7 * 24 * HOUR);
  vi.setSystemTime(end - 5 * 24 * HOUR - 12 * HOUR);
  a.app.rankings.set('votes', votes(a.app.store));
  const m = await manifest('weekly');
  expect([cadenceOf(m), cadenceDay(m, DAY)]).toEqual(['week', '2027-03-08']);
  const month = { boards: [{ ...m.boards[0], period: 'month' as const }] };
  expect(cadenceDay(month, DAY)).toBe('2027-03-01');
  // Games that deal entries keep a match each day.
  const dealing = (await manifest('riddle')).boards[0];
  expect(cadenceOf({ boards: [{ ...dealing, period: 'week' }] })).toBe('day');

  const saved = await a.as('maker')(
    `/games/weekly/content/${platformDay()}`,
    { content: 'Owls' },
    'PUT',
  );
  expect(saved.body, JSON.stringify(saved.body)).toMatchObject({ day: monday });
  expect((await a.as('maker')('/games/weekly/content')).body).toHaveLength(1);

  const one = await a.play('ann', 'weekly', ['enter', 'Hoot']);
  expect(one.observation).toMatchObject({ day: monday, state: { content: 'Owls' } });
  const open = await a.play('bo', 'weekly');
  const g = await a.visitor('v', 'weekly');
  await a.as('v')(`/matches/${g.id}/moves`, { move: ['enter', 'Tu-whit'], seq: 0 });

  vi.setSystemTime(end - 3 * 24 * HOUR);
  const ann = a.as('ann');
  expect((await ann('/games/weekly/today')).body).toMatchObject({
    day: monday,
    used: 1,
    match: { id: one.id },
    endsAt: end,
  });
  expect((await ann('/today')).body).toEqual({ weekly: { status: 'finished', rank: null } });
  expect((await ann('/matches', { game: 'weekly', fresh: true })).body.id).toBe(one.id);
  const late = await a.as('bo')(`/matches/${open.id}/moves`, { move: ['enter', 'Owl'], seq: 0 });
  expect(late.body.ok).toBe(true);
  a.cookies.v = (await signInFrom(a, 'cy', a.cookies.v, '/')).cookie;
  expect((await a.as('v')('/matches', { game: 'weekly' })).body).toMatchObject({
    id: g.id,
    ranked: true,
  });
  const live = a.app.services.get(BOARDS);
  expect((await live.sheet('weekly', await def('weekly'), a.ids.cy)).own).toBe('Tu-whit');

  vi.setSystemTime(end + HOUR);
  expect((await ann('/games/weekly/today')).body).toMatchObject({
    day: addDays(monday, 7),
    used: 0,
  });
});

it('tells later matches of a weekly round that the player entered, and counts each judgment', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const end = periodEnd('week')!;
  vi.setSystemTime(end - 5 * 24 * HOUR - 12 * HOUR);
  a.app.rankings.set('votes', votes(a.app.store));
  const live = a.app.services.get(BOARDS);
  b = live;
  const d = await def('snares');
  await put('snares', 'x', 'alpha', { group: 'a' }, platformDay());
  await put('snares', 'y', 'beta', { group: 'b' }, platformDay());
  const one = await a.play('ann', 'snares', ['enter', 'cat']);
  expect(one.observation.state.entered).toBe(false);
  const g = await a.visitor('v', 'snares');
  await a.as('v')(`/matches/${g.id}/moves`, { move: ['enter', 'dog'], seq: 0 });

  vi.setSystemTime(end - 3 * 24 * HOUR);
  await put('snares', 'z', 'eel', { group: 'e' }, platformDay());
  const two = await a.play('ann', 'snares', ['enter', 'fox']);
  expect(two.observation.state.entered).toBe(true);
  const s = await live.sheet('snares', d, a.ids.ann);
  expect(s.own).toMatchObject({ text: 'cat' });
  // More judgments than one deal holds.
  expect(s.entries).toHaveLength(3);

  // A guest hears it too, since signing in keeps the first entry.
  const next = (await a.as('v')('/matches', { game: 'snares' })).body;
  expect(next.observation.state.entered).toBe(true);
  vi.setSystemTime(end - 2 * 24 * HOUR);

  a.cookies.v = (await signInFrom(a, 'cy', a.cookies.v, '/')).cookie;
  const back = (await a.as('v')('/matches', { game: 'snares' })).body;
  expect(back.observation.state.entered).toBe(true);
  expect((await live.sheet('snares', d, a.ids.cy)).own).toMatchObject({ text: 'dog' });
});

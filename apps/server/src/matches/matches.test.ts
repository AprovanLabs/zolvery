import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineGame, refuse } from 'zolvery/guest';
import { CALENDAR } from 'zolvery/platform';
import { addDays, type Game, periodEnd, platformDay, RULES_FAILED } from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { rulesDigest } from '../core/catalog';
import { createMatches, MATCH_LIMITS, MATCHES } from './service';
import { arena } from './testing';

const score = defineGame({
  name: 'Score',
  settings: { hard: { type: 'toggle', label: 'Hard', default: false } },
  setup: ({ random }) => ({ n: 0, done: false, secret: random.int(0, 1e9) }),
  moves: {
    add(s, n: number) {
      if (typeof n !== 'number') refuse('Add a number');
      s.n += n;
    },
    stop(s) {
      s.done = true;
    },
  },
  view: (s) => ({ n: s.n }),
  end: (s) => (s.done ? { winners: [0] } : null),
  boards: { best: { title: 'Best', score: (s) => s.n } },
});

const variant = (o: object): Game => defineGame({ ...score, ...o } as any);

const daily = variant({
  daily: { content: ({ random }: any) => random.int(0, 1e9), attempts: 2 },
  setup: ({ content, settings }: any) => ({
    n: content,
    done: false,
    secret: Number(settings.hard),
  }),
  boards: { today: { title: 'Today', period: 'day', keep: 'first', score: (s: any) => s.n } },
});

const authored = defineGame({ ...daily, daily: { content: 'authored' } } as any);

const both = variant({
  seats: [1, 2],
  daily: { optional: true, content: () => 100 },
  setup: ({ content }: any) => ({ n: content ?? 0, done: false, secret: 0 }),
  turn: () => 0,
  bot: () => null,
  boards: {
    today: {
      title: 'Today',
      period: 'day',
      when: (_: any, f: any) => f.daily,
      score: (s: any) => s.n,
    },
    best: { title: 'Best', when: (_: any, f: any) => !f.daily, score: (s: any) => s.n },
  },
});

const duel = defineGame({
  name: 'Duel',
  seats: 2,
  setup: () => ({ turn: 1, hits: [0, 0] }),
  turn: (s) => s.turn,
  moves: {
    hit(s, _, { seat }) {
      s.hits[seat]++;
      s.turn = 1 - seat;
    },
  },
  end: (s) => (s.hits[0] === 2 ? { winners: [0] } : null),
  bot: () => ['hit'],
  boards: { wins: { title: 'Wins', keep: 'sum', score: (_, f) => (f.won ? 1 : 0) } },
});

// Seat 0 opens, everyone picks at once, then seat 1 leads.
const picks = defineGame({
  name: 'Picks',
  seats: 3,
  setup: () => ({ open: false, picked: [0, 0, 0], turn: 1 }),
  turn: (s) => {
    if (!s.open) return 0;
    return s.picked.includes(0) ? [0, 1, 2].filter((i) => !s.picked[i]) : s.turn;
  },
  moves: {
    open(s) {
      s.open = true;
    },
    pick(s, n: number, { seat }) {
      if (!s.open || s.picked[seat]) refuse("Can't pick now");
      s.picked[seat] = n;
    },
    lead(s, _, { seat }) {
      if (s.picked.includes(0)) refuse('Pick first');
      s.turn = (seat + 1) % 3;
    },
  },
  bot: (s, { seat }) => (!s.open ? ['open'] : s.picked[seat] ? ['lead'] : ['pick', 1]),
});

const hop = defineGame({
  name: 'Hop',
  setup: () => ({ n: 0, over: false }),
  moves: {},
  realtime: {
    rate: 10,
    maxSteps: 5,
    tick(s, inputs) {
      s.n += inputs.length;
      if (inputs.includes('stop')) s.over = true;
    },
  },
  end: (s) => (s.over ? { winners: [0] } : null),
  boards: { best: { title: 'Best', score: (s) => s.n } },
});

let a: Awaited<ReturnType<typeof arena>>;
const matches = () => a.app.services.get(MATCHES);
const game = async (slug: string) => (await a.app.catalog.get(slug))!;
const board = async (slug: string, id: string, who: string | null = null) =>
  (await a.as(who)(`/games/${slug}/boards/${id}`)).body;

beforeEach(async () => {
  a = await arena({ score, daily, authored, both, duel, picks, hop }, ['ann', 'bob']);
});
afterEach(async () => {
  vi.useRealTimers();
  await a.close();
});

describe('matches', () => {
  it('ranks finished matches and hides secrets', async () => {
    expect((await a.as(null)('/matches', { game: 'score' })).status).toBe(401);
    const ann = a.as('ann');
    const { body: m } = await ann('/matches', { game: 'score' });
    expect(m.observation.state).toEqual({ n: 0 });
    expect(JSON.stringify(m)).not.toContain((await matches().get(m.id))!.match!.seed);
    expect((await a.as('bob')(`/matches/${m.id}`)).status).toBe(404);
    expect((await a.as('bob')(`/matches/${m.id}/moves`, { move: ['stop'], seq: 0 })).status).toBe(
      404,
    );

    await a.play('ann', 'score', ['add', 5], ['stop']);
    await a.play('bob', 'score', ['add', 9], ['stop']);
    const b = await board('score', 'best', 'ann');
    expect(b.rows.map((r: any) => [r.rank, r.name, r.value])).toEqual([
      [1, 'Bob', 9],
      [2, 'Ann', 5],
    ]);
    expect(b.me.rank).toBe(2);
  });

  it('applies a repeated move once and refuses stale ones', async () => {
    const ann = a.as('ann');
    const { body: m } = await ann('/matches', { game: 'score' });
    const send = (move: unknown, seq: unknown) => ann(`/matches/${m.id}/moves`, { move, seq });
    const [x, y] = await Promise.all([send(['add', 2], 0), send(['add', 2], 0)]);
    expect(x.body.ok && y.body.ok).toBe(true);
    expect(y.body.match.observation.state.n).toBe(2);
    expect((await send(['add', 3], 0)).body.ok).toBe(false);
    expect((await send(['add', 'x'], 1)).body).toMatchObject({ ok: false, reason: 'Add a number' });
    expect((await send('junk', 1)).body.ok).toBe(false);
    expect((await send(['stop'], 'one')).status).toBe(400);
    await send(['stop'], 1);
    expect((await send(['stop'], 1)).body.ok).toBe(true);
    expect((await send(['stop'], 2)).body.ok).toBe(false);
    expect(await matches().log(m.id)).toHaveLength(2);
  });

  it('resumes an open match unless asked for another', async () => {
    const ann = a.as('ann');
    const open = async (o = {}) => (await ann('/matches', { game: 'score', ...o })).body;
    const [x, y] = await Promise.all([open(), open()]);
    expect(x.id).toBe(y.id);
    const z = await open({ fresh: true });
    expect(z.id).not.toBe(x.id);
    expect((await matches().get(x.id))!.status).toBe('closed');
    const w = await open({ settings: { hard: true } });
    expect(w.observation.settings).toEqual({ hard: true });
    expect((await ann('/matches', { game: 'score', settings: { no: 1 } })).status).toBe(400);
    expect((await ann('/matches', { game: 'score', seats: 3 })).status).toBe(400);
  });

  it('plays bots and keeps them off boards', async () => {
    const m = await a.play('ann', 'duel', ['hit'], ['hit']);
    expect(m.status).toBe('finished');
    expect(m.observation.seq).toBe(4);
    expect((await board('duel', 'wins')).rows).toHaveLength(1);
  });

  it('sends what a player saw while bots answered', async () => {
    const hidden = defineGame({
      ...duel,
      name: 'Hidden',
      view: (s: any, seat: number | null) => ({ mine: seat === null ? null : s.hits[seat] }),
    } as any);
    await a.publish('hidden', hidden);
    const ann = a.as('ann');
    const { body: m } = await ann('/matches', { game: 'hidden' });
    expect(m.steps).toEqual([{ seq: 0, turn: [1], state: { mine: 0 } }]);
    const r = await ann(`/matches/${m.id}/moves`, { move: ['hit'], seq: 1 });
    expect(r.body.match.steps).toEqual([{ seq: 2, turn: [1], state: { mine: 1 } }]);
    expect(JSON.stringify(r.body)).not.toContain((await matches().get(m.id))!.match!.seed);
  });

  it('survives republishing and replaces matches whose version is gone', async () => {
    await a.play('ann', 'daily', ['stop']);
    const old = (await a.as('bob')('/matches', { game: 'daily' })).body;
    const next = await a.publish('daily', daily);
    expect((await a.as('bob')('/matches', { game: 'daily' })).body.version).toBe(old.version);
    a.app.catalog.rules = (
      (rules) => async (v: string) =>
        v === old.version ? null : rules(v)
    )(a.app.catalog.rules);
    const again = (await a.as('bob')('/matches', { game: 'daily' })).body;
    expect(again.version).toBe(next.version);
    expect(again.today.used).toBe(1);
    expect((await board('daily', 'today')).total).toBe(1);
  });
});

describe('rebuilt games', () => {
  it('shows a renamed game by its current name in history', async () => {
    await a.play('ann', 'score', ['stop']);
    await a.publish('score', variant({ name: 'Tally' }));
    const h = (await a.as('ann')(`/players/${a.ids.ann}/matches`)).body;
    expect(h.matches[0]).toMatchObject({ game: 'score', title: 'Tally' });
  });

  it('carries matches over only while the rules are the same', async () => {
    const ann = a.as('ann');
    const old = await a.play('ann', 'daily', ['add', 1]);
    const other = await a.play('bob', 'score', ['add', 1]);
    const next = await a.publish('daily', daily);
    const changed = await a.publish('score', score);
    const rules = a.app.catalog.rules;
    a.app.catalog.rules = async (v) =>
      v === old.version || v === other.version ? null : v === next.version ? old.version : rules(v);
    await matches().carryOver();
    const again = (await ann('/matches', { game: 'daily' })).body;
    expect(again).toMatchObject({ id: old.id, version: next.version, frame: next.frame });
    expect(again.observation.state).toEqual(old.observation.state);
    const moved = await ann(`/matches/${old.id}/moves`, { move: ['stop'], seq: 1 });
    expect(moved.body.ok).toBe(true);
    const fresh = (await a.as('bob')('/matches', { game: 'score' })).body;
    expect(fresh.id).not.toBe(other.id);
    expect(fresh.version).toBe(changed.version);
  });

  it('carries matches over from rules an earlier compiler built', async () => {
    const ann = a.as('ann');
    const old = await a.play('ann', 'daily', ['add', 1]);
    const next = await a.publish('daily', daily);
    const later = await a.publish('daily', daily);
    const { rules, get } = a.app.catalog;
    let live = next;
    a.app.catalog.get = async (slug) => (slug === 'daily' ? live : get(slug));
    a.app.catalog.rules = async (v) => (v === live.version ? rules(v) : null);
    a.app.catalog.earlierRules = (v) => (v === next.version ? rulesDigest(old.version) : undefined);
    await matches().carryOver();
    expect((await ann('/matches', { game: 'daily' })).body).toMatchObject({
      id: old.id,
      version: next.version,
    });
    // The new version keeps its own digest for the rebuild after.
    live = later;
    a.app.catalog.rules = async (v) => (v === later.version ? next.version : null);
    await matches().carryOver();
    expect((await ann('/matches', { game: 'daily' })).body).toMatchObject({
      id: old.id,
      version: later.version,
    });
  });
});

describe('daily matches', () => {
  it('shares content and limits attempts', async () => {
    const ann = a.as('ann');
    const first = (await ann('/matches', { game: 'daily', settings: { hard: true } })).body;
    expect(first.observation.settings).toEqual({ hard: false });
    expect((await ann('/matches', { game: 'daily', fresh: true })).body.id).toBe(first.id);
    const other = await a.play('bob', 'daily', ['stop']);
    expect(other.observation.state).toEqual(first.observation.state);

    await ann(`/matches/${first.id}/moves`, { move: ['stop'], seq: 0 });
    expect((await ann('/matches', { game: 'daily' })).body.id).toBe(first.id);
    const second = await a.play('ann', 'daily', ['add', 1], ['stop']);
    expect(second.today.used).toBe(2);
    expect((await ann('/matches', { game: 'daily', fresh: true })).body.id).toBe(second.id);
    expect((await board('daily', 'today', 'ann')).me.value).toBe(first.observation.state.n);
    await expect(
      matches().create({ game: await game('daily'), seats: [{ player: a.ids.ann, name: 'Ann' }] }),
    ).rejects.toThrow(/attempts/);
  });

  it('describes an unfinished ranked match', async () => {
    const ann = a.as('ann');
    const find = async (who: string | null = 'ann', slug = 'both') =>
      (await a.as(who)(`/games/${slug}/unfinished`)).body;
    await a.play('ann', 'daily', ['add', 1]);
    expect(await find('ann', 'daily')).toBeNull();
    const setup = { game: 'both', daily: false, seats: 2, bot: 'hard', settings: { hard: true } };
    const { body: m } = await ann('/matches', setup);
    expect(await find()).toBeNull();
    await ann(`/matches/${m.id}/moves`, { move: ['add', 1], seq: 0 });
    expect(await find()).toEqual({
      id: m.id,
      seats: 2,
      bot: 'hard',
      settings: { hard: true },
      at: expect.any(Number),
    });
    expect(await find('bob')).toBeNull();
    expect(await find(null)).toBeNull();
    expect((await ann('/matches', setup)).body.id).toBe(m.id);
    await ann(`/matches/${m.id}/moves`, { move: ['stop'], seq: 1 });
    expect(await find()).toBeNull();
  });

  it('discards an unfinished ranked match without a result', async () => {
    const ann = a.as('ann');
    const setup = { game: 'both', daily: false, seats: 2, bot: 'hard', settings: { hard: true } };
    const { body: m } = await ann('/matches', setup);
    await ann(`/matches/${m.id}/moves`, { move: ['add', 1], seq: 0 });
    expect((await a.as('bob')(`/matches/${m.id}/close`, {})).status).toBe(404);
    expect((await a.as(null)(`/matches/${m.id}/close`, {})).status).toBe(401);
    expect((await ann('/games/both/unfinished')).body.id).toBe(m.id);

    expect((await ann(`/matches/${m.id}/close`, {})).status).toBe(200);
    expect((await ann(`/matches/${m.id}/close`, {})).status).toBe(200);
    expect((await ann('/games/both/unfinished')).body).toBeNull();
    expect(await matches().get(m.id)).toMatchObject({ status: 'closed', result: null });
    const { body: next } = await ann('/matches', setup);
    expect(next.id).not.toBe(m.id);

    // Daily matches and matches shared with others stay open.
    const { body: today } = await ann('/matches', { game: 'daily' });
    expect((await ann(`/matches/${today.id}/close`, {})).status).toBe(409);
    const shared = await matches().create({
      game: await game('both'),
      seats: [
        { player: a.ids.ann, name: 'Ann' },
        { player: a.ids.bob, name: 'Bob' },
      ],
    });
    expect((await ann(`/matches/${shared.id}/close`, {})).status).toBe(409);
    expect((await matches().get(shared.id))?.status).toBe('open');
  });

  it('summarizes today across games', async () => {
    const ann = a.as('ann');
    expect((await ann('/today')).body).toEqual({});
    await ann('/matches', { game: 'daily' });
    await a.play('ann', 'score', ['stop']);
    await a.play('ann', 'both', ['stop']);
    expect((await ann('/today')).body).toEqual({
      daily: { status: 'open', rank: null },
      both: { status: 'finished', rank: 1 },
    });
    expect((await a.as(null)('/today')).body).toEqual({});
  });

  it('allows a short grace period and scores on the starting day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const end = periodEnd('day')!;
    const day = platformDay();
    vi.setSystemTime(end - 1000);
    const ann = a.as('ann');
    const m = (await ann('/matches', { game: 'daily' })).body;
    const late = (await a.as('bob')('/matches', { game: 'daily' })).body;
    vi.setSystemTime(end + 60_000);
    expect((await ann(`/matches/${m.id}/moves`, { move: ['stop'], seq: 0 })).body.ok).toBe(true);
    expect((await board('daily', 'today')).total).toBe(0);
    expect((await ann(`/games/daily/boards/today?day=${day}`)).body.total).toBe(1);
    vi.setSystemTime(end + MATCH_LIMITS.graceMs);
    expect(
      (await a.as('bob')(`/matches/${late.id}/moves`, { move: ['stop'], seq: 0 })).body.ok,
    ).toBe(false);
    expect((await ann('/games/daily/today')).body.used).toBe(0);
  });

  it('takes private content from the author', async () => {
    const day = platformDay();
    const path = `/games/authored/content/${day}`;
    expect((await a.as('ann')('/matches', { game: 'authored' })).status).toBe(404);
    expect((await a.as('ann')('/games/authored/today')).body.available).toBe(false);
    expect((await a.as('ann')(path, { content: 7 }, 'PUT')).status).toBe(403);
    expect((await a.as('mod')(path, { content: 7 }, 'PUT')).status).toBe(403);
    const maker = a.as('maker');
    expect((await maker('/games/authored/content/2000-01-01', { content: 7 }, 'PUT')).status).toBe(
      400,
    );
    expect((await maker(path, { content: 7 }, 'PUT')).status).toBe(200);
    expect((await maker('/games/authored/content')).body).toEqual([{ day, content: 7 }]);
    expect((await a.as('ann')('/games/authored/content')).status).toBe(403);
    expect((await a.play('ann', 'authored')).observation.state.n).toBe(7);
    expect((await maker(path, { content: 8 }, 'PUT')).status).toBe(409);
    expect((await maker(path, {}, 'DELETE')).status).toBe(409);
  });

  it('runs seed-only dailies and keeps practice off the server', async () => {
    const g = await a.publish('seeded', variant({ daily: {} }));
    expect((await a.play('ann', 'seeded', ['stop'])).daily).toBe(true);
    await expect(matches().content.set(g, platformDay(), 1)).rejects.toThrow(/use content/);
    expect((await a.as('ann')('/matches', { game: 'daily', daily: false })).status).toBe(400);
  });

  it('offers ordinary matches beside an optional daily one', async () => {
    const ann = a.as('ann');
    const d = (await ann('/matches', { game: 'both' })).body;
    expect(d).toMatchObject({ daily: true, observation: { daily: true, state: { n: 100 } } });
    const free = (await ann('/matches', { game: 'both', daily: false })).body;
    expect(free).toMatchObject({ daily: false, observation: { state: { n: 0 } } });
    expect(free.today.used).toBe(1);
    expect((await matches().get(free.id))!.match!.seed).not.toBe(
      (await matches().get(d.id))!.match!.seed,
    );
    expect((await ann('/matches', { game: 'both', daily: true })).body.id).toBe(d.id);
    expect((await ann('/matches', { game: 'both', daily: true, seats: 2 })).status).toBe(400);
    await ann(`/matches/${free.id}/moves`, { move: ['stop'], seq: 0 });
    await ann(`/matches/${d.id}/moves`, { move: ['stop'], seq: 0 });
    expect((await board('both', 'best')).rows[0].value).toBe(0);
    expect((await board('both', 'today')).rows[0].value).toBe(100);
    const again = (await ann('/matches', { game: 'both', daily: false, fresh: true })).body;
    expect(again.status).toBe('open');
    const table = await matches().create({
      game: await game('both'),
      seats: [
        { player: a.ids.ann, name: 'Ann' },
        { player: a.ids.bob, name: 'Bob' },
      ],
    });
    expect(table.daily).toBe(false);
  });
});

describe('services', () => {
  const pair = () => [
    { player: a.ids.ann, name: 'Ann' },
    { player: a.ids.bob, name: 'Bob' },
  ];

  it('runs shared matches and tells subscribers', async () => {
    const m = await matches().create({ game: await game('duel'), seats: pair() });
    const seen: number[] = [];
    const done: string[] = [];
    const off = matches().subscribe(m.id, async (r) => {
      seen.push(r.match!.seq);
    });
    matches().onFinish(async (r) => {
      done.push(r.id);
    });
    expect((await matches().move(m.id, a.ids.ann, ['hit'])).ok).toBe(false);
    await expect(matches().move(m.id, 'eve', ['hit'])).rejects.toThrow();
    expect((await matches().observe(m, null)).me).toBeNull();
    for (const p of ['bob', 'ann', 'bob', 'ann']) await matches().move(m.id, a.ids[p], ['hit']);
    off();
    expect(seen).toEqual([1, 2, 3, 4]);
    expect(done).toEqual([m.id]);
    expect(await matches().current('duel', a.ids.ann)).toBeNull();
    expect(await matches().stats('duel')).toEqual({ started: 1, finished: 1, players: 2 });

    await a.remove('ann');
    expect((await matches().get(m.id))!.seats[0]).toMatchObject({
      player: null,
      name: 'Former player',
    });
    expect((await matches().history(a.ids.bob)).played).toBe(1);
    expect((await board('duel', 'wins')).rows.map((r: any) => r.player)).toEqual([a.ids.bob]);
  });

  it('accepts moves that seats send at the same time', async () => {
    const seats = [...pair(), { player: null, name: 'Bot', bot: 'easy' as const }];
    const m = await matches().create({ game: await game('picks'), seats });
    const send = (p: string, move: unknown, seq: number) =>
      matches().move(m.id, a.ids[p], move, seq);
    await send('ann', ['open'], 0);
    const all = await Promise.all([send('ann', ['pick', 1], 2), send('bob', ['pick', 2], 2)]);
    expect(all.map((r) => r.ok)).toEqual([true, true]);
    // A retry of the late move applies once, and a second choice is refused.
    expect((await send('bob', ['pick', 2], 2)).ok).toBe(true);
    expect((await send('bob', ['pick', 3], 2)).ok).toBe(false);
    expect((await send('bob', ['lead'], 9)).ok).toBe(false);
    expect((await send('bob', ['pick', 3], 3)).reason).toMatch(/moved on/);
    expect((await matches().get(m.id))!.match!.state).toMatchObject({ picked: [1, 2, 1] });
    expect(await matches().log(m.id)).toHaveLength(4);
  });

  it('lets a bot lead after moving beside others', async () => {
    const opener = defineGame({
      ...picks,
      moves: {
        ...picks.moves,
        open(s: any) {
          s.open = true;
          s.picked[0] = 1;
        },
      },
    } as any);
    const seats = [
      pair()[0],
      { player: null, name: 'B1', bot: 'easy' as const },
      { player: null, name: 'B2', bot: 'easy' as const },
    ];
    const m = await matches().create({ game: await a.publish('opener', opener), seats });
    const r = await matches().move(m.id, a.ids.ann, ['open'], 0);
    expect(r.record.match).toMatchObject({ seq: 5, turn: [0] });
  });

  describe('long runs of bot moves', () => {
    // Seat 0 opens, then the bots play `length` moves and either end or hand back.
    const marathon = defineGame({
      name: 'Marathon',
      seats: 3,
      settings: {
        length: { type: 'number', label: 'Length', min: 0, max: 5000, default: 130 },
        back: { type: 'toggle', label: 'Back', default: false },
        first: { type: 'toggle', label: 'First', default: false },
        fail: { type: 'toggle', label: 'Fail', default: false },
      },
      setup: ({ settings: o }) => ({
        n: 0,
        open: !!o.first,
        length: Number(o.length),
        back: !!o.back,
        fail: !!o.fail,
      }),
      turn: (s) => (!s.open || s.n >= s.length ? 0 : 1 + (s.n % 2)),
      moves: {
        open(s) {
          s.open = true;
        },
        go(s) {
          if (s.fail && s.n > 70) throw new Error('broken');
          s.n++;
        },
      },
      end: (s) => (!s.back && s.n >= s.length ? { winners: [0] } : null),
      bot: () => ['go'],
      boards: { best: { title: 'Best', score: (s) => s.n } },
    });
    const was = { ...MATCH_LIMITS };
    beforeEach(async () => {
      Object.assign(MATCH_LIMITS, { botPauseMs: 5, retryMs: 5, botRun: 200 });
      await a.publish('marathon', marathon);
    });
    afterEach(() => void Object.assign(MATCH_LIMITS, was));
    const start = async (settings: Record<string, number | boolean> = {}) =>
      matches().create({
        game: await game('marathon'),
        settings,
        seats: [
          pair()[0],
          { player: null, name: 'B1', bot: 'easy' as const },
          { player: null, name: 'B2', bot: 'easy' as const },
        ],
      });
    const rested = (id: string) =>
      vi.waitFor(async () => {
        const r = (await matches().get(id))!;
        expect(r.botting).toBe(false);
        return r;
      });

    it('plays on in the background and scores the end', async () => {
      const m = await start();
      const seen: number[] = [];
      matches().subscribe(m.id, async (r) => {
        seen.push(r.match!.seq);
      });
      const out = (await a.as('ann')(`/matches/${m.id}/moves`, { move: ['open'], seq: 0 })).body;
      expect(out).toMatchObject({ ok: true, match: { botting: true, status: 'open' } });
      expect(out.match.observation.seq).toBe(51);
      const end = await rested(m.id);
      expect(end).toMatchObject({ status: 'finished', match: { seq: 131 } });
      // Subscribers hear of a change just after the store shows it.
      await vi.waitFor(() => expect(seen).toEqual([51, 101, 131]));
      expect(await matches().log(m.id)).toHaveLength(131);
      expect((await board('marathon', 'best')).rows[0].value).toBe(130);
      expect((await a.as('ann')(`/matches/${m.id}`)).body.botting).toBeUndefined();
    });

    it('stops when a person may act, and resumes after a restart', async () => {
      MATCH_LIMITS.botPauseMs = 60_000;
      const m = await start({ first: true, back: true });
      expect(m).toMatchObject({ botting: true, match: { seq: 50 } });
      MATCH_LIMITS.botPauseMs = 5;
      // A second service over the same store stands in for a restart.
      const again = await createMatches(a.app);
      await again.sweep();
      expect((await rested(m.id)).match).toMatchObject({ seq: 130, turn: [0] });
    });

    it('closes matches whose bots never stop or fail', async () => {
      const errors: string[] = [];
      matches().onError(async (e) => {
        errors.push(e.message);
      });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const endless = await start({ first: true, length: 5000 });
      expect((await rested(endless.id)).status).toBe('closed');
      expect(errors).toEqual(['Bots played on without end']);
      const broken = await start({ first: true, fail: true });
      expect((await rested(broken.id)).status).toBe('closed');
      expect(errors).toHaveLength(2);
      vi.restoreAllMocks();
    });

    it('lets a forfeit end the run', async () => {
      MATCH_LIMITS.botPauseMs = 30;
      const m = await start({ first: true });
      await matches().forfeit(m.id, a.ids.ann);
      await new Promise((r) => setTimeout(r, 80));
      expect(await matches().get(m.id)).toMatchObject({
        status: 'finished',
        botting: false,
        result: { forfeit: 0 },
      });
    });
  });

  it('replays real-time inputs', async () => {
    const seats = [pair()[0]];
    const m = await matches().create({ game: await game('hop'), seats });
    expect(m.mode).toBe('replay');
    await expect(matches().move(m.id, a.ids.ann, ['x'])).rejects.toThrow();
    await matches().advance(m.id, [['a']], 0);
    await expect(matches().advance(m.id, [['a']], 0)).rejects.toThrow(/moved on/);
    expect((await matches().advance(m.id, [['stop']], 1)).status).toBe('finished');
    expect((await board('hop', 'best')).rows[0].value).toBe(2);
    const long = await matches().create({ game: await game('hop'), seats });
    expect((await matches().advance(long.id, [[], [], [], [], []])).result).toEqual({
      winners: [],
      label: "Time's up",
    });
  });

  it('reports history and streaks, and drops old logs', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const t = Date.now();
    for (const back of [3, 1, 0]) {
      vi.setSystemTime(t - back * 86400_000);
      await a.play('ann', 'score', ['stop']);
    }
    const h = (await a.as('ann')(`/players/${a.ids.ann}/matches`)).body;
    expect(h).toMatchObject({ played: 3, won: 3, streak: 2 });
    expect(h.matches[0]).toMatchObject({ title: 'Score', day: platformDay(t), won: true });
    expect((await a.as(null)(`/players/${a.ids.ann}/matches`)).body.played).toBe(3);
    expect((await a.as(null)('/players/nobody/matches')).status).toBe(404);
    expect((await matches().history(a.ids.ann, { only: ['duel'] })).played).toBe(0);
    const idle = await a.play('ann', 'score');
    vi.setSystemTime(t + MATCH_LIMITS.keepMs + 86400_000);
    await matches().sweep();
    expect((await matches().get(idle.id))!.status).toBe('closed');
    expect(await matches().get(h.matches[0].id)).toMatchObject({ match: null, status: 'finished' });
    expect(await matches().log(h.matches[0].id)).toEqual([]);
    expect((await matches().history(a.ids.ann)).played).toBe(3);
  });

  it('filters history and counts matches', async () => {
    const m = await a.play('ann', 'score', ['stop']);
    const open = await a.play('ann', 'score');
    expect((await matches().current('score', a.ids.ann))?.id).toBe(open.id);
    expect((await matches().current('score', a.ids.ann, false))?.id).toBe(open.id);
    expect(await matches().current('score', a.ids.ann, true)).toBeNull();
    expect(await matches().count(a.ids.ann, 0)).toEqual({ all: 2, recent: 2 });
    expect(await matches().count(a.ids.ann, Date.now() + 60_000)).toEqual({ all: 2, recent: 0 });

    const h = async (o: Parameters<ReturnType<typeof matches>['history']>[1]) =>
      matches().history(a.ids.ann, o);
    expect((await h({ game: 'score', only: ['duel', 'score'] })).played).toBe(1);
    expect((await h({ game: 'duel' })).played).toBe(0);
    expect(await h({ only: [] })).toMatchObject({ played: 0, matches: [] });
    const [{ endedAt }] = (await h({})).matches;
    expect((await h({ before: endedAt! })).matches).toHaveLength(0);
    expect((await h({ before: endedAt! + 0.5 })).matches[0].id).toBe(m.id);
    const path = `/players/${a.ids.ann}/matches?before=`;
    expect((await a.as(null)(`${path}1e300`)).body.matches).toHaveLength(1);
    expect((await a.as(null)(`${path}-Infinity`)).body.matches).toHaveLength(0);

    expect((await h({ casual: true })).matches).toEqual([]);
    const c = await matches().create({ game: await game('duel'), seats: pair(), casual: true });
    await matches().forfeit(c.id, a.ids.bob);
    expect((await h({ casual: true })).matches[0].with).toEqual(['Bob']);
    await a.remove('bob');
    expect((await h({ casual: true })).matches[0].with).toEqual(['Former player']);
  });

  it('orders matches made in the same millisecond by when they were made', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const day = platformDay();
    const g = await game('daily');
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const m = await matches().create({ game: g, seats: [pair()[0]] });
      await matches().move(m.id, a.ids.ann, ['stop']);
      ids.push(m.id);
    }
    // Two replays of one entry can't coexist through `create`, so make them by hand.
    const { store } = a.app;
    await store.run('UPDATE matches SET casual = 1 WHERE id IN (?, ?)', ...ids);
    await store.run("UPDATE matches SET status = 'closed' WHERE id = ?", ids[0]);
    const order = async (...keys: string[]) =>
      (await matches().progress('daily', CALENDAR, a.ids.ann, keys)).map((r) => r.status);
    const latest = async () => (await matches().archived('daily', CALENDAR, a.ids.ann, day))?.id;
    expect(await order(day, addDays(day, -1))).toEqual(['closed', 'finished']);
    expect(await latest()).toBe(ids[1]);
    // Swapping the order of arrival swaps both answers, whatever the ids are.
    await store.run('UPDATE matches SET arrival = arrival + 10 WHERE id = ?', ids[0]);
    expect(await order(day)).toEqual(['finished', 'closed']);
    expect(await latest()).toBe(ids[0]);
    expect(await order()).toEqual([]);
  });

  it('prefers current names', async () => {
    await a.play('ann', 'score', ['stop']);
    await a.as('ann')('/account/name', { name: 'Annie' });
    expect((await board('score', 'best')).rows[0].name).toBe('Annie');
    await a.remove('ann');
    expect(
      (await a.app.services.get(BOARDS).overview('score', (await game('score')).manifest))[0].total,
    ).toBe(0);
  });
});

describe('guards', () => {
  afterEach(() => vi.restoreAllMocks());
  const broken = { status: 422, body: { error: RULES_FAILED } };

  it('keeps the details of rule failures from players', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const heard: string[] = [];
    matches().onError(async (e) => {
      heard.push(e.message);
    });
    await a.publish(
      'leaky',
      variant({
        setup: () => ({ n: 0, done: false, secret: 4242 }),
        moves: {
          boom(s: any) {
            throw new Error(`secret ${s.secret}`);
          },
          range(s: any, _: any, { random }: any) {
            random.int(s.secret, 1);
          },
          hide(s: any) {
            s.n = 1;
          },
        },
        view: (s: any) => {
          if (s.n) throw new Error(`view ${s.secret}`);
          return { n: s.n };
        },
      }),
    );
    const ann = a.as('ann');
    const m = await a.play('ann', 'leaky');
    const send = (name: string) => ann(`/matches/${m.id}/moves`, { move: [name], seq: 0 });
    expect(await send('boom')).toEqual(broken);
    expect(await send('range')).toEqual(broken);
    expect(await send('hide')).toEqual(broken);
    expect(await ann(`/matches/${m.id}`)).toEqual(broken);
    expect(heard).toContain('secret 4242');
    expect(logged).toHaveBeenCalled();

    await a.publish('dud', variant({ setup: () => JSON.parse('4242x') }));
    expect(await ann('/matches', { game: 'dud' })).toEqual(broken);
    await a.publish(
      'cheat',
      defineGame({
        ...duel,
        moves: { hit: () => refuse('secret 4242') },
      } as any),
    );
    expect(await ann('/matches', { game: 'cheat' })).toEqual(broken);
  });

  it('still tells authors why content was refused', async () => {
    await a.publish(
      'picky',
      defineGame({
        ...authored,
        setup: () => {
          throw new Error('Needs a word');
        },
      } as any),
    );
    const r = await a.as('maker')(`/games/picky/content/${platformDay()}`, { content: 1 }, 'PUT');
    expect(r).toEqual({ status: 422, body: { error: 'Needs a word' } });
  });

  it('runs the rules once for each view of a match', async () => {
    let runs = 0;
    await a.publish('seen', variant({ view: (s: any) => ({ n: s.n, runs: ++runs }) }));
    const ann = a.as('ann');
    const m = await a.play('ann', 'seen');
    const before = runs;
    const again = await Promise.all([1, 2, 3].map(() => ann(`/matches/${m.id}`)));
    for (const r of again) expect(r.body.observation).toEqual(m.observation);
    expect(runs).toBe(before);
    const moved = await ann(`/matches/${m.id}/moves`, { move: ['add', 1], seq: 0 });
    expect(moved.body.match.observation.state.n).toBe(1);
    expect(runs).toBe(before + 1);

    const d = await a.play('ann', 'duel');
    const spy = vi.spyOn(await matches().rules(d.version), 'call');
    expect((await ann(`/matches/${d.id}`)).body.observation.state).toEqual({
      turn: 0,
      hits: [0, 1],
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('bounds the moves logged for one match', async () => {
    await a.publish('loose', variant({ moves: { go() {} } }));
    const m = await a.play('ann', 'loose');
    const pad = ['go', 'x'.repeat(16_000)];
    let out = await matches().move(m.id, a.ids.ann, pad);
    for (let i = 0; i < 20 && out.ok; i++) out = await matches().move(m.id, a.ids.ann, pad);
    expect(out).toMatchObject({ ok: false, reason: 'This game has gone on too long' });
    expect(JSON.stringify(await matches().log(m.id)).length).toBeLessThan(
      MATCH_LIMITS.logChars + 2000,
    );
  });

  it('drops the oldest state once a player keeps too much', async () => {
    const was = MATCH_LIMITS.keptChars;
    MATCH_LIMITS.keptChars = 80_000;
    try {
      await a.publish(
        'big',
        variant({ setup: () => ({ n: 0, done: false, secret: 'x'.repeat(30_000) }) }),
      );
      const today = await a.play('ann', 'daily', ['stop']);
      const theirs = await a.play('bob', 'big', ['stop']);
      const first = await a.play('ann', 'big', ['stop']);
      const second = await a.play('ann', 'big');
      const third = await a.play('ann', 'big', ['stop']);
      const kept = async (m: { id: string }) => !!(await matches().get(m.id))!.match;
      expect(await matches().get(first.id)).toMatchObject({ status: 'finished' });
      expect(await kept(first)).toBe(false);
      expect(await matches().log(first.id)).toEqual([]);
      expect(await kept(second)).toBe(true);
      const fourth = await a.play('ann', 'big');
      const fifth = await a.play('ann', 'big');
      const sixth = await a.play('ann', 'big');
      // Matches that expire idle are trimmed too.
      await a.app.store.run("UPDATE matches SET expires = ? WHERE status = 'open'", Date.now());
      await matches().sweep();
      for (const m of [second, third, fourth]) expect(await kept(m)).toBe(false);
      for (const m of [today, theirs, fifth, sixth]) expect(await kept(m)).toBe(true);
      expect((await matches().history(a.ids.ann)).played).toBe(3);
    } finally {
      MATCH_LIMITS.keptChars = was;
    }
  });
});

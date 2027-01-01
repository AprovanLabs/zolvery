import { describe, expect, it, vi } from 'vitest';
import type { Setting } from '../api';
import { defineGame, refuse } from '../core';
import { play } from '../test';
import { chachaBlock } from './chance';
import {
  allowsDirect,
  bridgeFor,
  CARRY_ON,
  chance,
  createLocalHost,
  deriveSeed,
  directRules,
  forfeit,
  hasTables,
  isDaily,
  isDay,
  lateMove,
  matchKinds,
  msLeftInDay,
  newSeed,
  periodEnd,
  periodKey,
  platformDay,
  playsSideways,
  rankBy,
  ranks,
  sandboxRules,
  takesContent,
} from './index';

const seed = 'ab'.repeat(32);

const dice = defineGame({
  name: 'Dice',
  seats: [1, 3],
  daily: { content: ({ random }) => ({ goal: random.int(10, 12) }) },
  setup: ({ seats, content }) => ({
    totals: Array(seats).fill(0) as number[],
    turn: 0,
    goal: content.goal as number,
    secret: 7,
  }),
  turn: (s) => s.turn,
  moves: {
    roll(s, bad: boolean, { random, seat }) {
      s.totals[seat] += random.die();
      if (bad) refuse('Nope');
      s.turn = (s.turn + 1) % s.totals.length;
    },
  },
  view: (s, seat) => ({ ...s, secret: seat === 0 ? s.secret : 0 }),
  end: (s) => {
    const w = s.totals.findIndex((t) => t >= s.goal);
    return w < 0 ? null : { winners: [w] };
  },
  bot: () => ['roll', false],
  boards: {
    best: { title: 'Best', score: (s, f) => s.totals[f.seat], tiebreak: () => 2 },
    fast: { title: 'Fast', score: 'time', when: (_, f) => f.won },
    crowd: { title: 'Crowd', entry: () => 'hi', votes: { range: [1, 5], perPlayer: 3 } },
  },
});

describe('chance', () => {
  it('matches the RFC 8439 block', () => {
    const key = new Uint32Array(new Uint8Array(Array.from({ length: 32 }, (_, i) => i)).buffer);
    const nonce = new Uint32Array(new Uint8Array([0, 0, 0, 9, 0, 0, 0, 0x4a, 0, 0, 0, 0]).buffer);
    expect(chachaBlock(key, 1, nonce)[0]).toBe(0xe4e7f110);
  });

  it('resumes from a cursor and stays in range', async () => {
    const a = chance(seed);
    a.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    const b = chance(seed, a.cursor);
    expect(b.next()).toBe(a.next());
    for (let i = 0; i < 200; i++) {
      const d = a.die();
      expect(d >= 1 && d <= 6).toBe(true);
    }
    expect(() => a.pick([])).toThrow();
    expect(newSeed()).toMatch(/^[0-9a-f]{64}$/);
    expect(await deriveSeed('k', 'a', 'b')).not.toBe(await deriveSeed('k', 'ab'));
  });
});

describe('day', () => {
  it('turns over at midnight in Tokyo', () => {
    const t = Date.parse('2026-12-30T15:00:00Z');
    expect(platformDay(t - 1)).toBe('2026-12-30');
    expect(platformDay(t)).toBe('2026-12-31');
    expect(msLeftInDay(t - 5)).toBe(5);
    expect(isDay('2028-02-29')).toBe(true);
    expect(isDay('2026-02-29')).toBe(false);
    expect(periodKey('week', '2026-12-30')).toBe('w2026-12-28');
    expect(periodKey('month', '2026-12-30')).toBe('2026-12');
    expect(periodKey({ from: '2026-01-01', to: '2026-01-31' }, '2026-02-01')).toBeNull();
    expect(periodEnd('day', t - 5)).toBe(t);
    expect(periodEnd('month', t - 5)).toBe(t + 86400_000);
    expect(periodEnd('week', t - 5)).toBe(Date.parse('2027-01-03T15:00:00Z'));
    expect(periodEnd({ from: '2026-12-01', to: '2026-12-30' }, t - 5)).toBe(t);
    expect(periodEnd('all', t)).toBeNull();
  });
});

describe('engine', () => {
  it('describes a game with defaults', async () => {
    const { manifest } = await play(dice);
    expect(manifest).toMatchObject({
      seats: { min: 1, max: 3 },
      shared: false,
      hasBot: true,
      daily: { attempts: 1 },
    });
    expect(manifest.boards[1]).toMatchObject({
      order: 'asc',
      format: 'duration',
      ranking: 'points',
    });
    expect(manifest.boards[2]).toMatchObject({
      kind: 'votes',
      ranking: 'votes',
      votes: { tally: 'sum' },
    });
  });

  it('keeps an optional description on each kind of setting', async () => {
    const description = 'What it does.';
    const settings: Record<string, Setting> = {
      a: {
        type: 'choice',
        label: 'A',
        description,
        options: [{ value: 'x', label: 'X' }],
        default: 'x',
      },
      b: { type: 'number', label: 'B', description, min: 1, max: 3, default: 2 },
      c: { type: 'toggle', label: 'C', description, default: false },
      d: { type: 'toggle', label: 'D', default: true },
    };
    const { manifest } = await play(
      defineGame({ name: 'x', settings, setup: () => ({}), moves: {} }),
    );
    expect(manifest.settings).toEqual(settings);
    expect(manifest.settings.d).not.toHaveProperty('description');
  });

  it('rejects broken definitions', async () => {
    const bad = (def: object) =>
      play(defineGame({ name: 'x', setup: () => ({}), moves: {}, ...def }));
    await expect(bad({ name: '' })).rejects.toThrow(/name/);
    await expect(bad({ seats: 40 })).rejects.toThrow(/seat/);
    await expect(bad({ turn: () => 5 })).rejects.toThrow(/seat/);
    await expect(bad({ boards: { a: { title: 'A' } } })).rejects.toThrow(/score/);
    const long = { type: 'toggle', label: 'A', description: 'x'.repeat(161), default: true };
    await expect(bad({ settings: { a: long } })).rejects.toThrow(/description of a/);
  });

  it('discards state and chance on refusal', async () => {
    const a = await play(dice);
    const b = await play(dice);
    expect(await a.refused(['roll', true])).toBe('Nope');
    expect(await a.refused(['toString'])).toBe('Unknown move');
    await a.move(['roll', false]);
    await b.move(['roll', false]);
    expect(a.match).toEqual(b.match);
  });

  it('hides state and produces entries for people only', async () => {
    const m = await play(dice, { seats: [null, 'easy'], content: { goal: 3 } });
    expect((await m.view(1)).secret).toBe(0);
    await m.autoplay();
    const entries = await m.entries();
    expect(entries.every((e) => e.seat === 0)).toBe(true);
    expect(entries.map((e) => e.kind)).toContain('votes');
  });

  it('offers an optional daily match beside ordinary play', async () => {
    const both = defineGame({
      name: 'Both',
      seats: [1, 2],
      daily: { optional: true, content: () => 'today' },
      setup: ({ daily, content }) => ({ daily, content }),
      moves: {},
      end: () => ({ winners: [0] }),
      boards: { today: { title: 'Today', when: (_, f) => f.daily, score: () => 1 } },
    });
    const solo = await play(both);
    expect(solo.manifest.daily).toEqual({ attempts: 1, generated: true, optional: true });
    expect(solo.state).toEqual({ daily: true, content: 'today' });
    expect(await solo.entries()).toHaveLength(1);
    for (const options of [{ daily: false }, { seats: 2 }]) {
      const free = await play(both, options);
      expect(free.state).toEqual({ daily: false, content: null });
      expect(await free.entries()).toEqual([]);
    }
    await expect(play(both, { seats: 2, daily: true })).rejects.toThrow(/one seat/);
    const seats = [{ name: 'Me', bot: null }];
    expect(isDaily(solo.manifest, { seats })).toBe(true);
    const host = await createLocalHost(directRules(both), solo.manifest, {
      seed,
      day: '2026-01-01',
      seats,
    });
    expect(host.get().daily).toBe(false);
    host.close();
  });

  it('finds which kinds of match can reach each board', async () => {
    const when = (fn: (s: any, f: any) => boolean) => ({ title: 'B', when: fn, score: () => 1 });
    const m = await play(
      defineGame({
        name: 'Reach',
        seats: [1, 4],
        daily: { optional: true },
        setup: () => ({ n: 1 }),
        moves: {},
        bot: () => null,
        boards: {
          any: { title: 'Any', score: () => 1 },
          won: when((_, f) => f.won),
          day: when((_, f) => f.daily),
          many: when((_, f) => f.humans >= 3),
          state: when((s) => s.n > 0),
          keys: when((s) => Object.keys(s).length > 0),
          mixed: when((s, f) => !f.daily && s.n > 0),
          label: when((_, f) => f.result.label === 'x'),
          never: when(() => false),
        },
      }),
    );
    expect(Object.fromEntries(m.manifest.boards.map((b) => [b.id, b.only]))).toEqual({
      day: ['daily'],
      many: ['online'],
      mixed: ['solo', 'online'],
      never: [],
    });
    expect(ranks(m.manifest, 'solo')).toBe(true);
    expect(hasTables(m.manifest)).toBe(true);
    const only = { ...m.manifest, boards: m.manifest.boards.filter((b) => b.id === 'many') };
    expect([ranks(only, 'solo'), ranks(only, 'online')]).toEqual([false, true]);
  });

  it('keeps online-only games to online tables', async () => {
    const g = {
      name: 'Table',
      seats: [4, 6] as [number, number],
      onlineOnly: true,
      setup: () => ({}),
      moves: {},
      bot: () => null,
      boards: {
        any: { title: 'Any', score: () => 1 },
        alone: { title: 'Alone', score: () => 1, when: (_: any, f: any) => f.humans === 1 },
      },
    };
    const { manifest } = await play(defineGame(g));
    expect(manifest).toMatchObject({ onlineOnly: true, shared: false, hasBot: true });
    expect(manifest.boards.map((b) => b.only)).toEqual([['online'], []]);
    expect([ranks(manifest, 'solo'), ranks(manifest, 'online')]).toEqual([false, true]);
    await expect(play(defineGame({ ...g, seats: 1 }))).rejects.toThrow(/two or more seats/);
    await expect(play(defineGame({ ...g, daily: {} }))).rejects.toThrow(/daily/);
    await expect(play(defineGame({ ...g, shared: true }))).rejects.toThrow(/share/);
    expect('onlineOnly' in (await play(dice)).manifest).toBe(false);
  });

  it('lets games add sideways play to upright play', async () => {
    const g = { name: 'Wide', setup: () => ({}), moves: {} };
    const wide = (await play(defineGame({ ...g, orientation: 'any' }))).manifest;
    expect(wide.orientation).toBe('any');
    expect(playsSideways(wide)).toBe(true);
    for (const orientation of [undefined, 'portrait'] as const) {
      const { manifest } = await play(defineGame({ ...g, orientation }));
      expect('orientation' in manifest).toBe(false);
      expect(playsSideways(manifest)).toBe(false);
    }
    await expect(play(defineGame({ ...g, orientation: 'landscape' as any }))).rejects.toThrow(
      /every game plays upright/,
    );
  });

  it('marks games whose table matches stay on the server', async () => {
    const g = {
      name: 'Secrets',
      seats: [3, 6] as [number, number],
      serverHosted: true,
      setup: () => ({}),
      moves: {},
      view: () => ({}),
      bot: () => null,
    };
    const { manifest } = await play(defineGame(g));
    expect(manifest.serverHosted).toBe(true);
    expect(allowsDirect(manifest)).toBe(false);
    expect(matchKinds(manifest)).toEqual(['solo', 'online']);
    await expect(play(defineGame({ ...g, view: undefined }))).rejects.toThrow(/needs a view/);
    await expect(play(defineGame({ ...g, seats: 1 }))).rejects.toThrow(/two or more seats/);
    await expect(play(defineGame({ ...g, serverHosted: 'yes' as any }))).rejects.toThrow(
      /true or false/,
    );
    const plain = (await play(dice)).manifest;
    expect('serverHosted' in plain).toBe(false);
    expect(allowsDirect(plain)).toBe(true);
  });

  it('carries on without the seats holding up a match', async () => {
    const g = {
      name: 'Together',
      seats: 3,
      serverHosted: true,
      setup: () => ({ done: [] as number[], skipped: [] as number[], by: -1 }),
      turn: (s: { done: number[] }) => [0, 1, 2].filter((i) => !s.done.includes(i)),
      moves: {
        go(s: { done: number[] }, _: unknown, { seat }: { seat: number }) {
          s.done.push(seat);
        },
      },
      view: (s: unknown) => s,
      carryOn: {
        play(s: any, absent: number[], { seat }: { seat: number }) {
          if (s.skipped.length) refuse('Not twice');
          s.skipped = absent;
          s.by = seat;
          s.done = [];
        },
      },
    } as any;
    const m = await play(defineGame(g));
    expect(m.manifest.carryOn).toBe(60);
    await expect(m.carryOn()).rejects.toThrow(/No seat/);
    await m.move(['go'], 1);
    const before = m.match.seq;
    await expect(m.carryOn(0)).rejects.toThrow(/your turn/);
    await m.carryOn();
    expect(m.state).toEqual({ done: [], skipped: [0, 2], by: 1 });
    expect(
      lateMove(m.match, 0, ['go'], before, [{ seat: 1, move: JSON.stringify([CARRY_ON]) }]),
    ).toBe('stale');
    await m.move(['go'], 1);
    await expect(m.carryOn()).rejects.toThrow(/Not twice/);
    const make = (o: object) => play(defineGame({ ...g, ...o }));
    await expect(make({ serverHosted: false })).rejects.toThrow(/serverHosted/);
    await expect(make({ turn: undefined })).rejects.toThrow(/turn/);
    await expect(make({ carryOn: {} })).rejects.toThrow(/play/);
    await expect(make({ carryOn: { ...g.carryOn, after: 5 } })).rejects.toThrow(/after/);
    expect('carryOn' in (await play(dice)).manifest).toBe(false);
  });

  it('ends a match by forfeit', async () => {
    const g = defineGame({
      name: 'Quit',
      seats: 2,
      setup: () => ({ over: false }),
      moves: {
        stop(s) {
          s.over = true;
        },
      },
      end: (s) => (s.over ? { winners: [0], forfeit: 1 } : null),
      boards: {
        wins: { title: 'Wins', forfeits: true, score: (_, f) => +f.won },
        best: { title: 'Best', score: () => 5 },
      },
    });
    const m = await play(g, { seats: 2 });
    const quit = forfeit(m.match, 0);
    expect(quit).toMatchObject({ turn: [], seq: 1, result: { winners: [1], forfeit: 0 } });
    expect(await directRules(g).call('entries', { match: quit })).toMatchObject([
      { board: 'wins', seat: 1, value: 1 },
    ]);
    const step = await directRules(g).call('move', { match: m.match, seat: 0, move: ['stop'] });
    expect(step.ok && step.match.result).toEqual({ winners: [0] });
  });

  it('shares only the seed when a daily game declares no content', async () => {
    const base = {
      name: 'Seeded',
      setup: ({ daily, content }: any) => ({ daily, content }),
      moves: {},
    };
    const seeded = await play(defineGame({ ...base, daily: {} }));
    expect(seeded.manifest.daily).toEqual({ attempts: 1, generated: true, seeded: true });
    expect(takesContent(seeded.manifest)).toBe(false);
    expect(seeded.state).toEqual({ daily: true, content: null });
    const fed = defineGame({ ...base, daily: { content: 'authored' } });
    await expect(play(fed)).rejects.toThrow(/needs content/);
    const m = await play(fed, { content: 'x' });
    expect(m.manifest.daily).toEqual({ attempts: 1, generated: false });
    expect(takesContent(m.manifest)).toBe(true);
    const counted = await play(defineGame({ ...base, daily: { distinct: 180 } }));
    expect(counted.manifest.daily).toMatchObject({ distinct: 180 });
    await expect(play(defineGame({ ...base, daily: { distinct: 0 } }))).rejects.toThrow(/distinct/);
  });

  it('practices a daily game with its own content', async () => {
    const practice = await play(dice, { daily: false });
    expect(practice.match.daily).toBe(false);
    expect(practice.match.content).toEqual({ goal: practice.state.goal });
    const host = await createLocalHost(directRules(dice), practice.manifest, {
      seed,
      day: '2026-01-01',
      seats: [{ name: 'Me', bot: null }],
    });
    expect(host.get().daily).toBe(false);
    host.close();
  });

  it('breaks ties by time', async () => {
    const quick = defineGame({
      name: 'Quick',
      setup: () => ({}),
      moves: {},
      end: () => ({ winners: [0] }),
      boards: {
        few: { title: 'Few', order: 'asc', score: () => 3, tiebreak: 'time' },
        most: { title: 'Most', score: () => 3, tiebreak: 'time' },
        fast: { title: 'Fast', score: 'time', tiebreak: () => 7 },
      },
    });
    const m = await play(quick);
    const entries = await m.entries();
    const ranked = entries.map((e, i) =>
      e.kind === 'votes' ? null : rankBy(m.manifest.boards[i], e, 900),
    );
    expect(ranked).toEqual([
      { value: 3, tiebreak: 900 },
      { value: 3, tiebreak: -900 },
      { value: 900, tiebreak: 7 },
    ]);
    await expect(
      play(
        defineGame({ ...quick, boards: { a: { title: 'A', score: () => 1, tiebreak: 5 } } } as any),
      ),
    ).rejects.toThrow(/tiebreak/);
  });

  it('carries voting options and examples', async () => {
    const slam = (board: object, votes: object = {}) =>
      defineGame({
        name: 'Slam',
        seats: 2,
        setup: () => ({}),
        moves: {},
        end: () => ({ winners: [0] }),
        boards: {
          a: {
            title: 'A',
            entry: (_: any, f: any) => `seat ${f.seat}`,
            votes: { range: [1, 5], perPlayer: 3, ...votes },
            ...board,
          },
        },
      } as any);
    const extra = { batch: 3, start: 3, entrantsOnly: true };
    const m = await play(slam({ format: 'verse', examples: (c: any) => [c.day] }, extra));
    expect(m.manifest.boards[0]).toMatchObject({ format: 'verse', votes: extra });
    expect(await m.entries()).toEqual([
      { board: 'a', seat: 0, kind: 'votes', entry: 'seat 0', examples: ['2026-01-01'] },
      { board: 'a', seat: 1, kind: 'votes', entry: 'seat 1' },
    ]);
    await expect(play(slam({}, { start: 6 }))).rejects.toThrow(/start/);
    await expect(play(slam({}, { batch: 0 }))).rejects.toThrow(/batch/);
    await expect(play(slam({ format: 'html' }))).rejects.toThrow(/format/);
    await expect(play(slam({ examples: [] }))).rejects.toThrow(/examples/);
    const many = await play(slam({ examples: () => Array(11).fill('x') }));
    await expect(many.entries()).rejects.toThrow(/examples/);
  });

  it('advances real-time games', async () => {
    const hop = defineGame({
      name: 'Hop',
      setup: () => ({ y: 0 }),
      moves: {},
      realtime: {
        rate: 30,
        maxSteps: 100,
        tick: (s, inputs) => {
          s.y += inputs.length;
        },
      },
      end: (s) => (s.y >= 2 ? { winners: [0] } : null),
    });
    const m = await play(hop);
    await m.advance([[1], [], [1], [1]]);
    expect(m.match.step).toBe(3);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('does not let rules rewrite host fields', async () => {
    const rules = sandboxRules(
      {
        run: (_, [op, input]: any) => ({
          ok: true,
          value:
            op === 'start'
              ? { cursor: 0, settings: {}, state: 1, turn: [0], result: null }
              : { ok: true, match: { ...input.match, seed: 'x', day: '2000-01-01', seq: 99 } },
        }),
      },
      '',
    );
    const match = await rules.call('start', {
      seed,
      day: '2026-01-01',
      seats: [{ name: 'a', bot: null }],
    });
    const step = await rules.call('move', { match, seat: 0, move: ['go'] });
    expect(step).toMatchObject({ ok: true, match: { seed, day: '2026-01-01', seq: 1 } });
  });
});

describe('local host', () => {
  const config = {
    seed,
    day: '2026-01-01',
    seats: [
      { name: 'Me', bot: null },
      { name: 'Bot', bot: 'easy' as const },
    ],
  };

  it('plays through the bridge and answers with the bot', async () => {
    const rules = directRules(dice);
    const host = await createLocalHost(rules, await rules.call('describe', {}), config, {
      botDelayMs: 0,
    });
    const call = bridgeFor(host);
    expect(await call('match', 'move', { name: 'roll', args: true })).toEqual({
      ok: false,
      reason: 'Nope',
    });
    expect(() => call('match', 'other', {})).toThrow();
    expect(await call('match', 'move', { name: 'roll', args: false })).toEqual({ ok: true });
    await vi.waitFor(() => expect(host.get().seq).toBe(2));
    expect(host.get().me).toBe(0);
    expect(host.log).toHaveLength(2);
    host.close();
  });

  it('refuses to share a device when state is hidden', async () => {
    const rules = directRules(dice);
    const seats = [
      { name: 'a', bot: null },
      { name: 'b', bot: null },
    ];
    await expect(
      createLocalHost(rules, await rules.call('describe', {}), { ...config, seats }),
    ).rejects.toThrow(/device/);
  });
});

import { createSandbox } from '@aprovan/rules-sandbox';
import { expect, it, vi } from 'vitest';
import type { Game, Move, Moves } from '../api';
import { defineGame, refuse } from '../core';
import { stateSeen } from './ahead';
import { nativeRules } from './ahead.testing';
import {
  createLocalHost,
  createPeerHost,
  ExecError,
  type LoggedMove,
  type Match,
  type MatchConfig,
  type PeerView,
  playBots,
  prepareTurn,
  type Rules,
  sandboxRules,
  thinSteps,
} from './index';

type S = { n: number; by: number[] };
const make = (more: Record<string, unknown> = {}, end = 12): Game =>
  ({
    ...defineGame<S, Moves<S>, any>({
      name: 'Count',
      seats: 3,
      setup: () => ({ n: 0, by: [] }),
      turn: (s) => s.n % 3,
      moves: {
        go(s, _, { seat, random }) {
          s.n += 1;
          s.by.push(seat * 10 + random.int(0, 9));
        },
        no: () => refuse('Nope'),
        boom: () => {
          throw new Error('Boom');
        },
      },
      // Mutating what a view or bot is given must not leak into later calls.
      view: (s, seat) => {
        s.by.push(-1);
        return { n: s.n, seat, by: s.by };
      },
      bot: (v) => {
        v.by?.push(-2);
        return ['go'];
      },
      end: (s) => (s.n >= end ? { winners: [0] } : null),
      boards: { best: { title: 'Best', score: (s) => s.n } },
    }),
    ...more,
  }) as Game;

const config = (bots = [false, true, true]): MatchConfig => ({
  seed: 'ab'.repeat(32),
  day: '2026-01-01',
  seats: bots.map((b, i) => ({ name: `P${i}`, bot: b ? 'easy' : null })),
});
const go: LoggedMove = { seat: 0, move: ['go'] };

async function turn(rules: Rules, match: Match, move = go) {
  const r = await prepareTurn(rules, {
    match,
    move,
    bots: 50,
    seats: [0],
    between: 6,
    entries: true,
  });
  const step = await r.call('move', { match, ...move });
  if (!step.ok) return step;
  const passed = [step.match];
  const end = await playBots(r, step.match, (m) => passed.push(m));
  const views = [];
  for (const m of [...thinSteps(passed.slice(0, -1), 6), end])
    views.push(await r.call('view', { match: m, seat: 0 }));
  const entries = end.result ? await r.call('entries', { match: end }) : null;
  return { passed, views, entries };
}

it('plays a move, bot replies, views, and entries in one run', async () => {
  const { rules, plain, runs } = nativeRules(make({}, 6));
  const c = config();
  const ready = await prepareTurn(rules, { start: c, bots: 50, seats: [0] });
  const start = await ready.call('start', c);
  await ready.call('view', { match: start, seat: 0 });
  expect(runs()).toBe(1);
  expect(start).toEqual(await plain.call('start', c));

  let at = runs();
  const first = await turn(rules, start);
  expect(runs() - at).toBe(1);
  expect(first).toEqual(await turn(plain, start));
  const next = (first as { passed: Match[] }).passed.at(-1)!;
  at = runs();
  const last = await turn(rules, next);
  expect(runs() - at).toBe(1);
  expect(last).toMatchObject({ entries: [{ value: 6 }] });
  expect(last).toEqual(await turn(plain, next));
  expect(await turn(rules, start, { seat: 0, move: ['no'] })).toEqual({
    ok: false,
    reason: 'Nope',
  });
});

it('follows bots that act beside others', async () => {
  const game = make({ turn: (s: S) => (s.n < 3 ? [0, 1, 2] : s.n < 8 ? [1, 2] : [0, 1, 2]) }, 20);
  const { rules, plain, runs } = nativeRules(game);
  const start = await plain.call('start', config());
  const at = runs();
  const out = await turn(rules, start);
  expect(runs() - at).toBe(1);
  expect(out).toEqual(await turn(plain, start));
});

it('carries on in further runs and leaves failures to single calls', async () => {
  const long = make({ turn: (s: S) => (s.n === 0 ? 0 : 1) }, 500);
  let cap = 1000;
  const { rules, plain, runs } = nativeRules(long, (args, batched) => {
    if (batched && (args[2] as { bots: number }).bots > cap) throw new ExecError('budget', 'Long');
  });
  const start = await plain.call('start', config());
  const want = await turn(plain, start);
  cap = 4;
  expect(await turn(rules, start)).toEqual(want);
  const at = runs();
  expect(await turn(rules, start)).toEqual(want);
  expect(runs() - at).toBeLessThan(20);
  cap = 0;
  expect(await turn(rules, start)).toEqual(want);
  expect(await turn(rules, start)).toEqual(want);

  const bad = nativeRules(make({ bot: () => ['no'] }));
  const s2 = await bad.plain.call('start', config());
  await expect(turn(bad.rules, s2)).rejects.toThrow('illegal move');
  await expect(turn(bad.rules, s2, { seat: 0, move: ['boom'] })).rejects.toThrow('Boom');

  const busy = nativeRules(make(), () => {
    throw new ExecError('busy', 'Busy');
  });
  await expect(prepareTurn(busy.rules, { match: s2, move: go, bots: 5 })).rejects.toThrow('Busy');
});

it('answers only what was asked', async () => {
  const { rules, plain } = nativeRules(make());
  const start = await plain.call('start', config());
  const r = await prepareTurn(rules, { match: start, move: go, bots: 5, seats: [0] });
  expect(await r.call('move', { match: start, seat: 0, move: ['no'] })).toMatchObject({
    ok: false,
  });
  expect(await r.call('move', { match: { ...start, turn: [1] }, ...go })).toMatchObject({
    ok: false,
  });
  expect(await r.call('view', { match: start, seat: 0 })).toMatchObject({ n: 0 });
});

it('respects copies of rules that replace a method', async () => {
  const { rules, plain, runs } = nativeRules(make());
  const start = await plain.call('start', config());
  const plan = { match: start, move: go, bots: 5 };
  const summarize = async () => ({}) as any;
  const kept = await prepareTurn({ ...rules, summarize }, plan);
  expect(kept.summarize).toBe(summarize);
  const at = runs();
  const step = await kept.call('move', { match: start, ...go });
  if (step.ok) await playBots(kept, step.match);
  expect(runs()).toBe(at);
  const watched: Rules = { ...rules, call: (op, input) => rules.call(op, input) };
  expect(await prepareTurn(watched, plan)).toBe(watched);
});

it('works with an executor that knows only single calls', async () => {
  const { plain } = nativeRules(make());
  const start = await plain.call('start', config());
  const run = vi.fn(async (_: string, [op, input]: readonly any[]) => ({
    ok: true,
    value: await plain.call(op, input),
  }));
  const rules = sandboxRules({ run }, ';globalThis.__run;');
  expect(await turn(rules, start)).toEqual(await turn(plain, start));
  run.mockClear();
  await turn(rules, start);
  expect(run.mock.calls.every(([, args]) => args.length === 2)).toBe(true);
});

it('resumes and plays local matches in fewer runs', async () => {
  const { rules, plain, runs } = nativeRules(make({}, 100));
  const m = await plain.call('describe', {});
  const log: LoggedMove[] = Array.from({ length: 30 }, (_, i) => ({ seat: i % 3, move: ['go'] }));
  const open = (r: Rules, replay = log) =>
    createLocalHost(r, m, config(), { replay, botDelayMs: 1e9 });
  let at = runs();
  const a = await open(rules);
  expect(runs() - at).toBeLessThan(5);
  const b = await open(plain);
  expect(a.match).toEqual(b.match);
  expect(a.get()).toEqual(b.get());
  at = runs();
  await a.move(['go']);
  expect(runs() - at).toBe(1);
  await b.move(['go']);
  expect(a.get()).toEqual(b.get());

  for (const bad of [['no'], ['boom']] as Move[]) {
    const cut = [...log.slice(0, 6), { seat: 0, move: bad }, ...log.slice(6)];
    expect((await open(rules, cut)).log).toHaveLength(6);
  }
  const frail = nativeRules(make({}, 100), (args, batched) => {
    if (batched && args.length === 2) throw new ExecError('budget', 'Long');
    if (!batched && (args[1] as any)?.match?.seq === 9 && args[0] === 'move')
      throw new ExecError('budget', 'Long');
  });
  expect((await open(frail.rules)).log).toHaveLength(9);
});

it('shows the state of games without a view', async () => {
  const ops: unknown[] = [];
  const { rules, plain, runs } = nativeRules(make({ view: undefined }), (args) =>
    ops.push(args[0]),
  );
  const m = await plain.call('describe', {});
  ops.length = 0;
  const h = await createLocalHost(rules, m, config(), { botDelayMs: 1e9 });
  await h.move(['go']);
  expect(ops).toEqual(['start', 'move']);
  expect(h.get().state).toEqual(h.match.state);

  const start = await plain.call('start', config([false, false, false]));
  const shown: PeerView[] = [];
  const peer = createPeerHost({
    rules,
    match: start,
    commit: async () => {},
    fail: (e) => {
      throw e;
    },
    audience: () => [0, 1, 2],
    show: (_, v) => shown.push(v),
  });
  await peer.move(0, ['go'], 0);
  const at = runs();
  await peer.move(1, ['go'], 1);
  await peer.sync(2);
  expect(runs() - at).toBe(1);
  expect(shown.at(-1)!.state).toMatchObject({ n: 2 });
  expect(await stateSeen(rules, start, 1)).toBe(start.state);
});

it('shows peers the same steps', async () => {
  const { rules, plain, runs } = nativeRules(make({}, 9));
  const start = await plain.call('start', config());
  const play = async (r: Rules) => {
    const shown: PeerView[] = [];
    const peer = createPeerHost({
      rules: r,
      match: start,
      botDelayMs: 0,
      commit: async () => {},
      fail: (e) => {
        throw e;
      },
      audience: () => [0],
      show: (_, v) => shown.push(v),
      alone: { moved() {} },
    });
    for (const seq of [0, 3, 6]) await peer.move(0, ['go'], seq);
    return shown;
  };
  const at = runs();
  const shown = await play(rules);
  expect(runs() - at).toBe(3);
  expect(shown).toHaveLength(9);
  expect(shown).toEqual(await play(plain));
});

it('runs the wrapper in the sandbox', async () => {
  const box = await createSandbox();
  const program = `globalThis.__run = function (op, i) {
    var m = i.match, ok = function (value) { return { ok: true, value: value }; };
    if (op === 'describe') return ok({ hasView: true });
    if (op === 'bot') return ok(['go']);
    if (op === 'view') return ok([m.state, i.seat]);
    if (op === 'entries') return ok([]);
    var n = m.state + 1;
    return ok({ ok: true, match: Object.assign({}, m, { state: n, seq: m.seq + 1, turn: n < 3 ? [n] : [], result: n < 3 ? null : { winners: [0] } }) });
  };globalThis.__run;`;
  let runs = 0;
  const rules = sandboxRules(
    {
      run: (p, args) => {
        runs++;
        return box.run(p, args);
      },
    },
    program,
  );
  const match: Match = {
    seed: 'ab'.repeat(32),
    cursor: 0,
    day: '2026-01-01',
    seats: config().seats,
    settings: {},
    content: null,
    state: 0,
    turn: [0],
    result: null,
    seq: 0,
    step: 0,
  };
  const out = await turn(rules, match);
  expect(runs).toBe(1);
  expect(out).toMatchObject({
    views: [
      [1, 0],
      [2, 0],
      [3, 0],
    ],
    entries: [],
  });
});

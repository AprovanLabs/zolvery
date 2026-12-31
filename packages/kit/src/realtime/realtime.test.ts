import { describe, expect, it, vi } from 'vitest';
import type { Observation } from '../api';
import { defineGame } from '../core';
import { bridgeFor, createLocalHost, directRules } from '../runtime';
import { fixedMath } from './math';
import { createRun } from './run';
import { checkTape, expand, REPLAY, replayTape, type Tape } from './tape';

const seed = 'ab'.repeat(32);
const config = { seed, day: '2026-01-01', seats: [{ name: 'A', bot: null }] };

const game = defineGame({
  name: 'Count',
  setup: ({ random }) => ({ n: random.int(0, 9), t: 0, stop: false }),
  moves: {},
  realtime: {
    rate: 60,
    maxSteps: 2000,
    tick(s, inputs: number[], { random, step }) {
      s.t = step;
      for (const i of inputs)
        if (i === 0) s.stop = true;
        else s.n += i + random.int(0, 3);
    },
  },
  end: (s) => (s.stop ? { winners: [0], label: `${s.n}` } : null),
});

describe('fixed math', () => {
  const one = ['sin', 'cos', 'tan', 'atan', 'exp', 'expm1', 'log', 'log2', 'log10', 'log1p'];
  const more = ['asin', 'acos', 'cbrt', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh'];
  const xs = [0, 1e-9, 0.1, 0.3, 0.5, 0.9, 1, 1.5, 2, 3.7, 10, 25, 100, 700, 1e10, 1e-310];
  const close = (a: number, b: number, what: string) => {
    if (!Number.isFinite(b) || b === 0) return expect(a, what).toBe(b);
    expect(Math.abs(a - b) / Math.max(Math.abs(b), 1e-3), what).toBeLessThan(1e-11);
  };
  it('agrees closely with Math', () => {
    for (const f of [...one, ...more])
      for (const x of [...xs, ...xs.map((v) => -v), Infinity, -Infinity, NaN]) {
        if (['sin', 'cos', 'tan'].includes(f) && Math.abs(x) > 1e6 && Number.isFinite(x)) continue;
        close((fixedMath as any)[f](x), (Math as any)[f](x), `${f}(${x})`);
      }
    const ys = [0, -0, 0.5, -0.5, 1, -1, 2, -3, 7.25, 1e-5, Infinity, -Infinity, NaN];
    for (const x of ys)
      for (const y of ys) {
        close(fixedMath.atan2(x, y), Math.atan2(x, y), `atan2(${x}, ${y})`);
        close(fixedMath.pow(x, y), x ** y, `pow(${x}, ${y})`);
        close(fixedMath.hypot(x, y), Math.hypot(x, y), `hypot(${x}, ${y})`);
      }
  });
  it('covers every function of Math', () => {
    for (const k of ['sin', 'cos', 'pow', 'hypot', 'floor', 'max', 'imul', 'PI'])
      expect(k in fixedMath).toBe(true);
    expect(() => fixedMath.random()).toThrow(/ctx.random/);
  });
});

describe('tapes', () => {
  it('checks shape, order, and size', () => {
    const t = checkTape({
      steps: 3,
      inputs: [
        [0, 'a'],
        [2, 1],
      ],
      extra: 1,
    });
    expect(t).toEqual({
      steps: 3,
      inputs: [
        [0, 'a'],
        [2, 1],
      ],
    });
    expect(expand(t)).toEqual([['a'], [], [1]]);
    for (const bad of [
      null,
      { steps: 0, inputs: [] },
      { steps: REPLAY.steps + 1, inputs: [] },
      { steps: 3, inputs: [[3, 1]] },
      {
        steps: 3,
        inputs: [
          [2, 1],
          [1, 1],
        ],
      },
      { steps: 3, inputs: [[0, 'x'.repeat(100)]] },
      { steps: 3, inputs: Array(5).fill([0, 1]) },
      { steps: 3, inputs: [[0.5, 1]] },
    ])
      expect(() => checkTape(bad)).toThrow();
  });

  it('replays in chunks and ends at the limit', async () => {
    const rules = directRules(game);
    const m = await rules.call('start', config);
    const between = vi.fn();
    const end = await replayTape(rules, m, { steps: 2000, inputs: [] }, between);
    expect(end.step).toBe(2000);
    expect(end.result).toEqual({ winners: [], label: "Time's up" });
    expect(between).toHaveBeenCalledTimes(3);
  });

  it('limits what real-time games declare', async () => {
    const bad = (o: object) =>
      directRules(defineGame({ ...game, ...o } as any)).call('describe', {});
    await expect(bad({ seats: 2 })).rejects.toThrow(/realtime.bot/);
    await expect(bad({ seats: [1, 2] })).rejects.toThrow(/one seat/);
    await expect(bad({ view: (s: unknown) => s })).rejects.toThrow(/no moves/);
    await expect(bad({ realtime: { ...game.realtime, maxSteps: 1e6 } })).rejects.toThrow(
      /maxSteps/,
    );
  });
});

describe('a run in a view', () => {
  const open = async () => {
    const rules = directRules(game);
    return createLocalHost(rules, await rules.call('describe', {}), config);
  };

  it('records inputs and ends where the host does', async () => {
    const host = await open();
    const bridge = bridgeFor(host);
    const calls: unknown[] = [];
    const run = createRun(game, host.get(), async (args) => {
      calls.push(args);
      return bridge('match', 'run', JSON.parse(JSON.stringify(args)));
    });
    expect(run.phase).toBe('ready');
    for (let i = 0; i < 1500; i++) {
      run.input(i % 7 === 0 ? 100000 + i : 123456);
      run.tick();
    }
    run.input(0);
    run.tick();
    expect(run.tick()).toBe(false);
    expect(run.input(1)).toBe(false);
    await run.save();
    expect(run.phase).toBe('done');
    expect(calls[0]).toEqual({ begin: true });
    expect(calls.length).toBeGreaterThan(3);
    expect(host.get().state).toEqual(run.state);
    expect(host.get().result?.label).toBe(`${run.state.n}`);
    expect(host.get().run).toBeUndefined();
  });

  it('can retry a failed save', async () => {
    const host = await open();
    let fail = true;
    const run = createRun(game, host.get(), async () =>
      fail ? { ok: false, reason: 'Busy' } : { ok: true },
    );
    run.input(0);
    run.tick();
    await run.save();
    expect([run.phase, run.problem]).toEqual(['failed', 'Busy']);
    fail = false;
    await run.save();
    expect(run.phase).toBe('done');
  });

  it('shows finished and closed runs', async () => {
    const { run: _, ...seen } = (await open()).get();
    expect(createRun(game, seen as Observation).phase).toBe('closed');
    expect(createRun(game, { ...seen, result: { winners: [] } }).phase).toBe('done');
  });

  it('refuses broken messages', async () => {
    const bridge = bridgeFor(await open());
    const send = (a: object) => bridge('match', 'run', a as Record<string, unknown>);
    expect(await send({ at: 5, part: 'x' })).toMatchObject({ ok: false });
    expect(await send({ at: 0, part: '{', last: true })).toMatchObject({ ok: false });
    const short: Tape = { steps: 5, inputs: [] };
    expect(await send({ at: 0, part: JSON.stringify(short), last: true })).toMatchObject({
      ok: false,
    });
  });
});

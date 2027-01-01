import { fileURLToPath } from 'node:url';
import { createSandbox, type Executor } from '@aprovan/rules-sandbox';
import { beforeAll, expect, it } from 'vitest';
import { buildKit, compileGame, type KitBuild, packGame } from '../compile';
import { defineGame } from '../core';
import { checkGame } from '../maker/check';
import { createMeter } from '../maker/clock';
import { bridgeFor } from '../runtime/bridge';
import { directRules, ExecError, sandboxRules } from '../runtime/rules';
import { crossCheck } from './crosscheck';
import { fixedMath } from './math';
import { localCrossCheck } from './native';
import { sendSample } from './run';
import { gameCode, unsteady } from './scan';
import { checkRecorded, sampleConfig, sampleHost, type Trace } from './trace';

let kit: KitBuild;
let box: Executor;
beforeAll(async () => {
  kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
  box = await createSandbox();
});

const game = (tick: string, before = '', max = 1500) => ({
  'game.tsx': `
import { defineGame } from 'zolvery';
${before}
export const game = defineGame({
  name: 'Wave',
  setup: ({ random }) => ({ x: random.next(), n: 0, label: 'Date.now() window.open' }),
  moves: {},
  realtime: {
    rate: 60,
    maxSteps: ${max},
    tick(s, inputs, { step, random }) { for (const i of inputs) s.n += i; ${tick} },
    sample: (s, { step, random }) => (step % 50 === 0 ? random.int(1, 3) : null),
  },
  boards: { best: { title: 'Best', score: (s) => s.n } },
});
export default function View() { return <p>{Date.now() + Math.random()}</p>; }`,
});

const wave = game(
  's.x += Math.sin(step / 7) * Math.cos(s.x) + Math.atan2(s.x, 3) + (1.5 ** (step / 1000)) + Math.log(step + 1) + Math.exp(-s.n) + Math.hypot(s.x, 2) + Math.tanh(s.x);',
  'const K = Math.sin(1);',
);

const run = async (files: Record<string, string>, extra = localCrossCheck()) =>
  (await checkGame(files, kit, box, { extra: [extra] })).report.checks.find(
    (c) => c.id === 'replay',
  )!;

it('builds real-time games with fixed math and rules in the view', async () => {
  const out = await compileGame(wave, kit);
  expect(out.realtime).toBe(true);
  expect(out.view).toContain('fixedMath');
  expect(out.view).toContain('maxSteps');
  expect(gameCode(out.rules).map((s) => s.file)).toEqual(['game.tsx']);
  expect(gameCode(out.rules)[0].code).toContain('__pow(1.5');
  const top = await compileGame(game('s.x = K;', 'const K = Math.sin(1);'), kit);
  const rules = sandboxRules(box, top.rules);
  const m = await rules.call('start', sampleConfig(await rules.call('describe', {}))!);
  const after = await rules.call('advance', { match: m, inputs: [[]] });
  expect((after.state as { x: number }).x).toBe(fixedMath.sin(1));
});

it('passes a game that agrees across engines', async () => {
  expect(await run(wave)).toMatchObject({ status: 'pass', detail: '1500 steps match' });
  expect(
    await run(
      wave,
      crossCheck(() => undefined),
    ),
  ).toMatchObject({
    status: 'pass',
    detail: '1500 steps replayed on the server only',
  });
});

it('finds drift, unsteady globals, and slow games', async () => {
  const leaky = game('s.x = ++kept;', 'let kept = 0;');
  expect((await run(leaky)).detail).toMatch(/differently.*step 1200/);
  expect((await run(game('s.x = Math.random();'))).detail).toMatch(/ctx.random/);
  expect((await run(game('s.x = Date.now();'))).detail).toMatch(/game.tsx uses Date/);
  expect((await run(game("s.x = 'a'.localeCompare('b');"))).detail).toMatch(/localeCompare/);
  expect((await run(game('s.x = `$' + '{Date.now()}`;'))).detail).toMatch(/uses Date/);
  const slow = game('for (let i = 0; i < 20000; i++) s.x += i % 3;', '', 600);
  expect((await run(slow)).detail).toMatch(/too slow/);
  const broken = crossCheck(() => ({ error: 'nope' }));
  expect((await run(wave, broken)).detail).toMatch(/on this device: nope/);
}, 30_000);

it('skips other games and lets overload through', async () => {
  const turns = {
    'game.tsx': `import { defineGame } from 'zolvery';
// realtime
export const game = defineGame({ name: 'T', setup: () => ({}), moves: { a() {} } });
export default function View() { return null; }`,
  };
  expect((await run(turns)).status).toBe('skip');
  const packed = await packGame(wave, kit, box);
  const busy = createMeter({
    run() {
      throw new ExecError('busy', 'busy');
    },
  });
  await expect(
    crossCheck(() => undefined).run(packed, wave, undefined, busy),
  ).rejects.toMatchObject({ kind: 'busy' });
  expect(unsteady('  // game:a.ts\n  const o = { window: 1 }; o.document.x;')).toBeNull();
});

it('records a sample through the view bridge', async () => {
  const make = (tick: () => void) =>
    defineGame({
      name: 'S',
      setup: () => ({ n: 0 }),
      moves: {},
      realtime: {
        rate: 30,
        maxSteps: 700,
        tick(s, inputs) {
          tick();
          s.n += inputs.length;
        },
        sample: () => 1,
      },
    });
  const g = make(() => {});
  const rules = directRules(g);
  const config = sampleConfig(await rules.call('describe', {}))!;
  const via = async (game: typeof g) => {
    const { host, recorded } = await sampleHost(rules, config);
    const bridge = bridgeFor(host);
    await sendSample(game, host.get(), async (a) => bridge('match', 'run', a as any));
    return checkRecorded(await recorded);
  };
  const match = await rules.call('start', config);
  const direct = await rules.call('sample', { match, steps: 700 });
  expect((await via(g)) as Trace).toEqual(direct);
  expect(direct.marks).toHaveLength(2);
  expect(
    await via(
      make(() => {
        throw new Error('oops');
      }),
    ),
  ).toEqual({ error: 'oops' });
});

it('compares bots playing every seat of a match for several', async () => {
  const duel = (tick: string, before = '') => ({
    'game.tsx': `import { defineGame } from 'zolvery';
${before}
export const game = defineGame({
  name: 'Duel', seats: [2, 3],
  setup: ({ seats }) => ({ x: Array(seats).fill(0) }),
  moves: {},
  realtime: {
    rate: 60, maxSteps: 3000,
    tick(s, inputs) { inputs.forEach((i, k) => { s.x[k] += i; }); ${tick} },
    bot: (s, { random }) => random.int(0, 2),
  },
});
export default function View() { return null; }`,
  });
  expect(await run(duel(''))).toMatchObject({ status: 'pass', detail: '1200 steps match' });
  expect((await run(duel('s.x[0] = ++kept;', 'let kept = 0;'))).detail).toMatch(/step 240/);
}, 30_000);

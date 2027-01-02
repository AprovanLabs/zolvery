import { fileURLToPath } from 'node:url';
import { createSandbox, type Executor } from '@aprovan/rules-sandbox';
import { beforeAll, expect, it } from 'vitest';
import { buildKit, type GameSource, type KitBuild, packGame, readGame } from '../compile';
import { guessName, pathProblem, sourceProblem } from '../platform/editor';
import { type LogLine, previewRules } from '../runtime/debug';
import { ExecError, sandboxRules } from '../runtime/rules';
import { splitSummary } from '../runtime/summary';
import { play } from '../test';
import { checkGame, decodeSource, encodeSource, previewGame, TEMPLATES, TEST_TICKS } from './index';

let kit: KitBuild;
let box: Executor;
let slow: Executor;
beforeAll(async () => {
  kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
  box = await createSandbox();
  slow = await createSandbox({ limits: { ticks: TEST_TICKS } });
});

const game = (extra = '', move = 's.n++;') => `
import { defineGame } from 'zolvery';
export const game = defineGame({ name: 'T', setup: () => ({ n: 0 }), moves: { inc(s) { ${move} } }, end: (s) => (s.n >= 3 ? { winners: [0] } : null), ${extra} });
export default function View() { return <p>hi</p>; }`;

const run = (files: GameSource, o: object = {}) =>
  checkGame(files, kit, box, { testExecutor: slow, ...o });
const status = (r: Awaited<ReturnType<typeof run>>, id: string) =>
  r.report.checks.find((c) => c.id === id)?.status;

it('lets only published frames be cached', async () => {
  const files = { 'game.tsx': game() };
  const built = await packGame(files, kit, box);
  expect(built.frame.headers['cache-control']).toMatch(/^public, .*immutable/);
  const draft = await packGame(files, kit, box, { preview: true });
  expect(draft.frame.headers['cache-control']).toBe('no-store');
});

it('keeps the version and compiled rules when only rules.md changes', async () => {
  const files = { 'game.tsx': game() };
  const before = await packGame({ ...files, 'rules.md': 'Tap until you win.' }, kit, box);
  const after = await packGame({ ...files, 'rules.md': '1. Tap.' }, kit, box);
  expect(after.guide).toBe('1. Tap.');
  expect(after.rules).toBe(before.rules);
  expect(after.version).toBe(before.version);
});

it('passes every template', async () => {
  for (const t of TEMPLATES) {
    const r = await run(decodeSource(t.files));
    expect(r.report.problems, t.id).toEqual([]);
    expect(r.report.ok).toBe(true);
  }
});

it('runs the tests of tic-tac-toe in the sandbox', async () => {
  const files = await readGame(
    fileURLToPath(new URL('../../../../games/tic-tac-toe', import.meta.url)),
  );
  expect(encodeSource(decodeSource(encodeSource(files)))).toEqual(encodeSource(files));
  const r = await run(files);
  expect(r.report.problems).toEqual([]);
  expect(r.report.tests).toHaveLength(4);
});

it('supports common test features and reports failures', async () => {
  const r = await run(
    {
      'game.tsx': game(),
      'game.test.ts': `
import { beforeEach, describe, expect, it, test } from 'vitest';
import { deriveSeed, isSeed, playsLocally } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
let m;
beforeEach(async () => { m = await play(game); });
describe('group', () => {
  it('works', async () => {
    await m.move(['inc']);
    expect(m.state).toEqual({ n: 1 });
    expect(m.state).toMatchObject({ n: expect.any(Number) });
    expect([1, 2]).toContain(2);
    expect(3).toBeGreaterThan(2);
    expect('abc').not.toMatch(/x/);
    expect(() => { throw new Error('nope'); }).toThrow(/no/);
    await expect(m.move(['zzz'])).rejects.toThrow(/refused/);
    expect(await Promise.all([m.view(0), m.view(null)])).toHaveLength(2);
    for (let i = 0; i < 2000; i++) await i;
    expect(playsLocally(m.manifest) && isSeed(await deriveSeed('a'))).toBe(true);
  });
  it.each([[1], [2]])('case %i', (n) => expect(n).toBeTruthy());
  it.skip('skipped', () => { throw 1; });
  test('breaks', async () => { expect(m.state.n).toBe(5); });
});
it('hangs', () => new Promise(() => {}));
it('spins', () => { for (;;) {} });`,
    },
    { testExecutor: box },
  );
  expect(r.report.ok).toBe(false);
  expect(status(r, 'tests')).toBe('fail');
  expect(r.report.tests.map((t) => [t.name, !!t.error])).toEqual([
    ['group > works', false],
    ['group > case 1', false],
    ['group > case 2', false],
    ['group > breaks', true],
    ['hangs', true],
    ['spins', true],
  ]);
  expect(r.report.tests[3].error).toMatch(/expected 0 toBe\(5\)/);
});

it('refuses outside imports in tests', async () => {
  const r = await run({ 'game.tsx': game(), 'game.test.ts': `import fs from 'node:fs'; fs;` });
  expect(r.report.tests[0].error).toMatch(/node:fs/);
});

it('catches broken games', async () => {
  expect(status(await run({ 'game.tsx': game().replace('{ n: 0 }', 'nope') }), 'start')).toBe(
    'fail',
  );
  expect(status(await run({ 'game.tsx': game().replace('{ n: 0 }', '{ n: 3 }') }), 'start')).toBe(
    'fail',
  );
  expect(status(await run({ 'game.tsx': game(`bot: () => ['zzz'],`) }), 'selfplay')).toBe('fail');
  expect(
    status(
      await run({ 'game.tsx': game(`bot: () => ['inc'],`, '') }, { limits: { moves: 50 } }),
      'selfplay',
    ),
  ).toBe('fail');
  expect(
    status(
      await run({
        'game.tsx': game(`boards: { a: { title: 'A', score: () => NaN } }, bot: () => ['inc'],`),
      }),
      'selfplay',
    ),
  ).toBe('fail');
  expect(
    status(
      await run({
        'game.tsx': game(`boards: { a: { title: 'A', score: () => 1, ranking: 'elo' } },`),
      }),
      'boards',
    ),
  ).toBe('fail');
  const extra = [
    {
      id: 'x',
      title: 'Extra',
      run: async () => {
        throw new Error('no');
      },
    },
  ];
  expect(status(await run({ 'game.tsx': game() }, { extra }), 'x')).toBe('fail');
  const missing = await run({ 'game.tsx': 'export const game = {};' });
  expect(missing.report.problems[0].message).toMatch(/default export/);
});

it('lets overload through', async () => {
  await expect(
    checkGame({ 'game.tsx': game() }, kit, {
      run: () => Promise.reject(new ExecError('busy', 'x')),
    }),
  ).rejects.toThrow();
});

it('collects console output only in previews', async () => {
  const files = { 'game.tsx': game('', 'console.log("n", s.n); s.n++;') };
  const built = await run(files);
  expect(built.game!.frame.html.includes('["match","debug"]')).toBe(false);
  const p = await previewGame(files, kit, box);
  if ('ok' in p) throw new Error('failed');
  expect(p.frame.html.includes('["match","debug"]')).toBe(true);
  const logs: LogLine[] = [];
  const m = await play(previewRules(box, p.rules, (l) => logs.push(...l)));
  await m.move(['inc']);
  expect(logs).toEqual([{ level: 'log', text: 'n 0', from: 'rules' }]);
});

it('validates source folders', () => {
  expect(pathProblem('lib/a.ts')).toBeNull();
  for (const p of ['../a.ts', '/a.ts', '.env', 'a/.b.ts', 'a.exe', 'a//b.ts', '__proto__'])
    expect(pathProblem(p)).not.toBeNull();
  expect(sourceProblem({ 'a.ts': 'x'.repeat(300_000) })).toMatch(/larger/);
  expect(sourceProblem({ 'a.png': 'text' })).toMatch(/invalid/);
  expect(sourceProblem([])).toBeTruthy();
  const many = (n: number, name: (i: number) => string) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [name(i), 'x']));
  const code = many(40, (i) => `f${i}.ts`);
  expect(sourceProblem({ ...code, ...many(64, (i) => `art/p${i}.svg`) })).toBeNull();
  expect(sourceProblem({ ...code, 'art/more.ts': 'x' })).toMatch(/40 files/);
  expect(sourceProblem(many(65, (i) => `art/p${i}.svg`))).toMatch(/64 pictures/);
  expect(guessName({ 'game.tsx': game() })).toBe('T');
});

it('refuses oversized frames', async () => {
  const r = await run({ 'game.tsx': game() }, { frameBytes: 10 });
  expect(status(r, 'build')).toBe('fail');
});

it('stops listing test files once time is up', async () => {
  let listed = 0;
  const testExecutor = {
    run: async () => {
      listed++;
      return [];
    },
  };
  const files = { 'game.tsx': game(), 'a.test.ts': 'export {}', 'b.test.ts': 'export {}' };
  const r = await run(files, { testExecutor, limits: { ms: -1 } });
  expect(listed).toBe(0);
  expect(status(r, 'tests')).toBe('fail');
  expect(r.report.tests[0].error).toMatch(/too long/);
});

it('carries a summary beside unchanged rules and checks it', async () => {
  const files = { 'game.tsx': game("bot: () => ['inc'], view: (s) => ({ seen: s.n })") };
  const side = (body: string) => ({
    ...files,
    'summary.ts': `import { defineSummary } from 'zolvery'; export default defineSummary(${body});`,
  });
  const plain = await packGame(files, kit, box);
  const r = await run({
    ...side('(v, ctx) => ({ scores: [v.seen], note: ctx.result ? "Done" : "Going" })'),
    'game.test.ts': `import { expect, it } from 'vitest'; import { play } from 'zolvery/test';
import { game } from './game'; import summary from './summary';
it('sums', async () => { const m = await play(game); await m.move(['inc']); expect(await m.summary(summary)).toEqual({ scores: [1], note: 'Going' }); });`,
  });
  expect(r.report.problems).toEqual([]);
  expect(splitSummary(r.game!.rules).rules).toBe(plain.rules);
  expect(splitSummary(plain.rules).summary).toBeNull();
  const rules = sandboxRules(box, r.game!.rules);
  const m = await play(rules);
  await m.move(['inc']);
  expect(await rules.summarize!(m.match, await m.view(null))).toEqual({
    scores: [1],
    note: 'Going',
  });
  expect((await play(previewRules(box, r.game!.rules, () => {}))).result).toBeNull();

  const late = await run(side('(v, ctx) => ({ scores: ctx.result ? [1, 2] : [0] })'));
  expect(status(late, 'selfplay')).toBe('fail');
  expect(late.report.problems[0].message).toContain('summary.ts');
  const old = await packGame({ ...files, 'summary.ts': 'export const x = 1;' }, kit, box);
  expect(old.rules).toBe(plain.rules);
});

it('carries a widget with the summary and checks its moves', async () => {
  const files = (move: string, name = 'widget') => ({
    'game.tsx': game("bot: () => ['inc']"),
    'summary.ts': `import { defineSummary, defineWidget } from 'zolvery';
export default defineSummary(() => ({ board: { rows: 1, cols: 1, cells: [null] } }));
export const ${name} = defineWidget({ view: () => ({ moves: [{ to: 0, move: ['${move}'] }] }) });`,
    'game.test.ts': `import { expect, it } from 'vitest'; import { play } from 'zolvery/test';
import { game } from './game'; import summary, * as side from './summary';
it('shows', async () => { const m = await play(game); expect((await m.widget(Object.values(side).find((v) => v !== summary) as any, summary)).moves).toHaveLength(1); });`,
  });
  const r = await run(files('inc'));
  expect(r.report.problems).toEqual([]);
  const rules = sandboxRules(box, r.game!.rules);
  const m = await play(rules);
  expect((await rules.widget!(m.match, await m.view(0), 0)).moves).toEqual([
    { to: 0, move: ['inc'] },
  ]);
  expect(await rules.summarize!(m.match, await m.view(null))).toMatchObject({
    board: { rows: 1 },
  });
  const bad = await run(files('nope'));
  expect(bad.report.problems[0].message).toContain('summary.ts');
  const lost = await run(files('inc', 'other'));
  expect(lost.report.problems[0].message).toContain('`widget`');
});

it('carries a mini view beside the rules and checks it', async () => {
  const mini = (move: string, cell = "{ piece: { seat: 0 }, a11y: 'Stone' }") => ({
    'game.tsx': game("bot: () => ['inc']"),
    'mini.ts': `import { defineMini, miniGrid } from 'zolvery';
export default defineMini({ view: () => ({ parts: [miniGrid(1, 1, () => (${cell}))], moves: [{ to: 0, move: ['${move}'] }] }) });`,
  });
  const r = await run({
    ...mini('inc'),
    'game.test.ts': `import { expect, it } from 'vitest'; import { play } from 'zolvery/test';
import { game } from './game'; import mini from './mini';
it('shows', async () => { const m = await play(game); expect((await m.mini(mini)).taps).toHaveLength(1); });`,
  });
  expect(r.report.problems).toEqual([]);
  expect(status(r, 'mini')).toBe('pass');
  const plain = await packGame({ 'game.tsx': mini('inc')['game.tsx'] }, kit, box);
  expect(splitSummary(r.game!.rules).rules).toBe(plain.rules);
  const rules = sandboxRules(box, r.game!.rules);
  expect(rules.summarize).toBeUndefined();
  const m = await play(rules);
  expect((await rules.mini!(m.match, await m.view(0), 0)).taps).toHaveLength(1);

  const both = await packGame(
    {
      ...mini('inc'),
      'summary.ts': `import { defineSummary, defineWidget } from 'zolvery';
export default defineSummary(() => ({ board: { rows: 1, cols: 1, cells: [null] } }));
export const widget = defineWidget({ view: () => ({ moves: [{ to: 0, move: ['inc'] }] }) });`,
    },
    kit,
    box,
  );
  const all = sandboxRules(box, both.rules);
  expect(await all.summarize!(m.match, await m.view(null))).toMatchObject({ board: { rows: 1 } });
  expect((await all.widget!(m.match, await m.view(0), 0)).moves).toHaveLength(1);
  expect((await all.mini!(m.match, await m.view(0), 0)).taps).toHaveLength(1);

  expect((await run(mini('nope'))).report.problems[0].message).toContain('mini.ts');
  const mute = await run(mini('inc', '{ piece: { seat: 0 } }'));
  expect(status(mute, 'mini')).toBe('warn');
  expect(mute.report.checks.find((c) => c.id === 'mini')?.detail).toContain('a11y');
});

it('plays a widget from every seat and across table settings', async () => {
  const files = (view: string) => ({
    'game.tsx': game(
      `seats: 2, turn: (s) => s.n % 2, bot: () => ['inc'],
       settings: { big: { type: 'toggle', label: 'Big', default: false } }`,
    ),
    'summary.ts': `import { defineSummary, defineWidget } from 'zolvery';
export default defineSummary(() => ({ board: { rows: 1, cols: 1, cells: [null] } }));
export const widget = defineWidget({ view: (s, { me, settings }) => ${view} });`,
  });
  const good = "{ moves: [{ to: 0, move: ['inc'] }] }";
  const bad = "{ moves: [{ to: 0, move: ['nope'] }] }";
  expect(status(await run(files(good)), 'widget')).toBe('pass');
  const second = await run(files(`me === 1 ? ${bad} : ${good}`));
  expect(status(second, 'widget')).toBe('fail');
  expect(second.report.problems[0].message).toContain('seat 1');
  const other = await run(files(`settings.big ? ${bad} : ${good}`));
  expect(other.report.problems[0].message).toContain('big = true');
  const unfit = await run(files(`settings.big ? { board: { rows: 0 } } : ${good}`));
  expect(status(unfit, 'widget')).toBe('warn');
  expect(unfit.report.ok).toBe(true);
});

/** An executor whose every run is said to take `cost` ms, after waiting `wait` ms. */
const metered = (cost: number, wait = 0) => {
  let spent = 0;
  return {
    spent: () => spent,
    async run(p: string, a: readonly unknown[]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      spent += cost;
      return box.run(p, a);
    },
  };
};
const long = game(`bot: () => ['inc'],`).replace('s.n >= 3', 's.n >= 40');

it('charges a game only for its own time', async () => {
  const files = { 'game.tsx': long };
  const r = await checkGame(files, kit, metered(1, 10), { limits: { ms: 30, waitMs: 10_000 } });
  expect(r.report.problems).toEqual([]);
  const slowGame = await checkGame(files, kit, metered(100), { limits: { ms: 500 } });
  expect(slowGame.report.problems[0].message).toMatch(/Self-play took too long/);
});

it('reports a long wait for other work as busy', async () => {
  const limits = { ms: 20, waitMs: 30 };
  const files = { 'game.tsx': long };
  await expect(checkGame(files, kit, metered(0, 10), { limits })).rejects.toMatchObject({
    kind: 'busy',
  });
  const testExecutor = metered(0, 50);
  const tested = { ...files, 'game.test.ts': `import { it } from 'vitest'; it('a', () => {});` };
  await expect(checkGame(tested, kit, metered(0), { limits, testExecutor })).rejects.toBeInstanceOf(
    ExecError,
  );
});

it('eases self-play off hard bots only once a match grows costly', async () => {
  const files = { 'game.tsx': long };
  const levels = async (cost: number) => {
    const seen: unknown[] = [];
    const e = metered(cost);
    const r = await checkGame(files, kit, {
      spent: e.spent,
      run(p, a) {
        if (a.length === 3 && typeof a[1] === 'string' && seen.at(-1) !== a[1]) seen.push(a[1]);
        return e.run(p, a);
      },
    });
    expect(r.report.checks.find((c) => c.id === 'selfplay')?.detail).toBe('40 moves');
    return seen;
  };
  expect(await levels(1)).toEqual(['hard']);
  expect(await levels(350)).toEqual(['hard', 'medium', 'easy']);
});

it('batches self-play by what the rules cost to load, whatever a summary costs', async () => {
  const files = {
    'game.tsx': long,
    'summary.ts': `import { defineSummary } from 'zolvery'; export default defineSummary(() => ({ note: 'Going' }));`,
  };
  let spent = 0;
  let most = 0;
  const r = await checkGame(files, kit, {
    spent: () => spent,
    run(p, a) {
      const batch = a.length === 3 && typeof a[1] === 'string';
      if (batch) most = Math.max(most, a[2] as number);
      spent +=
        a.length === 1 && typeof a[0] !== 'string' ? 1 : 160 + (batch ? 30 * (a[2] as number) : 0);
      return box.run(p, a);
    },
  });
  expect(r.report.problems).toEqual([]);
  expect(most).toBeGreaterThanOrEqual(4);
});

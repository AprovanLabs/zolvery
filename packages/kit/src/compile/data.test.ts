import { fileURLToPath } from 'node:url';
import { createSandbox, type Executor } from '@aprovan/rules-sandbox';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GameDef } from '../api';
import { defineGame } from '../core';
import { checkGame, TEST_TICKS } from '../maker';
import { localCrossCheck } from '../realtime/native';
import { DATA_LIMITS, dataBase, dataBridge } from '../runtime/data';
import { attachData, type DataFiles, directRules, loaderOf, sandboxRules } from '../runtime/rules';
import { gameData, play } from '../test';
import { buildKit, checkData, compileGame, GAME_SIZE, type KitBuild, packData, packGame } from '.';

const files = (o: Record<string, unknown>): DataFiles =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)]));

const DATA = files({ a: { n: 1 }, b: { n: 2 }, 'daily/2027-01-05': { n: 9 } });

const make = (more: Partial<GameDef<any, any>> = {}) =>
  defineGame({
    name: 'T',
    daily: { optional: true },
    data: true,
    setup: ({ content }: any) => ({ n: content.n }),
    moves: {
      add(s: any, _: unknown, { content }: any) {
        s.n += content.n;
      },
    },
    ...more,
  } as any);

describe('data in rules', () => {
  it("loads the day's file, or another at random", async () => {
    const rules = directRules(make(), undefined, DATA);
    const today = await play(rules, { day: '2027-01-05' });
    expect(today.state.n).toBe(9);
    await today.move(['add']);
    expect(today.state.n).toBe(18);
    expect([1, 2]).toContain((await play(rules, { day: '2027-01-06' })).state.n);
    expect([1, 2]).toContain((await play(rules, { day: '2027-01-05', daily: false })).state.n);
    expect((await play(rules, { content: { n: 5 } })).state.n).toBe(5);
    expect(today.manifest.daily).toEqual({ attempts: 1, generated: true, optional: true });
  });

  it('loads the files a game chooses', async () => {
    const rules = directRules(
      make({
        data: ({ keys, today }) => [...keys, ...(today ? [today] : [])],
        setup: ({ content }) => ({ n: content.length }),
      }),
      undefined,
      DATA,
    );
    expect((await play(rules, { day: '2027-01-05' })).state.n).toBe(3);
    expect((await play(rules, { day: '2027-01-04' })).state.n).toBe(2);
  });

  it('refuses missing, early, and oversized data', async () => {
    const start = (data: any, more = DATA) => play(directRules(make({ data }), undefined, more));
    await expect(start(() => 'zzz')).rejects.toThrow(/no data file/);
    await expect(start(() => 'daily/2027-01-05')).rejects.toThrow(/no data file/);
    await expect(start(() => [])).rejects.toThrow(/1 to 8/);
    await expect(
      start(() => 'big', files({ big: 'x'.repeat(DATA_LIMITS.matchChars) })),
    ).rejects.toThrow(/at most 64 KB/);
    await expect(play(make())).rejects.toThrow(/only first-party/);
    await expect(play(make({ daily: { content: () => 1 } }))).rejects.toThrow(/daily.content/);
  });

  it('finds the files attached for tests', async () => {
    const game = attachData(make(), () => DATA);
    expect(gameData(game)['daily/2027-01-05']).toEqual({ n: 9 });
    expect((await play(game, { day: '2027-01-05' })).match.state).toEqual({ n: 9 });
  });
});

describe('data files', () => {
  it('checks names and sizes', () => {
    expect(checkData({ 'maps/europe.json': '{ "a": 1 }' })).toEqual({ 'maps/europe': '{"a":1}' });
    for (const bad of ['a.txt', 'A.json', 'a/b/c.json', 'daily/soon.json', '../a.json'])
      expect(() => checkData({ [bad]: '1' })).toThrow(/name data files/);
    expect(() => checkData({ 'a.json': '{' })).toThrow(/data\/a.json/);
    expect(() => checkData({ 'a.json': 'null' })).toThrow(/null/);
    expect(() => checkData({ 'a.json': `"${'x'.repeat(DATA_LIMITS.chars)}"` })).toThrow(/Split/);
    expect(() => checkData({ 'daily/2027-01-05.json': '1' })).toThrow(/outside data\/daily/);
    expect(JSON.parse(packData(DATA))).toEqual({ a: { n: 1 }, b: { n: 2 } });
  });

  it('answers views over the bridge', async () => {
    const v = 'a'.repeat(32);
    expect(dataBase(`/g/${v}/rules.js`)).toBe(`/g/${v}`);
    expect(dataBase(`https://f.test/f/${v}?embed=1`)).toBe(`/g/${v}`);
    expect(dataBase(`/f/${v}${v}`)).toBeNull();
    const signed = v + 'b'.repeat(40);
    expect(dataBase(`/g/${signed}/rules.js`)).toBe(`/g/${signed}`);
    expect(dataBase(`https://f.test/f/${signed}`)).toBe(`/g/${signed}`);
    const call = dataBridge(() => 'next', loaderOf(DATA));
    expect(await call('match', 'data', { key: 'a' })).toEqual({ ok: true, data: { n: 1 } });
    expect(await call('match', 'data', { key: '../a' })).toMatchObject({ ok: false });
    expect(await call('match', 'data', { key: 'c' })).toMatchObject({ ok: false });
    expect(await call('match', 'move', {})).toBe('next');
  });
});

describe('built games', () => {
  let kit: KitBuild;
  let box: Executor;
  beforeAll(async () => {
    kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
    box = await createSandbox();
  });
  const source = (body: string, head = '') => ({
    'game.tsx': `import { defineGame, useData } from 'zolvery';
${head}
export const game = defineGame({ name: 'T', ${body} });
export default function View() { return <p>{useData('a')?.n}</p>; }`,
  });
  const RULES = `daily: { optional: true }, data: true, setup: ({ content }: any) => ({ n: content.n }),
    moves: { inc(s) { s.n++; } }, end: (s) => (s.n >= 12 ? { winners: [0] } : null), bot: () => ['inc']`;

  it('limits the size of each bundle', async () => {
    const big = 'x'.repeat(GAME_SIZE.bundle);
    const rules = source(
      `setup: () => ({ n: big.length }), moves: {}`,
      "import big from './big.txt';",
    );
    await expect(compileGame({ ...rules, 'big.txt': big }, kit)).rejects.toThrow(
      /rules are .* over the limit of 384 KB/,
    );
    const view = {
      'game.tsx': `import { defineGame } from 'zolvery'; import big from './big.txt';
export const game = defineGame({ name: 'T', setup: () => ({}), moves: {} });
export default function View() { return <p>{big}</p>; }`,
      'big.txt': big,
    };
    await expect(compileGame(view, kit)).rejects.toThrow(/view is .* over the limit/);
    await expect(
      compileGame({ ...view, 'big.txt': 'x'.repeat(GAME_SIZE.source) }, kit),
    ).rejects.toThrow(/larger than 1 MB/);
  });

  it('keeps data out of the bundle and checks games with it', async () => {
    const data = files({ a: { n: 1, mark: 'only-in-data' }, 'daily/2027-01-05': { n: 9 } });
    const built = await packGame(source(RULES), kit, box, { data });
    expect(built.rules + built.frame.html).not.toContain('only-in-data');
    const other = await packGame(source(RULES), kit, box, { data: { ...data, a: '{"n":2}' } });
    expect(other.version).not.toBe(built.version);
    const rules = sandboxRules(box, built.rules, loaderOf(data));
    expect((await play(rules, { day: '2027-01-05' })).state.n).toBe(9);

    const test = `import { expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { game } from './game';
import a from './data/a.json';
it('loads', async () => {
  expect((await play(game)).state.n).toBe(a.n);
  expect(gameData()['daily/2027-01-05'].n).toBe(9);
});`;
    const slow = await createSandbox({ limits: { ticks: TEST_TICKS } });
    const r = await checkGame({ ...source(RULES), 'game.test.ts': test }, kit, box, {
      data,
      testExecutor: slow,
    });
    expect(r.report.problems).toEqual([]);
    expect(r.report.checks.find((c) => c.id === 'data')?.status).toBe('pass');

    const broken = await checkGame(source(RULES), kit, box, {
      data: { ...data, 'daily/2027-01-05': '{"n":{"toString":1}}' },
    });
    expect(broken.report.ok).toBe(false);
    await expect(
      compileGame(source(RULES, "import a from './data/a.json'; console.log(a);"), kit, data),
    ).rejects.toThrow(/is a data file/);
  });

  it('replays a real-time game with its data', async () => {
    const rt = source(`data: true, setup: ({ content }: any) => ({ n: content.n }), moves: {},
      end: (s) => (s.n >= 20 ? { winners: [0] } : null),
      realtime: { rate: 10, maxSteps: 100, tick(s, _, { content }) { s.n += content.n; }, sample: () => null }`);
    const r = await checkGame(rt, kit, box, { data: DATA, extra: [localCrossCheck(box)] });
    expect(r.report.problems).toEqual([]);
  });
});

import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { createSandbox, type Executor } from '@aprovan/rules-sandbox';
import { beforeAll, expect, it } from 'vitest';
import * as whole from '../index';
import { sandboxRules } from '../runtime/rules';
import { play } from '../test';
import {
  buildKit,
  CompileError,
  compileGame,
  compileTest,
  earlierRules,
  frameKit,
  GAME_SIZE,
  type GameSource,
  type KitBuild,
  packGame,
} from './index';
import { facade, importedNames } from './modules';
import { sliceFor, sliceKit } from './slices';

let kit: KitBuild;
let box: Executor;
beforeAll(async () => {
  kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
  box = await createSandbox();
});

const source = (extra = '', body = '') => `
import { useState } from 'react';
import { defineGame, Button, Board } from 'zolvery';
${extra}
export const game = defineGame({ name: 'T', setup: () => ({ n: 1 }), moves: { inc(s) { s.n++; ${body} } } });
export default function View() { const [x] = useState(0); return <Board><Button>{x}</Button></Board>; }`;

const problems = (files: GameSource) =>
  compileGame(files, kit).then(
    () => [],
    (e) => (e instanceof CompileError ? e.problems : Promise.reject(e)),
  );

it('splits rules from the view', async () => {
  const out = await compileGame(
    {
      'game.tsx': source(
        `import words from './words.txt'; import './a.css'; import { two } from './lib';`,
        's.n += two + words.length;',
      ),
      'lib.ts': 'export const two: number = 2;',
      'words.txt': 'abc',
      'a.css': '.a { color: red }',
    },
    kit,
  );
  expect(out.rules).not.toMatch(/useState|can't be used/);
  expect(out.view).toContain('require("zolvery/view")');
  expect(out.css).toContain('.a');
  const m = await play(sandboxRules(box, out.rules));
  await m.move(['inc']);
  expect(m.state).toEqual({ n: 7 });
});

it('fails when rules reach the view', async () => {
  const out = await compileGame({ 'game.tsx': source('', 'useState(1);') }, kit);
  const m = await play(sandboxRules(box, out.rules));
  await expect(m.move(['inc'])).rejects.toThrow(/can't be used in rules/);
});

it('refuses imports outside the game', async () => {
  for (const spec of [
    'node:fs',
    '/etc/passwd',
    'https://example.com/x.js',
    '../secret',
    'zolvery/view',
    'esbuild',
  ]) {
    expect(await problems({ 'game.tsx': source(`import x from '${spec}';`, 'x;') })).not.toEqual(
      [],
    );
  }
  expect(await problems({ 'game.tsx': source('', `import('./x');`) })).not.toEqual([]);
  expect(await problems({ '../x.ts': '' })).toHaveLength(1);
  expect(await problems({})).toHaveLength(1);
});

it('reports where a syntax error is', async () => {
  const [p] = await problems({ 'game.tsx': 'const a = ;\n' });
  expect(p).toMatchObject({ file: 'game.tsx', line: 1 });
});

it('drops rules from a view that never reads them', async () => {
  const files = {
    'game.tsx': source(`import words from './words.txt';`, 's.n += words.length;'),
    'words.txt': 'only-for-rules',
  };
  const out = await compileGame(files, kit);
  expect(out.rules).toContain('only-for-rules');
  expect(out.view).not.toContain('only-for-rules');
  const reads = { ...files, 'game.tsx': files['game.tsx'].replace('{x}', '{game.name}') };
  expect((await compileGame(reads, kit)).view).toContain('defineGame');
});

it('gives a build only the kit modules it imports', () => {
  const names = importedNames(
    [`import { defineGame, grid as g /* board */ } from 'zolvery';\nimport * as r from './r';`],
    ['zolvery'],
  );
  expect(names).toContain('grid');
  const code = facade(kit.guest, 'zolvery', names!);
  expect(code).toContain('./core.js');
  expect(code).toContain('./play/grid.js');
  expect(code).not.toContain('./play/physics.js');
  // Every name leads straight to the file that defines it.
  for (const part of [kit.guest, kit.harness!])
    for (const table of Object.values(part.exports))
      expect(Object.values(table)).not.toContainEqual(
        expect.stringMatching(/guest|play\/index|runtime\/index/),
      );
});

/** The kit with one more module, larger than any bundle may be. */
function grown(): KitBuild {
  const huge = 'x'.repeat(GAME_SIZE.bundle);
  const grow = (part: KitBuild['guest']): KitBuild['guest'] => ({
    ...part,
    ...(part.slices
      ? {
          slices: {
            ...part.slices,
            'play/huge.js': {
              slices: [{ code: [[0, `var huge = "${huge}";`]], inner: [], outer: [] }],
              exports: { huge: [0, 'huge'] },
            },
          },
        }
      : { files: { ...part.files, 'play/huge.js': `export const huge = "${huge}";` } }),
    exports: Object.fromEntries(
      Object.entries(part.exports).map(([spec, t]) => [spec, { ...t, huge: 'play/huge.js' }]),
    ),
  });
  return { ...kit, guest: grow(kit.guest), harness: grow(kit.harness!) };
}

it('still finds every kit name however a game imports it', async () => {
  const big = grown();
  const forms = [
    [`import * as k from 'zolvery';`, 'k.grid(2).cells.length'],
    [`import * as k from 'zolvery';`, `k['grid'](2).cells.length`],
    [`import { grid } /* c */ from 'zolvery';`, 'grid(2).cells.length'],
    [`import { \\u0067rid } from 'zolvery';`, 'grid(2).cells.length'],
    [`export { grid } from 'zolvery'; import { grid } from './lib';`, 'grid(2).cells.length'],
    [`import { grid } from 'zolv\\u0065ry';`, 'grid(2).cells.length'],
  ];
  for (const [head, use] of forms) {
    const out = await compileGame(
      {
        'game.tsx': source(`import { n } from './lib';`, 's.n = n;'),
        'lib.js': `${head} export const n = ${use};`,
      },
      big,
    );
    const m = await play(sandboxRules(box, out.rules));
    await m.move(['inc']);
    expect(m.state).toEqual({ n: 4 });
  }
  const program = await compileTest(
    { 'game.test.ts': `import * as t from 'vitest'; t.it('runs', () => t.expect(1).toBe(1));` },
    'game.test.ts',
    big,
  );
  expect(program.length).toBeLessThan(GAME_SIZE.bundle);
  expect(
    await problems({ 'game.tsx': source(`import { nope } from 'zolvery';`, 'nope;') }),
  ).toEqual([expect.objectContaining({ message: expect.stringContaining('nope') })]);
});

it('gives tests the runtime names they import', async () => {
  const program = await compileTest(
    {
      'game.tsx': source(),
      'game.test.ts': `import { it } from 'vitest'; import { chance } from 'zolvery/runtime';
        import { play } from 'zolvery/test'; import { game } from './game';
        it('runs', async () => { await play(game); chance; });`,
    },
    'game.test.ts',
    kit,
  );
  expect(program).toContain('chance');
  expect(program).not.toContain('splitMessage');
});

it('gives tests only the kit declarations they reach', async () => {
  const harness = kit.harness!;
  expect(harness.slices).toBeDefined();
  for (const [file, names] of Object.entries(harness.optional!))
    for (const name of Object.keys(names))
      expect(harness.slices![file].slices.some((s) => s.outer.some(([l]) => l === name))).toBe(
        true,
      );
  const reached = (...words: string[]) =>
    Object.keys(sliceFor(harness, new Set(['runTests', 'play']), () => new Set(words)));
  expect(reached()).toContain('runtime/engine.js');
  expect(reached()).not.toContain('runtime/mini/check.js');
  expect(reached()).not.toContain('runtime/widget.js');
  expect(reached('mini')).toContain('runtime/mini/check.js');
  expect(reached('widget')).toContain('runtime/widget.js');

  const run = async (body: string) => {
    const program = await compileTest(
      {
        'game.tsx': source(),
        'game.test.ts': `import { expect, it } from 'vitest'; import { play } from 'zolvery/test';
          import { game } from './game';
          const sum = (v) => ({ scores: [v.n], board: { rows: 1, cols: 1, cells: [{}] } });
          it('runs', async () => { const m = await play(game); ${body} });`,
      },
      'game.test.ts',
      kit,
    );
    return box.run(program, [0]);
  };
  expect(await run(`await m.move(['inc']); expect(m.state.n).toBe(2);`)).toBeNull();
  expect(await run(`expect((await m.summary(sum)).scores).toEqual([1]);`)).toBeNull();
  expect(
    await run(
      `const v = await m.mini({ view: () => ({ parts: [{ choices: { items: [{ id: 'ok', label: 'Go' }] } }], moves: [{ to: 0, move: ['inc'] }] }) });
       expect(v.parts).toHaveLength(1);`,
    ),
  ).toBeNull();
  expect(
    await run(`expect((await m.widget({ view: () => ({ moves: [] }) }, sum)).moves).toEqual([]);`),
  ).toBeNull();
  expect(await run(`await m['mi' + 'ni']({});`)).toMatch(/Write "mini" out/);
});

it('follows renamed and passed-on kit names in tests', async () => {
  const files = {
    'a.js':
      'var one = 1, two = 2, n = 0; function up() { return ++n; }\nexport { one, two as deux, up };',
    'b.js': 'import { deux } from "./a.js";\nexport * from "./a.js";\nexport { deux as pair };',
    'c.js':
      'import { pair, up } from "./b.js";\nvar both = pair + up();\nboth += 0;\nexport { both };',
  };
  const sliced = sliceKit(
    { files, exports: { zolvery: { pair: 'b.js', deux: 'a.js', both: 'c.js' } } },
    fileURLToPath(import.meta.url),
  );
  expect(sliced.exports.zolvery.pair).toBe('a.js');
  expect(facade(sliced, 'zolvery', new Set(['pair']))).toBe(
    'export { deux as pair } from "./a.js";',
  );
  const out = sliceFor(sliced, new Set(['both']), () => new Set());
  expect(Object.keys(out).sort()).toEqual(['a.js', 'c.js']);
  expect(out['a.js']).not.toContain('one');
  const odd = { files: { 'a.js': 'import * as b from "./b.js";' }, exports: {} };
  expect(sliceKit(odd, fileURLToPath(import.meta.url))).toBe(odd);

  const program = await compileTest(
    {
      'game.test.ts': `import { it } from 'vitest'; import { carryMini } from 'zolvery/runtime';
        it('runs', () => { if (typeof carryMini !== 'function') throw new Error('missing'); });`,
    },
    'game.test.ts',
    kit,
  );
  expect(await box.run(program, [0])).toBeNull();
});

it('builds the same rules the earlier way', async () => {
  const earlier = await earlierRules(fileURLToPath(new URL('..', import.meta.url)), kit);
  const files = { 'game.tsx': source() };
  const packed = await packGame(files, kit, box, { earlier });
  expect(packed.earlier).not.toBe(packed.rules);
  const m = await play(sandboxRules(box, packed.earlier!));
  await m.move(['inc']);
  expect(m.state).toEqual({ n: 2 });
});

/** Runs a frame's runtime and returns the modules it offers. */
function start(runtime: string): Record<string, any> {
  const window: any = { console, setTimeout, clearTimeout, queueMicrotask };
  window.window = window;
  runInNewContext(runtime, window);
  return window.__patchwork.modules;
}

/** Runs a compiled view against its frame and returns what it rendered. */
async function render(files: GameSource) {
  const out = await compileGame(files, kit);
  const frame = frameKit(kit.frame, out.uses);
  const modules = start(frame.runtime);
  const module = { exports: {} as any };
  const view = { ...modules['zolvery/view'], withMatch: (v: unknown) => v };
  const require = (id: string) => (id === 'zolvery/view' ? view : modules[id]);
  new Function('require', 'module', 'exports', out.view)(require, module, module.exports);
  return { out, frame, modules, shown: module.exports.default() };
}

it('gives a frame only the kit its view uses', async () => {
  const files = {
    'game.tsx': source(`import { grid } from 'zolvery';`, 's.n = grid(2).size;').replace(
      'const [x] = useState(0);',
      'const x = 0;',
    ),
  };
  const { out, frame, modules, shown } = await render(files);
  expect(out.uses?.names).toEqual(['Board', 'Button']);
  expect(Object.keys(modules.zolvery).sort()).toEqual(['Board', 'Button']);
  expect(shown.type).toBe(modules.zolvery.Board);
  const all = frameKit(kit.frame);
  expect(frame.runtime.length).toBeLessThan(all.runtime.length * 0.6);
  expect(frame.css.length).toBeLessThan(all.css.length);
  expect(frame.css).toContain('.z-button');
  expect(frame.css).not.toContain('.z-mj-art');
  expect(all.css).toContain('.z-mj-art');
  const packed = await packGame(files, kit, box);
  expect(packed.frame.html.length).toBeLessThan(all.runtime.length + all.css.length);
});

it('loads kit names together and on their own', () => {
  const all = start(frameKit(kit.frame).runtime);
  expect(Object.keys(all.zolvery).sort()).toEqual(Object.keys(whole).sort());
  expect(all.react.default.useState).toBe(all.react.useState);
  expect(typeof all['zolvery/view'].withMatch).toBe('function');
  for (const [i, [name, value]] of Object.entries(whole).entries()) {
    expect(typeof all.zolvery[name], name).toBe(typeof value);
    expect(JSON.stringify(all.zolvery[name]), name).toBe(JSON.stringify(value));
    if (i % 20) continue;
    const one = start(frameKit(kit.frame, { names: [name], classes: [] }).runtime).zolvery;
    expect(typeof one[name], name).toBe(typeof value);
    expect(JSON.stringify(one[name]), name).toBe(JSON.stringify(value));
  }
});

it('finds the kit names a view reads however it imports them', async () => {
  const forms = [
    [`import * as k from 'zolvery';`, 'k.grid(2).cells.length'],
    [`import * as k from 'zolvery';`, `k['grid'](2).cells.length`],
    [`import { grid } /* c */ from 'zolvery';`, 'grid(2).cells.length'],
    [`import { \\u0067rid } from 'zolvery';`, 'grid(2).cells.length'],
    [`import { grid } from 'zolv\\u0065ry';`, 'grid(2).cells.length'],
    [`import { grid } from './again';`, 'grid(2).cells.length'],
    [`import * as a from './again';`, 'a.grid(2).cells.length'],
  ];
  for (const [head, use] of forms) {
    const { out, shown } = await render({
      'game.tsx': `import { n } from './lib'; export const game = {}; export default () => n;`,
      'lib.js': `${head} export const n = ${use};`,
      'again.js': `export { grid } from 'zolvery';`,
    });
    expect(shown, head).toBe(4);
    expect(out.uses?.names, head).toEqual(['grid']);
  }
});

it('gives a frame the whole kit when its use is unknown', async () => {
  const forms = [
    [`import * as k from 'zolvery';`, `k[globalThis.pick](2).cells.length`],
    [`const k = require('zolvery');`, 'k.grid(2).cells.length'],
    [`const { grid } = require('zolvery');`, 'grid(2).cells.length'],
    [`const k = require('zolvery');`, `k['\\u0067rid'](2).cells.length`],
    [`const k = require('zolvery');`, 'k.grid(2).cells.length'],
    [`const { grid } = require('zolvery');`, 'grid(2).cells.length'],
    [`const k = require('zolvery');`, `k['\\u0067rid'](2).cells.length`],
    [
      `import * as k from 'zolvery';`,
      `Object.entries(k).find(([n]) => n === globalThis.pick)[1](2).cells.length`,
    ],
    [`const r = require; const k = r('zolv' + 'ery');`, `k.grid(2).cells.length`],
    [`const k = window.__patchwork.modules.zolvery;`, `k.grid(2).cells.length`],
    [`import * as a from './again';`, `a[globalThis.pick](2).cells.length`],
  ];
  for (const [head, use] of forms) {
    const out = await compileGame(
      {
        'game.tsx': `import { n } from './lib'; export const game = {}; export default () => n;`,
        'lib.js': `${head} export const n = ${use};`,
        'again.js': `export * from 'zolvery';`,
      },
      kit,
    );
    expect(out.uses, head).toBeUndefined();
  }
});

it('keeps the styles of kit classes a game names itself', async () => {
  const view = (body: string) =>
    `export const game = {}; export default () => <p className={${body}} />;`;
  const named = await compileGame({ 'game.tsx': view(`'z-mj-art'`) }, kit);
  expect(frameKit(kit.frame, named.uses).css).toContain('.z-mj-art');
  const stored = await compileGame({ 'game.tsx': view(`'a'`) }, kit, { a: '"z-mj-art"' });
  expect(stored.uses?.classes).toEqual(['z-mj-art']);
  const joined = await compileGame({ 'game.tsx': view(`\`z-\${globalThis.x}\``) }, kit);
  expect(joined.uses?.classes).toBeNull();
  expect(frameKit(kit.frame, joined.uses).css).toBe(frameKit(kit.frame).css);
});

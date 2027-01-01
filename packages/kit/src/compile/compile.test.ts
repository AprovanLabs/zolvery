import { fileURLToPath } from 'node:url';
import { createSandbox, type Executor } from '@aprovan/rules-sandbox';
import { beforeAll, expect, it } from 'vitest';
import { sandboxRules } from '../runtime/rules';
import { play } from '../test';
import {
  buildKit,
  CompileError,
  compileGame,
  compileTest,
  earlierRules,
  type GameSource,
  type KitBuild,
  packGame,
} from './index';
import { facade, importedNames } from './modules';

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
  const code = facade(kit.guest, 'zolvery', names);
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

it('still finds every kit name however a game imports it', async () => {
  const forms = [
    [`import * as k from 'zolvery';`, 'k.grid(2).cells.length'],
    [`const k = require('zolvery');`, 'k.grid(2).cells.length'],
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
      kit,
    );
    const m = await play(sandboxRules(box, out.rules));
    await m.move(['inc']);
    expect(m.state).toEqual({ n: 4 });
  }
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

it('builds the same rules the earlier way', async () => {
  const earlier = await earlierRules(fileURLToPath(new URL('..', import.meta.url)), kit);
  const files = { 'game.tsx': source() };
  const packed = await packGame(files, kit, box, { earlier });
  expect(packed.earlier).not.toBe(packed.rules);
  const m = await play(sandboxRules(box, packed.earlier!));
  await m.move(['inc']);
  expect(m.state).toEqual({ n: 2 });
});

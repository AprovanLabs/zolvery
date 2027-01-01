import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { beforeAll, expect, it } from 'vitest';
import { splitSummary } from '../runtime/summary';
import { buildKit, compileGame, type GameSource, type KitBuild } from './index';

let kit: KitBuild;
beforeAll(async () => {
  kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
});

const game = (head = `import { defineGame, SIDE_WINS, suitOf } from 'zolvery';`, kitName = '') => ({
  'game.tsx': `${head}
export const game = ${kitName}defineGame({
  name: 'T',
  setup: () => ({ suit: ${kitName}suitOf('AS') }),
  moves: { inc(s) { s.n = 1; } },
  boards: { wins: ${kitName}SIDE_WINS },
});
export default function View() { return null; }`,
});
const summary = `import { defineSummary } from 'zolvery'; export default defineSummary(() => null);`;

const mini = (head: string, use: string) => `${head}
export default defineMini({ view: () => ({ prompt: String(${use}), parts: [], moves: [] }) });`;

const views = [
  mini(`import { defineMini } from 'zolvery';`, `'one'`),
  mini(`import { defineMini, MINI_SUITS } from 'zolvery';`, `MINI_SUITS.S`),
  mini(
    `import { defineMini, grid, miniButton, miniGrid, rankValue } from 'zolvery';`,
    `[grid(2).size, rankValue('AS'), miniButton, miniGrid, 'realtime']`,
  ),
  mini(`import { defineMini } from 'zolvery'; import * as k from 'zolvery';`, `k.grid(2).size`),
];

const built = async (files: GameSource, from = kit) =>
  splitSummary((await compileGame(files, from)).rules);

it('compiles the same rules whatever mini.ts holds', async () => {
  const games: GameSource[] = [
    game(),
    { ...game(), 'summary.ts': summary },
    game(`import * as k from 'zolvery';`, 'k.'),
  ];
  for (const files of games) {
    const plain = (await built(files)).rules;
    for (const view of views) {
      const out = await built({ ...files, 'mini.ts': view });
      expect(out.summary).toContain('game:mini.ts');
      expect(out.rules).toBe(plain);
    }
  }
});

it('compiles the same rules when mini kit code changes', async () => {
  const { files, exports } = kit.guest;
  const changed: KitBuild = {
    ...kit,
    guest: {
      files: {
        ...Object.fromEntries(
          Object.entries(files).map(([f, text]) => [
            f,
            f.startsWith('mini/') ? `${text}\nexport const later = console.log('later');` : text,
          ]),
        ),
        'mini/later.js': `import { suitOf } from './play/cards.js'; export const AAA = suitOf('AS');`,
      },
      // A new name that sorts first would otherwise move the modules it imports.
      exports: { zolvery: { AAA: 'mini/later.js', ...exports.zolvery } },
    },
  };
  const view = mini(`import { defineMini, miniGrid } from 'zolvery';`, `miniGrid`);
  const games: GameSource[] = [
    { ...game(), 'mini.ts': view },
    { ...game(`import * as k from 'zolvery'; // AAA miniGrid`, 'k.'), 'mini.ts': view },
  ];
  for (const g of games) {
    const before = await built(g);
    const after = await built(g, changed);
    expect(after.summary).not.toBe(before.summary);
    expect(after.rules).toBe(before.rules);
  }
});

it('keeps mini kit code out of rules', async () => {
  const files = game(`import { defineGame, SIDE_WINS, suitOf, MINI_SUITS } from 'zolvery';`);
  files['game.tsx'] = files['game.tsx'].replace(`suitOf('AS')`, `suitOf('AS') + MINI_SUITS.S`);
  await expect(compileGame(files, kit)).rejects.toThrow(`Only mini.ts can`);
});

it('hands pictures in art/ to the view and their names to the mini view', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"/>';
  const files = { ...game(), 'mini.ts': views[0] };
  const plain = await compileGame(files, kit);
  const out = await compileGame({ ...files, 'art/rosette.svg': svg }, kit);
  expect(splitSummary(out.rules).rules).toBe(splitSummary(plain.rules).rules);
  expect(out.view).toContain(Buffer.from(svg).toString('base64'));
  const sum = runInNewContext(splitSummary(out.rules).summary!);
  expect(sum({ view: {}, ctx: {}, ask: 'mini', art: true }).value.files).toEqual(['rosette']);
  await expect(compileGame({ ...files, 'art/1.svg': svg }, kit)).rejects.toThrow('art/1.svg');
  await expect(compileGame({ ...files, 'art/a.webp': svg }, kit)).rejects.toThrow('.svg or .png');
});

it('leaves art/ alone in games that share no pictures', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"/>';
  const plain = await compileGame({ ...game(), 'art/1.svg': svg }, kit);
  expect(plain.view).not.toContain('keepArt');
  const shown = game(`import { defineGame, Figure, SIDE_WINS, suitOf } from 'zolvery';`);
  shown['game.tsx'] = shown['game.tsx'].replace('return null', 'return <Figure art="rose" />');
  const out = await compileGame({ ...shown, 'art/rose.svg': svg }, kit);
  expect(out.view).toContain(Buffer.from(svg).toString('base64'));
});

it('hands over the shapes of pictures that paint with currentColor', async () => {
  const svg = (body: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" color="#fa0" stroke-width="2">${body}</svg>`;
  const files = { ...game(), 'mini.ts': views[0] };
  const plain = await compileGame(files, kit);
  const rose = svg('<g><path d="M1 1h5v5z" fill="currentColor" fill-opacity="0.5"/></g>');
  const out = await compileGame({ ...files, 'art/rose.svg': rose }, kit);
  expect(splitSummary(out.rules).rules).toBe(splitSummary(plain.rules).rules);
  expect(out.view).toContain('M1 1h5v5z');
  expect(out.view).toContain('fillOpacity');
  const sum = runInNewContext(splitSummary(out.rules).summary!);
  expect(sum({ view: {}, ctx: {}, ask: 'mini', art: true }).value.files).toEqual([
    ['rose', '#ffaa00'],
  ]);
  for (const body of [
    '<script>currentColor</script>',
    '<path fill="currentColor" onclick="x()"/>',
    '<path fill="currentColor" stroke="url(#a)"/>',
  ])
    await expect(compileGame({ ...files, 'art/rose.svg': svg(body) }, kit)).rejects.toThrow(
      'art/rose.svg',
    );
});

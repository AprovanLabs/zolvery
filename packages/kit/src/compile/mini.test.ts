import { fileURLToPath } from 'node:url';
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

import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  argsFor,
  CATALOG,
  names,
  PER_JOB,
  readTree,
  select,
  type Tree,
  titleIn,
} from './select-e2e';

const catalog = CATALOG.map((c) => `${c}.spec.ts`);
const tree: Tree = {
  games: ['hop', 'leap', 'skip', 'jump'],
  e2e: {
    ...Object.fromEntries(catalog.map((f) => [f, ''])),
    'hop.spec.ts': '',
    'classics.spec.ts': "for (const g of ['leap']) open(g);",
    'other.spec.ts': "page.getByText('Big Hop'); readFileSync('apps/ios/bridge.js')",
    'people.ts': "open('jump')",
  },
  title: (g) => (g === 'hop' ? 'Big Hop' : null),
};
const specs = (...changed: string[]) => {
  const s = select(changed, tree);
  return s.all ? 'all' : s.specs;
};

describe('choosing browser tests', () => {
  it('runs the tests of changed games and of the catalog', () => {
    expect(specs('games/hop/game.tsx', 'docs/a.md', 'games/leap/a.test.ts')).toEqual(
      [...catalog, 'hop.spec.ts', 'other.spec.ts'].sort(),
    );
    expect(specs('games/leap/rules.md')).toEqual([...catalog, 'classics.spec.ts'].sort());
  });

  it('runs changed specs and specs that read changed files', () => {
    expect(specs('e2e/hop.spec.ts', 'e2e/gone.spec.ts')).toEqual(['hop.spec.ts']);
    expect(specs('apps/ios/bridge.js')).toEqual(['other.spec.ts']);
    expect(specs('README.md', 'scripts/puzzles/x.ts', 'apps/web/src/a.test.ts')).toEqual([]);
    expect(specs('marketing/cli.mjs', '.agents/skills/a/SKILL.md')).toEqual([]);
  });

  it('runs everything when unsure', () => {
    expect(specs()).toBe('all');
    for (const f of [
      'packages/kit/src/api.ts',
      'apps/server/src/core/app.ts',
      'apps/web/src/legal/terms.md',
      'pnpm-lock.yaml',
      'playwright.config.ts',
      'e2e/people.ts',
      'games/gone/game.tsx',
      'games/skip/game.tsx',
      'games/jump/game.tsx',
      'something-new',
    ])
      expect(specs('games/hop/game.tsx', f), f).toBe('all');
    const hop = ['games/hop/game.tsx'];
    expect(select(hop, { ...tree, shared: () => true }).all).toBe(true);
    const { [catalog[0]]: _, ...fewer } = tree.e2e;
    expect(select(hop, { ...tree, e2e: fewer }).all).toBe(true);
    expect(select(hop, { ...tree, e2e: { ...tree.e2e, 'Odd.spec.ts': '' } }).all).toBe(true);
    const borrowed = { ...tree.e2e, 'b.spec.ts': "import { x } from './hop.spec';" };
    expect(select(['e2e/hop.spec.ts'], { ...tree, e2e: borrowed }).all).toBe(true);
  });

  it('finds slugs and titles', () => {
    expect(names("goto('/play/hop?mode=local')", 'hop')).toBe(true);
    expect(names("from '../games/hop/rules'", 'hop')).toBe(true);
    expect(names("'big-hop' 'hops'", 'hop')).toBe(false);
    expect(titleIn({ 'game.tsx': "const a = { name: 'X' }; defineGame({ name: 'Hop' })" })).toBe(
      'Hop',
    );
    expect(titleIn({ 'game.tsx': 'defineGame(hop())', 'rules.ts': "  name: 'Hop'," })).toBe('Hop');
  });

  it('knows this repository', () => {
    const real = readTree();
    for (const f of catalog) expect(real.e2e).toHaveProperty([f]);
    expect(select(['README.md'], real)).toMatchObject({ all: false });
    expect(real.shared?.('no-such-game')).toBe(false);
  });
});

describe('sharing tests among jobs', () => {
  const some = (n: number) => ({
    all: false as const,
    specs: Array.from({ length: n }, (_, i) => `${i}.spec.ts`),
    why: '',
  });

  it('uses as few jobs as fit', () => {
    expect(argsFor({ all: true, why: '' }, 3, 3, 'l')).toBe('--shard=3/3');
    expect(argsFor(some(0), 1, 3, 'l')).toBe('skip');
    expect(argsFor(some(5), 1, 3, 'l')).toBe('--test-list=l --shard=1/1');
    expect(argsFor(some(5), 2, 3, 'l')).toBe('skip');
    expect(argsFor(some(PER_JOB + 1), 2, 3, 'l')).toBe('--test-list=l --shard=2/2');
    expect(argsFor(some(PER_JOB * 9), 3, 3, 'l')).toBe('--test-list=l --shard=3/3');
  });

  it('runs everything without a usable base', () => {
    for (const base of ['', 'no-such-commit'])
      expect(
        execFileSync('node', ['scripts/select-e2e.ts', base, '2', '3', 'unused'], {
          encoding: 'utf8',
          stdio: 'pipe',
        }).trim(),
      ).toBe('--shard=2/3');
  });
});

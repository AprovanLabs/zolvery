import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { beforeAll, expect, it } from 'vitest';
import { buildKit } from '../compile';
import * as kit from '../index';
import * as mini from '../mini';
import { checkGame } from './index';
import { readReference, TOPICS } from './topics';
import { buildReference, buildTypes } from './types';

const src = fileURLToPath(new URL('..', import.meta.url));
let reference = '';
beforeAll(async () => {
  reference = await buildReference(src, await buildTypes(src));
}, 30_000);

it('describes everything a game can import', () => {
  const api = reference.slice(reference.indexOf('# API reference'));
  const missing = Object.keys(kit).filter(
    (name) =>
      name !== 'useData' &&
      name !== 'defineWidget' &&
      !(name in mini) &&
      !new RegExp(`(<|function |const |class )${name}\\b`).test(api),
  );
  expect(missing).toEqual([]);
  for (const hidden of ['RunStatus', 'MatchContext', 'useFit', 'import("react")', 'keyof typeof'])
    expect(api).not.toContain(hidden);
  expect(api).toContain("'flower'");
  expect(api).not.toMatch(/Move>/);
});

it('sends only the parts a request needs', () => {
  const r = readReference(reference);
  const core = r.pick('', '');
  expect(r.all).not.toContain('<!--');
  expect(core).not.toContain('<!--');
  expect(core.length).toBeLessThan(r.all.length * 0.6);
  for (const t of TOPICS) {
    expect(r.all, t.id).toContain(`### ${t.title}`);
    expect(core, t.id).not.toContain(`### ${t.title}`);
  }
  const cards = r.pick('A quick card game', '');
  expect(cards).toContain('### Card games');
  expect(cards).toContain('<Hand>');
  expect(cards).not.toContain('### Aiming games');
  expect(r.pick('Make it harder', "import { deck, type Card } from 'zolvery';")).toContain(
    '<Hand>',
  );
  expect(r.pick('dominoes', '')).toContain('### Card games');
  expect(r.pick('A game where one player is secretly a traitor', '')).toContain('hiddenRoles');
  expect(r.pick('mini golf', '')).toContain('### Aiming games');
  expect(r.pick('A strategy game with terrain and biomes', '')).toContain('function terrain');
  expect(r.pick('A game like Scrabble', '')).toContain('function findPlays');
  expect(r.pick('A game like Scrabble', '')).toContain('<LetterRack>');
  expect(r.pick('A board with ridges and chokepoints', '')).toContain('function makeLandforms');
  expect(r.pick('A sliding block puzzle', '')).toContain('function blockLayout');
  expect(r.pick('A sliding block puzzle', '')).toContain('function stepPuzzle');
  expect(r.pick('A maze game', '')).toContain('function generateMaze');
  expect(r.pick('Add fog of war', '')).toContain('function hideInFog');
  expect(r.pick('A drawing game for friends', '')).toContain('<SketchPad>');
  expect(r.pick('Make it harder', "orientation: 'any',")).toContain('function useRoom');
  expect(r.pick('A fantasy deck builder with card battles', '')).toContain('<DeckBuilder>');
  expect(r.pick('A fantasy deck builder', '')).toContain('<Hand>');
  expect(r.pick('A cooperative strategy game', '')).toContain('useTarget');
  expect(r.pick('A cooperative strategy game', '')).toContain('### Abilities and card effects');
  expect(r.pick('Steer a raft down a branching river', '')).toContain('function makeRiver');
  expect(r.pick('A card battler', '')).toContain('### Abilities and card effects');
  expect(r.pick('A simple game like Risk', '')).toContain('function territoryMap');
});

it('lists each token once', () => {
  const names = reference.match(/--z-[\w-]+(?=[:;])/g)!;
  expect(names).toContain('--z-accent');
  expect(new Set(names).size).toBe(names.length);
});

it('names only components the kit has', () => {
  const guide = reference.slice(0, reference.indexOf('# CSS tokens'));
  const used = [...guide.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1]);
  expect(used.filter((n) => !(n in kit))).toEqual([]);
});

it('shows an example that passes the checks', async () => {
  const game = readFileSync(new URL('./example/game.tsx', import.meta.url), 'utf8');
  expect(reference).toContain(game.trim());
  const files = {
    'game.tsx': game,
    'rules.md': 'Pick six apples.',
    'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"/>',
  };
  // Strict enough to be submitted for review.
  const r = await checkGame(files, await buildKit(src), await createSandbox(), {
    scan: { matches: 4 },
  });
  expect(r.report.problems).toEqual([]);
  expect(r.report.checks.filter((c) => c.status === 'warn')).toEqual([]);
});

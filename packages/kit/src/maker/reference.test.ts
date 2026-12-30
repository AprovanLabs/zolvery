import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { beforeAll, expect, it } from 'vitest';
import { buildKit } from '../compile';
import * as kit from '../index';
import { checkGame } from './index';
import { buildReference, buildTypes } from './types';

const src = fileURLToPath(new URL('..', import.meta.url));
let reference = '';
beforeAll(async () => {
  reference = await buildReference(src, await buildTypes(src));
}, 30_000);

it('describes everything a game can import', () => {
  const api = reference.slice(reference.indexOf('# API reference'));
  const missing = Object.keys(kit).filter(
    (name) => !new RegExp(`(<|function |const |class )${name}\\b`).test(api),
  );
  expect(missing).toEqual([]);
  for (const hidden of ['RunStatus', 'MatchContext', 'useFit', 'import("react")', 'keyof typeof'])
    expect(api).not.toContain(hidden);
  expect(api).toContain("'flower'");
  expect(api).not.toMatch(/Move>/);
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
  const r = await checkGame({ 'game.tsx': game }, await buildKit(src), await createSandbox());
  expect(r.report.problems).toEqual([]);
});

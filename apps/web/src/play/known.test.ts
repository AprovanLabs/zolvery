import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameDetail } from 'zolvery/platform';
import type { Ahead, HostSource } from '../app/sources';

let kept: Map<string, string>;
const load = async () => {
  vi.resetModules();
  return import('./known');
};
const game = (slug = 'g', o: object = {}) =>
  ({ slug, guide: 'Tap three times.', ...o }) as GameDetail;
const request = { fresh: false, query: new URLSearchParams() };
const source = (ahead?: () => Promise<Ahead>) => ({ ahead }) as HostSource;

beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  });
});
afterEach(() => vi.unstubAllGlobals());

it('remembers each game on its own', async () => {
  const { isNewcomer, learn } = await load();
  expect(isNewcomer(game())).toBe(true);
  learn(game());
  expect(isNewcomer(game())).toBe(false);
  expect(isNewcomer(game('other'))).toBe(true);
  expect((await load()).isNewcomer(game())).toBe(false);
  expect(isNewcomer(game('renamed', { formerly: ['g'] }))).toBe(false);
});

it('skips games without rules', async () => {
  const { hasRules, isNewcomer } = await load();
  for (const guide of [undefined, null, '', '  \n ']) {
    expect(hasRules(game('g', { guide }))).toBe(false);
    expect(isNewcomer(game('g', { guide }))).toBe(false);
  }
});

it('counts games played before the list existed as known, once', async () => {
  kept.set('zolvery.recent', '["old"]');
  const { isNewcomer } = await load();
  expect(isNewcomer(game('old'))).toBe(false);
  kept.set('zolvery.recent', '["g","old"]');
  expect(isNewcomer(game())).toBe(true);
});

it('keeps a bounded list and copes with bad or missing storage', async () => {
  kept.set('zolvery.known', JSON.stringify(Array.from({ length: 500 }, (_, i) => `g${i}`)));
  (await load()).learn(game());
  const list = JSON.parse(kept.get('zolvery.known')!);
  expect(list).toHaveLength(500);
  expect(list[0]).toBe('g');

  kept.set('zolvery.known', '{"odd":1}');
  expect((await load()).isNewcomer(game())).toBe(true);

  vi.stubGlobal('localStorage', undefined);
  const { isNewcomer, learn } = await load();
  learn(game());
  expect(isNewcomer(game())).toBe(false);
});

it('lets browser tests know every game and leaves chat apps alone', async () => {
  const { isNewcomer, learn } = await load();
  const { setHost } = await import('../app/host');
  setHost({ chat: true });
  expect(isNewcomer(game())).toBe(false);
  setHost(null);
  expect(isNewcomer(game())).toBe(true);
  kept.set('zolvery.known', '"all"');
  learn(game());
  expect(kept.get('zolvery.known')).toBe('"all"');
  expect(isNewcomer(game())).toBe(false);
});

it('asks only before a new match', async () => {
  const { isNewcomer, needsRules } = await load();
  expect(await needsRules(source(), game(), request)).toBe(true);
  expect(
    await needsRules(
      source(async () => 'new'),
      game(),
      request,
    ),
  ).toBe(true);
  expect(
    await needsRules(
      source(async () => 'closed'),
      game(),
      request,
    ),
  ).toBe(false);
  expect(
    await needsRules(
      source(() => Promise.reject(new Error())),
      game(),
      request,
    ),
  ).toBe(false);
  expect(isNewcomer(game())).toBe(true);
  expect(
    await needsRules(
      source(async () => 'begun'),
      game(),
      request,
    ),
  ).toBe(false);
  expect(isNewcomer(game())).toBe(false);
});

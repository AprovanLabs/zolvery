import { expect, it } from 'vitest';
import type { GameMeta, GameSummary } from 'zolvery/platform';
import { facts, fold, offers, picks, roots, sharedTag, similar, tagCounts } from './likeness';

const game = (slug: string, meta?: GameMeta, more: object = {}, seats = 4) =>
  ({
    slug,
    version: 'v',
    author: 'Zolvery',
    ownerId: null,
    icon: null,
    meta,
    manifest: { name: slug, description: '', seats: { min: seats, max: seats }, daily: null },
    ...more,
  }) as unknown as GameSummary;
const slugs = (list: GameSummary[]) => list.map((g) => g.slug);
const from = (slug: string) => ({ parent: { slug, name: slug, author: 'A' } });
const cards: GameMeta = { category: 'cards', tags: ['trick-taking'], length: 'long' };

it('reads facts from the rules', () => {
  const g = game('a');
  expect(facts(g)).toEqual({
    solo: false,
    multiplayer: true,
    daily: false,
    computer: false,
    offline: false,
    realtime: false,
    shared: false,
  });
  const bot = { ...g, manifest: { ...g.manifest, hasBot: true } };
  expect(facts(bot)).toMatchObject({ computer: true, offline: true });
});

it('groups families of remixes', () => {
  const list = [game('a'), game('b', undefined, from('a')), game('c', undefined, from('b'))];
  expect(roots(list).get('c')).toBe('a');
  expect(fold(list).count.get('a')).toBe(2);
  expect(slugs(fold(list.slice(1)).kept)).toEqual(['b']);
  const loop = [game('x', undefined, from('y')), game('y', undefined, from('x'))];
  expect(roots(loop).size).toBe(0);
});

it('suggests alike games and leaves out the rest', () => {
  const hearts = game('hearts', cards);
  const list = [
    hearts,
    game('euchre', cards),
    game('bridge', { category: 'cards' }),
    game('chess', { category: 'board' }, {}, 2),
    game('copy', cards, from('hearts')),
    game('secret', cards, { private: true }),
    game('hidden', cards, { hidden: true }),
  ];
  expect(slugs(similar(hearts, list))).toEqual(['euchre', 'bridge']);
  expect(slugs(similar(list[4], list))).toEqual(['euchre', 'bridge']);
  expect(slugs(similar(hearts, list, (g) => g.slug === 'euchre'))).toEqual(['bridge']);
  expect(similar(list[5], list)).toEqual([]);
});

it('finds company for games without details', () => {
  const list = [game('a'), game('b'), game('c', undefined, {}, 2)];
  expect(slugs(similar(list[0], list))).toEqual(['b']);
  const a = game('a', undefined, { also: ['c'] });
  expect(slugs(similar(a, [a, ...list.slice(1)]))).toEqual(['c', 'b']);
});

it('picks unplayed games and says why', () => {
  const board: GameMeta = { category: 'board' };
  const list = [
    game('hearts', cards),
    game('euchre', cards),
    game('spades', cards),
    game('chess', board, {}, 2),
    game('go', board, {}, 2),
  ];
  const got = picks(list, ['hearts', 'chess', 'gone'], undefined, 2);
  expect(got.map((p) => [p.game.slug, p.because.slug])).toEqual([
    ['euchre', 'hearts'],
    ['go', 'chess'],
  ]);
  expect(picks(list, [])).toEqual([]);
  expect(picks(list, ['hearts'], (g) => g.slug === 'euchre').map((p) => p.game.slug)).toEqual([
    'spades',
  ]);
});

it('weighs favorites first and never suggests them', () => {
  const board: GameMeta = { category: 'board' };
  const list = [
    game('chess', board, {}, 2),
    game('go', board, {}, 2),
    game('hearts', cards),
    game('euchre', cards),
    game('spades', cards),
  ];
  const got = picks(list, ['chess'], undefined, 3, ['hearts', 'euchre', 'gone']);
  expect(got.map((p) => [p.game.slug, p.because.slug, p.favorite])).toEqual([
    ['spades', 'hearts', true],
    ['go', 'chess', undefined],
  ]);
  expect(picks(list, [], undefined, 3, ['chess'])[0].game.slug).toBe('go');
});

it('counts a group around one device', () => {
  const g = game('party', undefined, {}, 1);
  const group = { min: 2, max: 8, start: 4, scoring: ['players' as const] };
  const room = { ...g, manifest: { ...g.manifest, hasBot: true, group } };
  expect(facts(room)).toMatchObject({ solo: false, multiplayer: true, computer: false });
});

it('offers a tag once enough games carry it', () => {
  const list = [game('a', cards), game('b', cards), game('c', cards, from('a'))];
  expect(offers(tagCounts(list), 'trick-taking')).toBe(false);
  expect(offers(tagCounts([...list, game('d', cards)]), 'trick-taking')).toBe(true);
});

it('weighs a shared tag, the first above all, over a shared category', () => {
  const keel = game('keel', {
    category: 'cards',
    tags: ['social-deduction', 'trick-taking'],
    length: 'medium',
  });
  const list = [
    keel,
    game('rummy', { category: 'cards', tags: ['sets-and-runs'], length: 'medium' }),
    game('mafia', { category: 'party', tags: ['social-deduction'], length: 'medium' }, {}, 5),
    game('euchre', { category: 'cards', tags: ['trick-taking'], length: 'medium' }),
  ];
  expect(slugs(similar(keel, list))).toEqual(['mafia', 'euchre', 'rummy']);
  expect(sharedTag(keel, list[2])).toBe('social-deduction');
  expect(sharedTag(keel, list[1])).toBeUndefined();
});

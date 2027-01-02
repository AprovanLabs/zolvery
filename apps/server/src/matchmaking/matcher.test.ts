import { expect, it } from 'vitest';
import {
  ANY_MATCH,
  MATCHMAKING_LIMITS as L,
  type MatchGame,
  type MatchWishes,
} from 'zolvery/platform';
import { findGroups, type Seeker, seatsFor } from './matcher';

const game = (sizes: number[], o: Partial<MatchGame> & { players?: number } = {}): MatchGame => {
  const { players = sizes[0], ...rest } = o;
  const setup = { players, sizes, settings: {} };
  return { live: setup, unhurried: setup, length: 'medium', ranked: true, order: 100, ...rest };
};
const games = new Map([
  ['duel', game([2], { order: 1 })],
  ['other', game([2], { length: 'long' })],
  ['crowd', game([2, 3, 4], { players: 3, order: 150 })],
  ['four', game([4], { unhurried: null, ranked: false })],
]);
const seek = (
  id: string,
  w: Partial<MatchWishes> = {},
  since = 0,
  apart: string[] = [],
): Seeker => {
  const wishes = { ...ANY_MATCH, ...w };
  return { id, wishes, since, apart: new Set(apart), seats: seatsFor(wishes, games) };
};
const find = (list: Seeker[], now = 0) => findGroups(list, games, now, { random: () => 0 });
const later = L.gatherMs.live;

it('pairs two open players at a well-known game at once', () => {
  expect(find([seek('a'), seek('b')])).toEqual([
    { game: 'duel', pace: 'live', ranked: false, players: ['a', 'b'] },
  ]);
  expect(find([seek('a')])).toEqual([]);
});

it('prefers the game someone asked for', () => {
  expect(find([seek('a'), seek('b', { games: ['other'] })])[0].game).toBe('other');
  expect(find([seek('a', { games: ['duel'] }), seek('b', { games: ['other'] })])).toEqual([]);
});

it('keeps to sizes, lengths, and ranked play', () => {
  expect(find([seek('a', { sizes: ['few'] }), seek('b')], later)).toEqual([]);
  expect(find([seek('a', { lengths: ['long'] }), seek('b')])[0].game).toBe('other');
  expect(find([seek('a', { ranked: true }), seek('b')], later)).toEqual([]);
  expect(find([seek('a', { ranked: true }), seek('b', { ranked: true })])[0].ranked).toBe(true);
});

it('fills larger tables and waits briefly for the usual size', () => {
  const crowd = (id: string) => seek(id, { games: ['crowd'] });
  expect(find([crowd('a'), crowd('b')])).toEqual([]);
  expect(find([crowd('a'), crowd('b')], later)[0].players).toEqual(['a', 'b']);
  expect(find(['a', 'b', 'c', 'd'].map(crowd))[0].players).toHaveLength(4);
  const four = ['a', 'b', 'c', 'd'].map((id) => seek(id, { games: ['four'] }));
  expect(find(four.slice(0, 3), later)).toEqual([]);
  expect(find(four)[0].players).toHaveLength(4);
});

it('widens skill as the wait grows', () => {
  const pair = [seek('a', { skill: 'new' }), seek('b', { skill: 'casual' })];
  expect(find(pair)).toEqual([]);
  expect(find(pair, later)).toHaveLength(1);
  const far = [seek('a', { skill: 'new' }), seek('b', { skill: 'keen' })];
  expect(find(far, later)).toEqual([]);
  expect(find(far, 3 * later)).toHaveLength(1);
  expect(find([seek('a', { skill: 'new' }), seek('b')])).toHaveLength(1);
});

it('never seats players kept apart', () => {
  expect(find([seek('a'), seek('b', {}, 0, ['a'])])).toEqual([]);
  expect(find([seek('a'), seek('b', {}, 1, ['a']), seek('c', {}, 2)])[0].players).toEqual([
    'a',
    'c',
  ]);
  const four = ['a', 'b', 'c', 'd'].map((id) =>
    seek(id, { games: ['four'] }, 0, id === 'd' ? ['c'] : []),
  );
  expect(find(four, later)).toEqual([]);
});

it('matches paces, trying live first for those open to either', () => {
  const slow = seek('a', { pace: 'unhurried' });
  expect(find([slow, seek('b')], later)).toEqual([]);
  const either = seek('b', { pace: 'either' });
  expect(find([slow, either])).toEqual([]);
  expect(find([slow, either], later)[0].pace).toBe('unhurried');
  expect(find([slow, either, seek('c')], later)[0]).toMatchObject({
    pace: 'live',
    players: ['b', 'c'],
  });
});

it('serves whoever waited longest and bounds the work', () => {
  const list = [seek('c', {}, 3), seek('a', {}, 1), seek('b', {}, 2)];
  expect(find(list)[0].players).toEqual(['a', 'b']);
  const many = Array.from({ length: 20 }, (_, i) => seek(`p${i}`, {}, i));
  expect(findGroups(many, games, 100, { most: 3 })).toHaveLength(3);
});

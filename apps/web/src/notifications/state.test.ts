import { expect, it } from 'vitest';
import type { Table } from 'zolvery/platform';
import { offers } from './state';

const table = (id: string, t: object = {}, o: object = {}) =>
  ({
    id: 't1',
    status: 'playing',
    pace: 'unhurried',
    mover: 0,
    players: [{ id: 'a' }, { id: 'b' }],
    match: { id, observation: { me: 0, turn: [1], result: null, ...o } },
    ...t,
  }) as unknown as Table;

it('offers notifications after the first move, while waiting', () => {
  expect(offers(table('m1', { mover: undefined }), 'a')).toBe(false);
  expect(offers(table('m1', { pace: undefined }), 'a')).toBe(false);
  expect(offers(table('m1', {}, { turn: [0] }), 'a')).toBe(false);
  expect(offers(table('m1', { mover: 1 }), 'a')).toBe(true);
  expect(offers(table('m2', {}, { result: { winners: [0] } }), 'a')).toBe(false);
  expect(offers(table('m3', { players: [{ id: 'a' }] }), 'a')).toBe(false);
  const ahead = { players: [{ id: 'a' }], invitation: { players: 2, open: [1] } };
  expect(offers(table('m4', ahead), 'a')).toBe(true);
});

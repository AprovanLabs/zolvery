import { expect, it } from 'vitest';
import type { GameDetail, Table } from 'zolvery/platform';
import { handoff, invitation, passesTurns } from './handoff';

const game = { manifest: { name: 'Rally' } } as GameDetail;
const seats = [
  { seat: 0, name: 'Ada', bot: false, local: true },
  { seat: 1, name: 'Bo', bot: false, local: false },
];
const table = (t: object = {}, o: object = {}, here = false) =>
  ({
    id: 't1',
    status: 'playing',
    pace: 'unhurried',
    mover: 0,
    players: [
      { id: 'a', name: 'Ada', here: true, ready: false },
      { id: 'b', name: 'Bo', here, ready: false },
    ],
    claim: { player: 'b', at: 0 },
    match: {
      id: 'abcdefghij',
      observation: { me: 0, seats, turn: [1], result: null, seq: 5, ...o },
    },
    ...t,
  }) as unknown as Table;
const of = (t: Table, g = game) => handoff(t, g, 'a', 'https://z.test');

it('offers to send a move that passed the turn', () => {
  expect(of(table())).toEqual({
    over: false,
    label: 'Send your move',
    urgent: true,
    shared: {
      url: 'https://z.test/table/t1?turn=abcdefgh.5',
      title: 'Rally',
      text: 'Your turn in Rally',
      bare: true,
      table: { id: 't1', match: 'abcdefghij', seq: 5 },
    },
  });
  expect(of(table({}, {}, true))?.urgent).toBe(false);
  expect(of(table({ mover: undefined }))).toMatchObject({
    label: 'Send a reminder',
    urgent: false,
  });
  expect(of(table(), { ...game, private: true })?.shared.bare).toBe(false);
});

it('stays out of the way', () => {
  expect(of(table({}, { turn: [0] }))).toBeNull();
  expect(of(table({}, { turn: [0, 1] }))).toBeNull();
  expect(of(table({}, { me: null }))).toBeNull();
  expect(of(table({}, { seats: [seats[0], { ...seats[1], bot: true }] }))).toBeNull();
  expect(of(table({ pace: undefined }, {}, true))).toBeNull();
  expect(of(table({ pace: undefined }))?.label).toBe('Send your move');
});

it('shares how the game ended', () => {
  const over = (winners: number[]) =>
    of(table({ status: 'over' }, { turn: [], result: { winners } }))?.shared.text;
  expect(over([0])).toBe('I won our Rally game');
  expect(over([1])).toBe('Bo won our Rally game');
  expect(over([])).toBe('Our Rally game ended in a draw');
});

it('keeps room for passing turns at unhurried tables with others', () => {
  expect(passesTurns(table({}, { turn: [0] }), 'a')).toBe(true);
  expect(passesTurns(table({ pace: undefined }), 'a')).toBe(false);
  expect(passesTurns(table({ players: [{ id: 'a' }] }), 'a')).toBe(false);
  expect(passesTurns(table(), 'c')).toBe(false);
});

it('links an invitation to the first move once it is made', () => {
  const ahead = { invitation: { players: 2, open: [1] } };
  expect(invitation(table(ahead, { seq: 1 }), game, 'https://z.test')).toEqual({
    url: 'https://z.test/table/t1?turn=abcdefgh.1',
    title: 'Play Rally with me',
    text: 'I made the first move in Rally. Your turn!',
    table: { id: 't1', match: 'abcdefghij', seq: 1 },
  });
  expect(invitation(table(ahead, { seq: 0 }), game, 'https://z.test')).toMatchObject({
    url: 'https://z.test/table/t1',
    text: 'Play Rally with me on Zolvery',
    table: { id: 't1' },
  });
  const group = table({ status: 'waiting', match: null, invitation: { players: 4 } });
  expect(invitation(group, game, 'https://z.test').text).toBe('Join our Rally game on Zolvery');
});

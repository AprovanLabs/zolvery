import { expect, it } from 'vitest';
import type { GameDetail, Table } from 'zolvery/platform';
import { beforePlay, handoff, invitation, passesTurns } from './handoff';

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
      url: 'https://z.test/t/t1/abc5',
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
  expect(over([0])).toBe('I won at Rally');
  expect(over([1])).toBe('Bo won at Rally');
  expect(over([])).toBe('Draw in Rally');
});

it('shares how a game played together ended', () => {
  const over = (result: object) =>
    of(table({ status: 'over' }, { turn: [], result: { winners: [], ...result } }))?.shared.text;
  expect(over({ winners: [0, 1], coop: 'won' })).toBe('We won Rally together');
  expect(over({ coop: 'lost' })).toBe('We lost Rally together');
  expect(over({ coop: 'done' })).toBe('We finished Rally');
  expect(over({ coop: 'lost', forfeit: 1 })).toBe('Rally ended early');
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
    url: 'https://z.test/t/t1/abc1',
    title: 'Rally',
    text: 'Rally? Your move!',
    bare: true,
    table: { id: 't1', match: 'abcdefghij', seq: 1 },
  });
  expect(invitation(table(ahead, { seq: 0 }), game, 'https://z.test')).toMatchObject({
    url: 'https://z.test/t/t1',
    text: 'Play Rally?',
    bare: true,
    table: { id: 't1' },
  });
  const group = table({ status: 'waiting', match: null, invitation: { players: 4 } });
  expect(invitation(group, game, 'https://z.test')).toMatchObject({
    text: 'Join us for Rally?',
    bare: true,
  });
  // Private games have no preview to speak for them.
  expect(invitation(group, { ...game, private: true }, 'https://z.test').bare).toBe(false);
});

it('leaves time to read the rules only before play begins', () => {
  const g = { manifest: { seats: { max: 2 } } } as GameDetail;
  const waiting = table({ status: 'waiting', players: [{ id: 'a' }], mover: undefined });
  expect(beforePlay(waiting, g, 'a', false)).toBe(true);
  expect(beforePlay(waiting, g, null, true)).toBe(true);
  expect(beforePlay(waiting, g, 'b', false)).toBe(false);
  expect(beforePlay({ ...waiting, players: table().players }, g, 'c', true)).toBe(false);
  expect(beforePlay(table(), g, 'a', true)).toBe(false);
  expect(beforePlay(table(), g, 'c', true)).toBe(false);
  const early = { invitation: { open: true, players: 2 }, players: [{ id: 'a' }] };
  expect(beforePlay(table({ ...early, mover: undefined }), g, 'a', true)).toBe(true);
  expect(beforePlay(table(early), g, 'a', true)).toBe(false);
  expect(beforePlay(table(early), g, 'b', true)).toBe(true);
});

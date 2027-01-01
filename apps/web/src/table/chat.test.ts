import { expect, it } from 'vitest';
import type { GameDetail, LiveMatch, Table } from 'zolvery/platform';
import { bubblePath, chatTable, chatTurns, momentOf, sendLabel, turnLine } from './chat';

const game = { manifest: { name: 'Rally', seats: { min: 2, max: 2 } } } as GameDetail;
const seats = [
  { seat: 0, name: 'Ada', bot: false, local: true },
  { seat: 1, name: 'Bo', bot: false, local: false },
];
const ada = { id: 'a', name: 'Ada', here: true, ready: false };
const bo = { id: 'b', name: 'Bo', here: false, ready: false };
const match = (o: object = {}, m: object = {}) =>
  ({
    id: 'abcdefghij',
    observation: { me: 0, seats, turn: [1], result: null, seq: 5, state: { secret: 1 }, ...o },
    ...m,
  }) as unknown as LiveMatch;
const table = (t: object = {}, o: object = {}) =>
  ({
    id: 't1',
    game: 'rally',
    rev: 3,
    host: 'a',
    status: 'playing',
    pace: 'unhurried',
    mover: 0,
    players: [ada, bo],
    match: match(o),
    ...t,
  }) as unknown as Table;
const ahead = (seq: number) =>
  table(
    { players: [ada], invitation: { open: true, players: 2 }, mover: seq ? 0 : undefined },
    { seq, turn: [seq ? 1 : 0] },
  );
const won = { turn: [], result: { winners: [0], label: 'You win!' } };

it('describes a table in words for everyone', () => {
  const c = chatTable(table(), game, 'a');
  expect(c).toEqual({
    id: 't1',
    game: 'rally',
    title: 'Rally',
    rev: 3,
    status: 'playing',
    seated: true,
    myTurn: false,
    invite: false,
    players: [
      { id: 'a', name: 'Ada' },
      { id: 'b', name: 'Bo' },
    ],
    match: { id: 'abcdefghij', seq: 5 },
    caption: 'Rally',
    subcaption: "Bo's move",
    summary: 'Ada played Rally',
  });
  expect(bubblePath(c)).toBe('/table/t1?turn=abcdefgh.5');
  expect(chatTable(table({ status: 'over' }, won), game, 'a').subcaption).toBe('Ada won');
  const again = table({ status: 'over', players: [{ ...ada, ready: true }, bo] }, won);
  expect(chatTable(again, game, 'a').subcaption).toBe('Ada wants a rematch');
  expect(momentOf(chatTable(again, game, 'a'))).not.toBe(
    momentOf(chatTable(table({ status: 'over' }, won), game, 'a')),
  );
});

it('describes invitations', () => {
  const lobby = table({ status: 'waiting', players: [ada], match: null });
  expect(chatTable(lobby, game, 'a')).toMatchObject({
    invite: true,
    match: null,
    subcaption: 'Ada invited you',
    summary: 'Ada invited you to play Rally',
  });
  expect(bubblePath(chatTable(ahead(0), game, 'a'))).toBe('/table/t1');
  expect(chatTable(ahead(1), game, 'a')).toMatchObject({
    invite: true,
    match: { seq: 1 },
    summary: 'Ada invited you to play Rally and made the first move',
  });
});

it('keeps captions short', () => {
  const long = { manifest: { name: 'x'.repeat(300), seats: { min: 2, max: 2 } } } as GameDetail;
  const c = chatTable(table(), long, 'a');
  expect(c.caption).toHaveLength(80);
  expect(c.summary).toHaveLength(160);
});

it('labels the send button and the turn', () => {
  expect(sendLabel(table(), game, 'a')).toBe('Send move');
  expect(sendLabel(table({ mover: 1 }), game, 'a')).toBe('Send reminder');
  expect(sendLabel(table({}, { turn: [0] }), game, 'a')).toBeNull();
  expect(sendLabel(table(), game, 'c')).toBeNull();
  expect(sendLabel(ahead(0), game, 'a')).toBe('Send invite');
  expect(sendLabel(table({ status: 'over' }, won), game, 'a')).toBe('Send result');
  expect(turnLine(table())).toBe("Bo's turn");
  expect(turnLine(table({}, { turn: [0] }))).toBe('Your turn');
  expect(turnLine(ahead(0))).toBe('Make the first move');
  expect(turnLine(ahead(1))).toBe('Waiting for them to join');
});

it('tells the chat once a turn has passed', () => {
  const turns = chatTurns('a');
  expect(turns.take(table({}, { turn: [0], seq: 4 }))).toBeNull();
  expect(turns.moved(match({ turn: [0], seq: 5 }))).toBeNull();
  expect(turns.moved(match({ turn: [1], seq: 6 }, { botting: true }))).toBeNull();
  expect(turns.take(table({}, { seq: 7 }))).toBe('move');
  expect(turns.take(table({}, { seq: 7 }))).toBeNull();
  // Moves by others are theirs to tell.
  expect(turns.take(table({}, { seq: 9 }))).toBeNull();
});

it('keeps a move the table has yet to show', () => {
  const turns = chatTurns('a');
  turns.take(ahead(0));
  expect(turns.moved(match({ seq: 1 }))).toBe('invite');
  expect(turns.take(ahead(0))).toBeNull();
  expect(turns.get()?.match?.observation.seq).toBe(1);
});

it('tells the chat how a game ended and of rematches', () => {
  const turns = chatTurns('a');
  turns.take(table({}, { turn: [0] }));
  expect(turns.moved(match({ ...won, seq: 6 }))).toBe('over');
  expect(turns.get()?.status).toBe('over');
  const asked = table({ status: 'over', players: [{ ...ada, ready: true }, bo] }, won);
  expect(turns.acted('rematch', asked)).toBe('rematch');
  expect(turns.acted('rematch', table({ status: 'over' }, won))).toBeNull();
  expect(turns.acted('forfeit', table({ status: 'over' }, won))).toBe('over');
  expect(turns.acted('start', table())).toBe('start');
  const solo = table({}, { seats: [seats[0], { ...seats[1], bot: true }] });
  expect(chatTurns('a').acted('start', solo)).toBeNull();
});

import { describe, expect, it } from 'vitest';
import { miniCipher, miniPut, miniRanges, miniTravel } from '../mini/areas/board';
import type { Sheet } from '../play/sheet';
import {
  type BoardReading,
  boardMove,
  type CipherReading,
  guessCipher,
  type MiniBoardCue,
  type MiniBoardPaint,
  type MiniBoardTravel,
  type MiniCipherPlay,
  onlyLetter,
  readCipher,
  readPlace,
  readRanges,
  readTravel,
  shortlistAny,
  shortlistFirst,
} from './places';

const told = (b: MiniBoardCue, r: BoardReading | CipherReading | null) => {
  if (!r) return null;
  if (!('do' in r)) return r;
  const out = r.do.map((c) => {
    const d = boardMove(b, c);
    return 'no' in d ? `no: ${d.no}` : d.label;
  });
  return r.doubt || out.length > 1 ? { ask: out } : out[0];
};
const sheet = (cells: number[], fixed?: number[]): Sheet => ({
  cells,
  wrong: [],
  hints: 0,
  level: null,
  ...(fixed ? { fixed } : {}),
});

describe('letters', () => {
  it.each([
    ['b', 'b'],
    ['bee', 'b'],
    ['bravo', 'b'],
    ['b as in boy', 'b'],
    ['d as in boy', 'b'],
    ['double you', 'w'],
    ['the letter q', 'q'],
    ['x ray', 'x'],
  ])('reads %s', (t, l) => expect(onlyLetter(t.split(' '))?.letter).toBe(l));
  it('doubts loose readings', () => {
    expect(onlyLetter(['in'])).toBeNull();
    expect(onlyLetter(['in'], true)).toMatchObject({ letter: 'n', doubt: true });
  });
});

describe('moving pieces', () => {
  // 8 by 8. A king on d1 (59) and two guards on a2 (48) and h2 (55).
  const b = miniTravel({
    rows: 8,
    cols: 8,
    names: 'squares',
    move: ['go', { from: '$mini.0', to: '$mini.1' }],
    pieces: [
      { at: 59, name: 'king', to: [51, 43, 35, 27, 58, 60] },
      { at: 48, name: 'guard', to: [40, 49] },
      { at: 55, name: 'guard', to: [47, 49] },
    ],
    spots: [{ at: 27, names: ['middle flag', 'flag'] }],
  }).cues.board;
  const read = (t: string, from?: number) =>
    told(b, readTravel(b, b.play as MiniBoardTravel, t, from));

  it.each([
    ['d1 to d4', 'Move the king from d1 to d4'],
    ['D1-D4', 'Move the king from d1 to d4'],
    ['move delta one to delta four', 'Move the king from d1 to d4'],
    ['king to d3', 'Move the king from d1 to d3'],
    ['move the king up 2', 'Move the king from d1 to d3'],
    ['king two squares up', 'Move the king from d1 to d3'],
    ['king all the way up', 'Move the king from d1 to d5'],
    ['king to the middle flag', 'Move the king from d1 to d5'],
    ['to a3 from a2', 'Move the guard from a2 to a3'],
    ['row 8, column 4 to row 7, column 4', 'Move the king from d1 to d2'],
    ['a3', 'Move the guard from a2 to a3'],
  ])('%s', (t, want) => expect(read(t)).toBe(want));

  it('goes in two steps', () => {
    expect(read('d1')).toEqual({ from: 59 });
    expect(read('the king')).toEqual({ from: 59 });
    expect(read('d4', 59)).toBe('Move the king from d1 to d4');
    expect(read('left', 59)).toBe('Move the king from d1 to c1');
    expect(read('a2', 59)).toEqual({ from: 48 });
  });
  it('asks and refuses', () => {
    expect(read('b2')).toEqual({
      ask: ['Move the guard from a2 to b2', 'Move the guard from h2 to b2'],
    });
    expect(read('d1 to e5')).toBe("no: It can't go to e5");
    expect(read('d1 to d12')).toEqual({ no: 'D12 is off the board' });
    expect(read('what a lovely day')).toBeNull();
    expect(read('keep current orders')).toBeNull();
  });
  it('numbers places on boards without columns', () => {
    const h = miniTravel({
      at: [
        [0, 0],
        [1, 0],
        [0.5, 1],
      ],
      move: ['go', ['$mini.0', '$mini.1']],
      pieces: [{ at: 2, to: [0, 1] }],
    }).cues.board;
    const go = (t: string) => told(h, readTravel(h, h.play as MiniBoardTravel, t));
    expect(go('3 to 1')).toBe('Move from 3 to 1');
    expect(go('three up left')).toBe('Move from 3 to 1');
    expect(boardMove(h, { go: [2, 0] })).toMatchObject({ move: ['go', [2, 0]] });
  });
});

it('places on a square', () => {
  const b = miniPut({
    rows: 15,
    cols: 15,
    names: 'squares',
    move: ['place', '$mini'],
    open: (i) => i !== 0,
    does: 'Place a stone on',
    words: ['stone'],
  }).cues.board;
  const read = (t: string) => told(b, readPlace(b, t));
  expect(read('h8')).toBe('Place a stone on h8');
  expect(read('play on H 8')).toBe('Place a stone on h8');
  expect(read('center')).toBe('Place a stone on h8');
  expect(read('row 1 column 2')).toBe('Place a stone on b15');
  expect(read('a15')).toBe('no: A15 is taken');
});

describe('stretches', () => {
  const b = miniRanges(sheet(new Array(100).fill(0)), {
    rows: 10,
    cols: 10,
    lines: true,
    tools: [
      { value: 2, does: 'Fill', done: 'shaded', words: ['shade'] },
      { value: 1, does: 'Cross out', done: 'crossed out', words: ['cross', 'x'] },
    ],
  }).cues.board;
  const read = (t: string, line?: any) => told(b, readRanges(b, b.play as MiniBoardPaint, t, line));
  it.each([
    ['shade row 3, columns 2 to 6', 'Fill row 3, columns 2 to 6'],
    ['row three columns two through six', 'Fill row 3, columns 2 to 6'],
    ['shade 2-6 in row 3', 'Fill row 3, columns 2 to 6'],
    ['row 3 2 to 6', 'Fill row 3, columns 2 to 6'],
    ['row 3, 4, 5', 'Fill row 3, columns 4 to 5'],
    ['cross out column 4 rows 1 to 3', 'Cross out column 4, rows 1 to 3'],
    ['fill the first three of row 2', 'Fill row 2, columns 1 to 3'],
    ['cross out the last 2 in column 5', 'Cross out column 5, rows 9 to 10'],
    ['shade all of row 7', 'Fill all of row 7'],
    ['cross out the rest of row 7', 'Cross out the rest of row 7'],
    ['row 3, columns 2 to 4 and 7 to 9', 'Fill row 3, columns 2 to 4 and 7 to 9'],
    ['from row 2 column 3 to row 2 column 8', 'Fill row 2, columns 3 to 8'],
    ['shade row 3 column 4', 'Fill row 3, column 4'],
    ['shade the whole top row', 'Fill all of row 1'],
  ])('%s', (t, want) => expect(read(t)).toBe(want));
  it('goes in two steps and refuses', () => {
    expect(read('cross row 3')).toEqual({ line: { axis: 'row', n: 2, value: 1 } });
    expect(read('2 to 4', { axis: 'row', n: 2, value: 1 })).toBe('Cross out row 3, columns 2 to 4');
    expect(read('row 3 columns 8 to 12')).toEqual({ no: 'There is no column 12' });
    expect(read('clear row 3 column 3')).toBe('no: Row 3, column 3 is already empty');
    expect(read('shade 3 squares in row 2')).toEqual({ no: 'Say which squares, like “2 to 4”' });
    expect(read('clear')).toBeNull();
    expect(read('check my work')).toBeNull();
  });
});

describe('ciphers', () => {
  // "tree", "eat", "tea" over keys 1=t 2=r 3=e 4=a.
  const words = [
    [0, 1, 2, 2],
    [2, 3, 0],
    [0, 2, 3],
  ];
  const b = miniCipher(sheet([0, 0, 5, 0], [2]), { keys: [1, 2, 3, 4], words }).cues.board;
  const p = b.play as MiniCipherPlay;
  const read = (t: string, step?: any) => told(b, readCipher(p, t, step));
  it.each([
    ['1 is T', 'Set 1 to T'],
    ['one is tee', 'Set 1 to T'],
    ['number 2 = R', 'Set 2 to R'],
    ['set 4 to A', 'Set 4 to A'],
    ['four is an A', 'Set 4 to A'],
    ['1 is for T', 'Set 1 to T'],
    ['put R in 2', 'Set 2 to R'],
    ['R for 2', 'Set 2 to R'],
    ['2R', 'Set 2 to R'],
    ['I think 2 is R as in romeo', 'Set 2 to R'],
    ['1 is T and 2 is R', 'Set 1 to T and 2 to R'],
    ['1 2 3 3 is tree', 'Write TREE for 1 2 3 3'],
    ['the word is tree', 'Write TREE for 1 2 3 3'],
  ])('%s', (t, want) => expect(read(t)).toBe(want));
  it('asks, steps, and refuses', () => {
    expect(read('2 is in')).toEqual({ ask: ['Set 2 to N'] });
    expect(read('2')).toEqual({ key: 1 });
    expect(read('R', { key: 1 })).toBe('Set 2 to R');
    expect(read('3 is X')).toBe('no: 3 is given as E');
    expect(read('2 is E')).toBe('no: E is already given for 3');
    expect(read('9 is E')).toEqual({ no: "There's no number 9 here" });
    expect(told(b, guessCipher(p, 'tree'))).toEqual({ ask: ['Write TREE for 1 2 3 3'] });
    expect(read('give me a hint')).toBeNull();
  });

  const c = miniCipher(sheet([0, 0, 0]), {
    keys: ['x', 'q', 'z'],
    words: [[0, 1, 2]],
    other: true,
    numbered: true,
  }).cues.board;
  const say = (t: string) => told(c, readCipher(c.play as MiniCipherPlay, t));
  it.each([
    ['X is T', 'Set X to T'],
    ['x stands for tea', 'Set X to T'],
    ['Q equals H', 'Set Q to H'],
    ['replace z with e', 'Set Z to E'],
    ['word 1 is the', 'Write THE in word 1'],
    ['the first word is the', 'Write THE in word 1'],
    ['x q z is the', 'Write THE in word 1'],
    ['x is x', "no: No letter stands for itself, so X can't be X"],
  ])('%s', (t, want) => expect(say(t)).toBe(want));
  it('leaves talk alone', () => {
    expect(say('you are')).toBeNull();
    expect(say('see you')).toBeNull();
  });
});

it('shortlists any long list', () => {
  const list = [
    ...Array.from({ length: 100 }, (_, i) => `Move ship ${i} to port ${i % 7}`),
    'Resign',
  ];
  const got = shortlistAny(list, 'send ship 42 somewhere')!.map((i) => list[i]);
  expect(got).toContain('Move ship 42 to port 0');
  expect(got).toContain('Resign');
  expect(got.length).toBeLessThan(30);
  expect(shortlistAny(list, 'hmm')!.length).toBeLessThanOrEqual(60);
  expect(shortlistAny(list.slice(0, 10), 'x')).toBeNull();
});

it('tries a few choices first only on very long lists', () => {
  const list = [
    ...Array.from({ length: 200 }, (_, i) => `Move ship ${i} to port ${i % 4}`),
    'Resign',
  ];
  const got = shortlistFirst(list, 'send ship 42 somewhere')!.map((i) => list[i]);
  expect(got).toEqual(['Move ship 42 to port 2', 'Resign']);
  expect(shortlistFirst(list.slice(0, 150), 'send ship 42')).toBeNull();
  expect(shortlistFirst(list, 'I would like to play that one')).toBeNull();
  expect(shortlistFirst(list, 'hmm')).toBeNull();
  const many = Array.from(
    { length: 200 },
    (_, i) =>
      `Ship ${'red blue green gold teal'.split(' ')[i % 5]} ${'oak elm ash fir yew'.split(' ')[Math.floor(i / 5) % 5]}`,
  );
  expect(shortlistFirst(many, 'red elm')).toBeNull();
});

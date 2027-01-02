import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { dayAt, dayCount, dayFor, indexFor, readDay } from './bank';
import { game } from './game';
import mini from './mini';
import { guidance, marked, noteProblem, noteText, type Piece, piecesOf, shift } from './note';

const DAY = '2027-01-01';
const first = dayAt(0);
const mine = piecesOf("I'm sorry about the loud vacuum!", first.tiles)!;

describe('notes', () => {
  const tiles = ['dear cat', 'sorry', 'I', 'sat on', 'sat', 'on', 'Monday'];

  it('capitalizes sentences and ends the last one', () => {
    const d: Piece[] = [
      [0, ','],
      [1, '!'],
      [2, ''],
      [3, ''],
      [6, ','],
    ];
    expect(noteText(d, tiles)).toBe('Dear cat, sorry! I sat on Monday.');
  });

  it('reads a note back into tiles', () => {
    expect(piecesOf('Sorry. I sat on Monday?', tiles)).toEqual([
      [1, '.'],
      [2, ''],
      [3, ''],
      [6, '?'],
    ]);
    expect(piecesOf('I sat, on Monday', tiles)?.[1]).toEqual([4, ',']);
    expect(piecesOf('I sat on Tuesday', tiles)).toBeNull();
  });

  it('refuses short, long, and foreign notes', () => {
    expect(noteProblem(mine, first.tiles)).toBeNull();
    expect(noteProblem(mine.slice(0, 2), first.tiles)).toMatch(/at least 3/);
    expect(noteProblem(Array(13).fill([0, '']), tiles)).toMatch(/12 tiles/);
    for (const bad of ['hello', null, [[7, '']], [[0, ';']], [[0.5, '']], [[-1, '']]])
      expect(noteProblem(bad, tiles)).toMatch(/tiles/);
    const rude = ['what', 'the', 'shit'];
    expect(noteProblem(piecesOf('what the shit', rude), rude)).toMatch(/different/);
  });

  it('edits a draft and guides the writer', () => {
    const d: Piece[] = [
      [0, ''],
      [1, ''],
      [2, ''],
    ];
    expect(shift(d, 0, 2).map((p) => p[0])).toEqual([1, 2, 0]);
    expect(marked(d, '?')[2]).toEqual([2, '?']);
    expect(marked(marked(d, '?'), '?')).toEqual(d);
    expect(guidance([], tiles)).toMatch(/3 to 12/);
    expect(guidance(d.slice(1), tiles)).toBe('1 tile more to go.');
  });
});

describe('content', () => {
  it('rotates through the prompts', () => {
    expect(indexFor(DAY)).toBe(0);
    expect(indexFor('2027-01-02')).toBe(1);
    expect(indexFor('2026-12-31')).toBe(dayCount - 1);
    expect(readDay(dayFor(DAY))).toEqual(first);
  });

  it('rejects bad content', () => {
    const { prompt, tiles } = first;
    expect(() => readDay(null)).toThrow();
    expect(() => readDay({ prompt, tiles: tiles.slice(1) })).toThrow(/30 tiles/);
    expect(() => readDay({ prompt, tiles: [...tiles.slice(1), tiles[1]] })).toThrow(/different/);
    expect(() => readDay({ prompt, tiles: [...tiles.slice(1), 'hi!'] })).toThrow(/Tile 30/);
    expect(() => readDay({ prompt, tiles, examples: ['free text here'] })).toThrow(/Example 1/);
    expect(readDay({ prompt, tiles, examples: ['i brought tuna'] }).examples).toEqual([
      'I brought tuna.',
    ]);
  });
});

describe('game', () => {
  it('enters the note', async () => {
    const m = await play(game, { day: DAY });
    expect((await m.view(0)).examples).toEqual([]);
    expect(await m.refused(['submit', 'free text'])).toBeTruthy();
    await m.move(['submit', mine]);
    expect(m.result?.label).toBe('Note posted');
    expect((await m.view(0)).examples).toEqual([]);
    const [e] = (await m.entries()) as any[];
    expect(e.entry).toBe("I'm sorry about the loud vacuum!");
    expect(e.prompt).toBe(first.prompt);
    expect(e.examples).toHaveLength(9);
  });

  it('practices on another prompt and shows other notes', async () => {
    const m = await play(game, { day: DAY, daily: false });
    expect(m.state.prompt).not.toBe(first.prompt);
    await m.autoplay();
    expect(m.result?.label).toBe('Practice note finished');
    const v = await m.view(0);
    expect(v.examples).toHaveLength(3);
    expect(v.examples).not.toContain(v.note);
    expect(await m.entries()).toEqual([]);
  });

  it('finishes by itself without examples', async () => {
    const m = await play(game, { content: { prompt: 'Say hello', tiles: first.tiles } });
    await m.autoplay();
    expect(await m.entries()).toHaveLength(1);
  });

  it('offers every tile in mini mode', async () => {
    const m = await play(game, { day: DAY });
    const shown = await m.mini(mini);
    expect(shown.taps).toHaveLength(30);
    await m.move(['submit', mine]);
    expect((await m.mini(mini)).taps).toHaveLength(0);
  });
});

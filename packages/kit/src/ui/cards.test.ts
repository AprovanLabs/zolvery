import { describe, expect, it } from 'vitest';
import { parseCards } from '../play/cards';
import { fan, keepRows, nearest, rowsFor, splitRows, stripFor, widthFor } from './layout';
import { keysOf } from './motion';
import { advance, arrive, type Pace, start, type Table, waiting } from './pace';

describe('hand layout', () => {
  it('splits only crowded hands', () => {
    expect(rowsFor(5, 340, 68)).toBe(1);
    expect(rowsFor(13, 536, 80)).toBe(1);
    expect(rowsFor(13, 340, 68)).toBe(2);
    expect(rowsFor(30, 340, 68)).toBe(3);
    expect(rowsFor(14, 536, widthFor(14, 536, 80))).toBe(1);
    expect(widthFor(13, 336, 68)).toBe(68);
  });

  it('keeps every card inside the hand and easy to press', () => {
    for (const width of [336, 366, 536])
      for (const n of [1, 2, 5, 9, 10, 13]) {
        const w = widthFor(n, width, width < 460 ? 68 : 80);
        const f = fan(width, w, splitRows(n, width, w, rowsFor(n, width, w), []));
        expect(f.at).toHaveLength(n);
        f.at.forEach((p, i) => {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x + w).toBeLessThanOrEqual(width + 0.2);
          const q = f.at[i + 1];
          if (q && q.row === p.row) expect(q.x - p.x).toBeGreaterThanOrEqual(stripFor(width) - 0.2);
        });
      }
  });

  it('sets groups apart and ends rows between them', () => {
    const breaks = Array.from({ length: 13 }, (_, i) => i === 3 || i === 6);
    const one = fan(536, 80, splitRows(13, 536, 80, 1, breaks), breaks);
    const step = (i: number) => one.at[i].x - one.at[i - 1].x;
    expect(step(3)).toBeGreaterThan(step(2) + 5);
    const two = fan(366, 68, splitRows(13, 366, 68, 2, breaks), breaks);
    expect(two.at[5].row).toBe(0);
    expect(two.at[6].row).toBe(1);
    expect(two.at[nearest(two, 0, 1)].row).toBe(1);
    expect(nearest(two, 0, -1)).toBe(-1);
  });

  it('gives the playable cards of a crowded row more room', () => {
    const rows = Array<number>(13).fill(0);
    const w = widthFor(13, 536, 80);
    const f = fan(
      536,
      w,
      rows,
      [],
      rows.map((_, i) => i < 3),
    );
    expect(f.at[1].x - f.at[0].x).toBeGreaterThan(50);
    expect(f.at[5].x - f.at[4].x).toBeGreaterThan(32);
    expect(f.at[12].x + w).toBeCloseTo(536, 0);
  });

  it('keeps cards in their rows through a deal', () => {
    const ids = [...'abcdefghij'];
    const was = new Map(ids.map((id, i) => [id, i < 5 ? 0 : 1]));
    const none: boolean[] = [];
    expect(keepRows([...'abcfghij'], was, none, 366, 68)).toEqual([0, 0, 0, 1, 1, 1, 1, 1]);
    // A new card that starts the second row's group joins it.
    const next = [...'abcdxfghij'];
    const breaks = next.map((id) => id === 'x');
    expect(keepRows(next, was, breaks, 366, 68)?.[4]).toBe(1);
    expect(keepRows([...ids].reverse(), was, none, 366, 68)).toBeNull();
    expect(keepRows(['z'], was, none, 366, 68)).toBeNull();
  });

  it('names repeated cards apart', () => {
    expect(keysOf(['AS', null, 'AS', null])).toEqual(['AS', '??', 'AS#1', '??#1']);
  });
});

describe('trick pacing', () => {
  const plays = parseCards('2C 5C 9C KC').map((card, seat) => ({ seat, card }));
  const next = parseCards('3D 4D').map((card, i) => ({ seat: 3 - i, card }));
  const last = { plays, winner: 3 };
  const mine = (s: number) => s === 0;
  const open = (n: number): Table => ({ plays: plays.slice(0, n), last: null, id: null });
  const over = (n = 0): Table => ({ plays: next.slice(0, n), last, id: 1 });
  const take = (p: Pace, t: Table) => {
    const now = arrive(p, t, mine);
    // Taking the same position again changes nothing.
    expect(arrive(now, t, mine)).toBe(now);
    return now;
  };

  it('shows what is there at first and single cards at once', () => {
    expect(waiting(start(over(1)))).toBe(false);
    const p = take(start(open(1)), open(2));
    expect(p.shown).toHaveLength(2);
    expect(waiting(p)).toBe(false);
  });

  it('lands cards that arrive together one by one', () => {
    let p = take(start(open(0)), open(2));
    expect(p.shown).toHaveLength(1);
    p = take(p, open(3));
    expect(p.shown).toHaveLength(1);
    p = advance(p, open(3));
    expect(waiting(p)).toBe(true);
    p = advance(p, open(3));
    expect(p.shown).toHaveLength(3);
    expect(waiting(p)).toBe(false);
  });

  it('holds a finished trick, sweeps it, then shows the next', () => {
    const t = over(2);
    let p = take(start(open(2)), t);
    expect(p.shown).toHaveLength(3);
    expect(p.stage).toBe('play');
    p = advance(p, t);
    expect(p).toMatchObject({ stage: 'hold', held: last });
    p = advance(take(p, t), t);
    expect(p.stage).toBe('sweep');
    p = advance(p, t);
    expect(p.shown).toEqual([next[0]]);
    p = advance(p, t);
    expect(waiting(p)).toBe(false);
    expect(take(p, t)).toBe(p);
  });

  it('starts over with a new hand', () => {
    const p = take(take(start(open(3)), over()), open(0));
    expect(p).toEqual(start(open(0)));
  });
});

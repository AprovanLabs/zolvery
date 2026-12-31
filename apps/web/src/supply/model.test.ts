import { describe, expect, it } from 'vitest';
import { SUPPLY, type SupplyItem } from 'zolvery/platform';
import { ANY, chunks, mark, matching, merge, settle, tally, verdict } from './model';

const item = (id: number, more: Partial<SupplyItem> = {}): SupplyItem => ({
  id,
  batch: 'Q1',
  state: 'waiting',
  ask: `Question ${id}`,
  answer: '1969',
  sources: [],
  ...more,
});

describe('bulk review', () => {
  it('splits decisions to fit the server', () => {
    const ids = Array.from({ length: SUPPLY.decide * 2 + 1 }, (_, i) => i);
    expect(chunks(ids).map((c) => c.length)).toEqual([SUPPLY.decide, SUPPLY.decide, 1]);
    expect(chunks([])).toEqual([]);
  });

  it('finds items by words, topic, level, and batch', () => {
    const all = [
      item(1, { ask: 'Skógafoss', group: 'Earth', level: 1 }),
      item(2, { detail: 'A tall waterfall', group: 'Earth', level: 3 }),
      item(3, { batch: 'Q2', group: 'Space' }),
    ];
    const find = (f: Partial<typeof ANY>) => matching(all, { ...ANY, ...f }).map((i) => i.id);
    expect(find({})).toEqual([1, 2, 3]);
    expect(find({ q: 'skogafoss 1969' })).toEqual([1]);
    expect(find({ q: 'waterfall' })).toEqual([2]);
    expect(find({ group: 'Earth', level: 3 })).toEqual([2]);
    expect(find({ batch: 'Q2' })).toEqual([3]);
    expect(tally(all, (i) => i.group)).toEqual([
      ['Earth', 2],
      ['Space', 1],
    ]);
  });

  it('keeps the order of the queue', () => {
    expect(merge([item(3)], [item(1), item(3)], 'waiting').map((i) => i.id)).toEqual([1, 3]);
    expect(merge([item(1)], [item(3)], 'rejected').map((i) => i.id)).toEqual([3, 1]);
  });

  it('marks one item or a range', () => {
    const ids = [5, 6, 7, 8];
    expect([...mark(new Set(), ids, 6)]).toEqual([6]);
    expect([...mark(new Set([8]), ids, 6, 8)].sort()).toEqual([6, 7, 8]);
    expect([...mark(new Set([5, 6, 7]), ids, 7, 6)]).toEqual([5]);
    expect([...mark(new Set(), ids, 7, 99)]).toEqual([7]);
  });

  it('stays on a page that exists', () => {
    expect(settle(50, 120, 50)).toBe(50);
    expect(settle(100, 80, 50)).toBe(50);
    expect(settle(50, 0, 50)).toBe(0);
  });

  it('names the decision', () => {
    expect(verdict(24, 1)).toBe('Approve 24, reject 1');
    expect(verdict(0, 3)).toBe('Reject 3');
  });
});

import { expect, it } from 'vitest';
import { LIMITS } from '../runtime/protocol';
import { DRAWING } from './drawing';
import {
  addToRelay,
  DRAWINGS_ROOM,
  drawingBudget,
  fillRelay,
  newRelay,
  pageAuthor,
  pageHeld,
  passedTo,
} from './relay';

it('passes pages around the table once everyone has added', () => {
  const r = newRelay(3);
  expect(passedTo(r, 0)).toBeNull();
  expect(addToRelay(r, 1, 'b')).toBe(false);
  expect(() => addToRelay(r, 1, 'again')).toThrow();
  expect(() => addToRelay(r, 3, 'x')).toThrow();
  expect(r.entries).toEqual([{ seat: 1, vote: 'b' }]);
  expect(r.pages[1]).toEqual([]);
  addToRelay(r, 0, 'a');
  expect(addToRelay(r, 2, 'c')).toBe(true);
  expect(r.round).toBe(1);
  expect(r.entries).toEqual([]);
  expect([0, 1, 2].map((s) => passedTo(r, s))).toEqual(['c', 'a', 'b']);
  for (const round of [0, 1, 5])
    for (const s of [0, 1, 2]) expect(pageAuthor(3, pageHeld(r, s, round), round)).toBe(s);
});

it('ends a round without the seats still to add', () => {
  const r = newRelay(3);
  for (const s of [0, 1, 2]) addToRelay(r, s, `a${s}`);
  addToRelay(r, 0, 'b0');
  expect(fillRelay(r, () => '')).toEqual([1, 2]);
  expect(r.round).toBe(2);
  expect(r.pages).toEqual([
    ['a0', ''],
    ['a1', ''],
    ['a2', 'b0'],
  ]);
  expect(passedTo(r, 2)).toBe('');
  expect(passedTo(r, 2, (e) => e === '')).toBe('a0');
  expect(passedTo(r, 2, () => true)).toBeNull();
});

it('shares room among the drawings of a match', () => {
  expect(drawingBudget(6).size).toBe(DRAWING.size);
  expect(drawingBudget(1, 1e6).size).toBe(DRAWING.most);
  expect(drawingBudget(60).size * 60).toBeLessThanOrEqual(DRAWINGS_ROOM);
  expect(DRAWINGS_ROOM).toBeLessThan(LIMITS.stateBytes / 2);
});

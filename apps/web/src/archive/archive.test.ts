import { expect, it } from 'vitest';
import { normalizeManifest, RUNTIME_VERSION } from 'zolvery/runtime';
import { readBatch } from './batch';
import { entryStatus, groupBy } from './entries';
import { dayName, monthName, replayPath, shortDay, span, toPage } from './model';

const m = normalizeManifest({
  runtime: RUNTIME_VERSION,
  name: 'G',
  seats: { min: 1, max: 1 },
  moves: [],
});
const day = '2026-12-28';
const result = { winners: [0], label: 'Solved in 4' };

it('describes past days', () => {
  expect(dayName('2026-12-29', '2026-12-30')).toBe('Yesterday');
  expect(dayName(day, '2026-12-30')).toContain('28');
  expect(dayName(day, '2026-12-30')).not.toContain('2026');
  expect(dayName(day, '2027-01-05')).toContain('2026');
  expect(shortDay(day, '2026-12-30')).not.toContain('2026');
  expect(shortDay(day, '2027-01-05')).toContain('2026');
  expect(entryStatus({}, m).status).toBeUndefined();
  expect(entryStatus({ locked: true }, m).status).toBe('Locked');
  expect(entryStatus({ played: { result } }, m)).toMatchObject({
    status: 'Played',
    detail: 'Solved in 4',
  });
  expect(entryStatus({ replay: { status: 'finished', result } }, m).status).toBe('Replayed');
  expect(
    entryStatus({ played: { result }, replay: { status: 'open', result: null } }, m).status,
  ).toBe('In progress');
  expect(replayPath('g', day)).toBe('/play/g?mode=archive&day=2026-12-28');
});

it('groups days by month', () => {
  const groups = groupBy(['2027-01-01', '2026-12-31', day], monthName);
  expect(groups.map((g) => g.items.length)).toEqual([1, 2]);
});

it('reads past days as entries', () => {
  expect(toPage({ days: [{ day, locked: true }], before: day, note: 'Some' })).toEqual({
    entries: [{ key: day, locked: true }],
    next: day,
    note: 'Some',
  });
});

it('reads a batch of puzzles', () => {
  expect(readBatch('  ')).toEqual([]);
  expect(readBatch('one\n\n{"a":1}')).toEqual([{ content: 'one' }, { content: { a: 1 } }]);
  expect(readBatch('a\nb\n---\nc')).toEqual([{ content: 'a\nb' }, { content: 'c' }]);
  expect(readBatch('[1, {"title": "Two", "content": 2}]')).toEqual([
    { content: 1 },
    { title: 'Two', content: 2 },
  ]);
  expect(readBatch('[1]\n[2]')).toEqual([{ content: [1] }, { content: [2] }]);
  expect(() => readBatch('one\n{')).toThrow('Puzzle 2');
  expect(span([day])).toBe(shortDay(day));
  expect(span(['2026-12-29', day])).toBe(`${shortDay(day)} – ${shortDay('2026-12-29')}`);
});

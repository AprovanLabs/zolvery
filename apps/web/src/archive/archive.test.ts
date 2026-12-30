import { expect, it } from 'vitest';
import { normalizeManifest, RUNTIME_VERSION } from 'zolvery/runtime';
import { entryStatus, groupBy } from './entries';
import { dayName, monthName, replayPath, toPage } from './model';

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

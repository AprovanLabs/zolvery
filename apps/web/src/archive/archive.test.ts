import { expect, it } from 'vitest';
import { normalizeManifest, RUNTIME_VERSION } from 'zolvery/runtime';
import { byMonth, dayName, dayStatus, replayPath } from './model';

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
  expect(dayStatus({ day }, m).status).toBeUndefined();
  expect(dayStatus({ day, locked: true }, m).status).toBe('Locked');
  expect(dayStatus({ day, played: { result } }, m)).toMatchObject({
    status: 'Played',
    detail: 'Solved in 4',
  });
  expect(dayStatus({ day, replay: { status: 'finished', result } }, m).status).toBe('Replayed');
  expect(
    dayStatus({ day, played: { result }, replay: { status: 'open', result: null } }, m).status,
  ).toBe('In progress');
  expect(replayPath('g', day)).toBe('/play/g?mode=archive&day=2026-12-28');
});

it('groups days by month', () => {
  const groups = byMonth([{ day: '2027-01-01' }, { day: '2026-12-31' }, { day }]);
  expect(groups.map((g) => g.days.length)).toEqual([1, 2]);
});

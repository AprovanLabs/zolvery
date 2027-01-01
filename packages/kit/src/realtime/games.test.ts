import { expect, it } from 'vitest';
import * as field from '../../../../games/american-football/bot';
import * as football from '../../../../games/american-football/field';
import { fieldSounds } from '../../../../games/american-football/sounds';
import * as court from '../../../../games/basketball/bot';
import * as basketball from '../../../../games/basketball/play';
import { courtSounds } from '../../../../games/basketball/sounds';
import type { Random } from '../api';
import { readHeard, type StepSounds } from './sounds';

const seeded = (n: number): Random => {
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    die: () => 1 + Math.floor(next() * 6),
    pick: (items) => items[Math.floor(next() * items.length)],
    shuffle: (items) => items.slice(),
  };
};
const heard = <S>(sounds: StepSounds<S>, was: S, now: S) =>
  Object.entries(sounds)
    .filter(([, f]) => readHeard((f as (a: S, b: S) => any)(was, now)))
    .map(([name]) => name);

it('voices a whole basketball match', () => {
  const random = seeded(7);
  const { sounds } = courtSounds(0);
  const count: Record<string, number> = {};
  const baskets = [0, 0];
  const s = basketball.start(11, random);
  while (!s.over) {
    const was = structuredClone(s);
    basketball.step(s, [court.choose(s, 0, 'hard'), court.choose(s, 1, 'hard')], random);
    for (const name of heard(sounds, was, s)) count[name] = (count[name] ?? 0) + 1;
    for (const side of [0, 1]) if (s.scores[side] > was.scores[side]) baskets[side]++;
  }
  for (const name of ['whistle', 'throw', 'clap', 'clank'])
    expect(count[name], name).toBeGreaterThan(0);
  expect(baskets[0] + baskets[1]).toBeGreaterThan(0);
  expect(count.score ?? 0).toBe(baskets[0]);
  expect(count.bad ?? 0).toBe(baskets[1]);
});

it('cheers a touchdown for the side that scored', () => {
  const was = football.start(2, seeded(7));
  Object.assign(was, { phase: 'live', ball: 2, poss: was.team[0] });
  const now: football.State = { ...was, phase: 'dead', call: 'touchdown', mood: 1 };
  expect(heard(fieldSounds(0), was, now)).toEqual(['score', 'cheer']);
  expect(heard(fieldSounds(null), was, now)).toEqual(['score', 'cheer']);
  expect(heard(fieldSounds(1), was, now)).toEqual(['bad']);
  expect(heard(fieldSounds(0), now, now)).toEqual([]);
});

it('voices the snaps, throws, and tackles of a football match', () => {
  const random = seeded(7);
  const sounds = fieldSounds(0);
  const count: Record<string, number> = {};
  const s = football.start(2, random);
  for (let i = 0; i < 20000 && !s.over; i++) {
    const was = structuredClone(s);
    football.step(s, [field.choose(s, 0, 'hard'), field.choose(s, 1, 'hard')], random);
    for (const name of heard(sounds, was, s)) count[name] = (count[name] ?? 0) + 1;
  }
  for (const name of ['snap', 'throw', 'clap', 'thud'])
    expect(count[name], name).toBeGreaterThan(0);
});

import { expect, it } from 'vitest';
import type { Roll } from '../play/physics';
import { soundOf } from './beats';
import { rollSounds } from './replay';

const roll = {
  time: 2,
  hits: [
    { body: 0, other: 1, t: 0.5, force: 0.6 },
    { body: 1, other: 2, t: 0.51, force: 0.05 },
    { body: 1, other: -1, t: 1, force: 0.2 },
    { body: 2, other: -1, t: 1.2, force: 0.01 },
  ],
  drops: [
    { body: 1, hole: 0, zone: -1, t: 1.5 },
    { body: 2, hole: -1, zone: 0, t: 1.8 },
  ],
} as unknown as Roll;

it('sounds the launch, hits, and drops of a roll', () => {
  const all = rollSounds(roll, {}, 800);
  expect(all.map((s) => s.sound)).toEqual(['hit', 'hit', 'bump', 'drop', 'fall']);
  expect(all[1].force).toBeGreaterThan(all[2].force!);
  expect(
    rollSounds(roll, { launch: false, hit: 'clink', out: 'splash' }, 800).map((s) => s.sound),
  ).toEqual(['clink', 'bump', 'drop', 'splash']);
});

it('sounds beats by their tone unless told otherwise', () => {
  expect(soundOf({ text: '', tone: 'good' })).toBe('good');
  expect(soundOf({ text: '', tone: 'hold' })).toBeNull();
  expect(soundOf({ text: '', tone: 'bad', sound: 'oops' })).toBe('oops');
  expect(soundOf({ text: '', tone: 'bad', sound: false })).toBeNull();
});

it('lets a burst of hits ring on briefly', () => {
  const hits = Array.from({ length: 12 }, (_, i) => ({
    body: i,
    other: i + 1,
    t: 0.5,
    force: 0.5,
  }));
  const all = rollSounds({ ...roll, hits, drops: [] });
  expect(all).toHaveLength(4);
  expect(all[3].force).toBeLessThan(all[0].force!);
});

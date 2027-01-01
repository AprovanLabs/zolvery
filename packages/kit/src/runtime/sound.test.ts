import { expect, it } from 'vitest';
import { BRIDGE_NAMESPACE } from './bridge';
import { BRIDGE_SOUND, readSounds, SOUND_LIMITS, type SoundBatch, soundBridge } from './sound';

it('brings every number into range and drops what is malformed', () => {
  expect(readSounds(null)).toEqual({ play: [] });
  expect(
    readSounds({
      play: [
        { name: 'hit', force: 9, pitch: -40, delay: 1e9, material: 'glass', url: 'x' },
        { name: 'tap', force: Number.NaN, material: 'lava' },
        { name: '../x' },
        { name: 7 },
        null,
      ],
      loops: [{ name: 'rolling', force: 0.5 }, { name: '' }],
      warm: ['glass', 3],
      wake: true,
    }),
  ).toEqual({
    play: [
      { name: 'hit', force: 1, pitch: -12, delay: SOUND_LIMITS.delay, material: 'glass' },
      { name: 'tap', force: 1, pitch: 0, delay: 0 },
    ],
    loops: [{ name: 'rolling', force: 0.5, pitch: 0 }],
    warm: ['glass'],
    wake: true,
  });
});

it('bounds how much one call carries', () => {
  const many = Array.from({ length: 100 }, () => ({ name: 'hit' }));
  const b = readSounds({ play: many, loops: many, warm: many.map((m) => m.name) });
  expect(b.play).toHaveLength(SOUND_LIMITS.batch);
  expect(b.loops).toHaveLength(SOUND_LIMITS.loops);
  expect(b.warm).toHaveLength(SOUND_LIMITS.warm);
});

it('takes only sound calls off the bridge', async () => {
  const heard: SoundBatch[] = [];
  const call = soundBridge(
    () => 'next',
    (b) => heard.push(b),
  );
  expect(await call(BRIDGE_NAMESPACE, BRIDGE_SOUND, { play: [{ name: 'win' }] })).toEqual({
    ok: true,
  });
  expect(await call(BRIDGE_NAMESPACE, 'move', {})).toBe('next');
  expect(heard.map((b) => b.play[0].name)).toEqual(['win']);
});

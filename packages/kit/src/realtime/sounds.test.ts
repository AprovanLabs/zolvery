import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { choose } from '../../../../games/hockey/bot';
import {
  at,
  LINE,
  MID,
  MOUTH,
  RATE,
  type State,
  sport,
  start,
  step,
} from '../../../../games/hockey/rink';
import { rinkSounds } from '../../../../games/hockey/sounds';
import type { Random } from '../api';
import type { SoundBatch } from '../runtime/sound';
import { listenTo } from '../view/sound';
import { jolt, listener, type StepSounds } from './sounds';

let sent: SoundBatch[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  sent = [];
  listenTo((b) => sent.push(b));
});
afterEach(() => {
  listenTo(null);
  vi.useRealTimers();
});
const heard = () => sent.flatMap((b) => b.play);

it('measures how hard a body was struck', () => {
  const was = { vx: 100, vy: 0 };
  expect(jolt(was, { vx: 95, vy: 0 }, 400)).toBe(0);
  expect(jolt(was, { vx: -100, vy: 0 }, 400)).toBe(0.5);
  expect(jolt(was, { vx: -900, vy: 0 }, 400)).toBe(1);
});

it('compares steps of a state changed in place', async () => {
  const s = { score: 0, speed: 0 };
  const sounds: StepSounds<typeof s> = {
    good: (was, now) => now.score > was.score,
    hit: (_, now) => now.speed && { force: 0.5, pitch: 3 },
  };
  const loops = { rolling: (now: typeof s) => now.speed };
  const ear = listener<typeof s>(60);
  ear.reset(s);
  s.score++;
  s.speed = 0.5;
  ear.step(s, sounds, loops);
  s.speed = 0;
  for (let i = 0; i < 6; i++) ear.step(s, sounds, loops);
  await vi.advanceTimersByTimeAsync(10);
  expect(heard()).toMatchObject([
    { name: 'good', force: 1 },
    { name: 'hit', force: 0.5, pitch: 3 },
  ]);

  // The same goal again after a correction stays silent.
  s.score = 0;
  ear.reset(s, true);
  s.score = 1;
  s.speed = 0.5;
  for (let i = 0; i < 3; i++) ear.step(s, sounds, loops);
  await vi.advanceTimersByTimeAsync(100);
  expect(heard().filter((c) => c.name === 'good')).toHaveLength(1);
  expect(sent.at(-1)!.loops).toEqual([{ name: 'rolling', force: 0.5, pitch: 0 }]);
  ear.hush();
  await vi.advanceTimersByTimeAsync(100);
  expect(sent.at(-1)!.loops).toEqual([]);
});

const { sounds, loops } = rinkSounds(0);
const sounded = (was: State, now: State) =>
  Object.entries(sounds)
    .filter(([, f]) => f(was, now))
    .map(([name]) => name);

let seed = 7;
const next = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const random: Random = {
  next,
  int: (a, b) => a + Math.floor(next() * (b - a + 1)),
  die: () => 1 + Math.floor(next() * 6),
  pick: (items) => items[Math.floor(next() * items.length)],
  shuffle: (items) => items.slice(),
};

function flying(x: number, y: number, vx: number) {
  const s = start(3, random);
  while (s.phase !== 'play') step(s, [], random);
  for (const p of s.p) p.cool = 999;
  sport.send(s, x + vx, y, Math.abs(vx), 'shot');
  Object.assign(s.ball, { x, y, vx, vy: 0, age: 5 });
  const out: string[] = [];
  for (let i = 0; i < 20; i++) {
    const was = structuredClone(s);
    step(s, [], random);
    out.push(...sounded(was, s));
  }
  return out;
}

it('sounds a save and a post in Hockey', () => {
  expect(flying(at(1, LINE + 100), MID, 900)).toContain('thud');
  expect(flying(at(1, LINE + 100), MID, 900)).not.toContain('bump');
  expect(flying(at(1, LINE + 100), MID - MOUTH - 4, 900)).toContain('clank');
});

it('voices a whole hockey match from the shared catalog', () => {
  const count: Record<string, number> = {};
  const s = start(7, random);
  let glided = false;
  for (let i = 0; i < sport.maxSteps && !s.over; i++) {
    const was = structuredClone(s);
    step(s, [choose(s, 0, 'hard'), choose(s, 1, 'hard')], random);
    for (const name of sounded(was, s)) count[name] = (count[name] ?? 0) + 1;
    glided ||= !!loops.gliding!(s);
  }
  expect(glided).toBe(true);
  for (const name of ['whistle', 'tok', 'smack', 'knockLight', 'bump', 'thud'])
    expect(count[name], name).toBeGreaterThan(0);
  expect(count.score ?? 0).toBe(s.scores[0]);
  expect(count.bad ?? 0).toBe(s.scores[1]);
  const total = Object.values(count).reduce((a, b) => a + b, 0);
  expect(total).toBeLessThan(RATE * 10);
});

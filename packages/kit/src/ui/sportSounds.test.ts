import { expect, it } from 'vitest';
import { toPad } from '../play/pad';
import { type SportBall, type SportState, teamSport } from '../play/team';
import { readHeard, type StepSounds } from '../realtime/sounds';
import { chance } from '../runtime/chance';
import type { Sound } from './sounds';
import { sportSounds } from './sportSounds';

const random = chance('ab'.repeat(32));
const sport = teamSport({ court: { width: 1000, height: 600, line: 40 }, size: 3, net: 70 });

const heard = <S>(sounds: StepSounds<S>, was: S, now: S) =>
  (Object.keys(sounds) as Sound[]).filter((name) => readHeard(sounds[name]!(was, now)));

function match() {
  const s = sport.start({ goal: 5, seconds: 60, sides: 4 }, random);
  s.phase = 'play';
  s.ball.age = 10;
  return s;
}
/** What one change to the state sounds like. */
function after<S extends SportState>(s: S, sounds: StepSounds<S>, change: (s: S) => void) {
  const was = structuredClone(s);
  change(s);
  return heard(sounds, was, s);
}

it('voices a whole match', () => {
  const bot = sport.bot();
  const s = sport.start({ goal: 3, seconds: 90 }, random);
  const { sounds } = sportSounds(sport, null);
  const count: Record<string, number> = {};
  while (!s.over) {
    const was = structuredClone(s);
    sport.tick(s, [bot(s, 0, 'hard'), bot(s, 1, 'medium')], random);
    for (const name of heard(sounds, was, s)) count[name] = (count[name] ?? 0) + 1;
  }
  for (const name of ['whistle', 'tok', 'smack', 'knockLight'])
    expect(count[name], name).toBeGreaterThan(0);
  expect(count.score).toBe(s.scores[0] + s.scores[1]);
  expect(count.cheer).toBe(count.score);
  expect(count.bad).toBeUndefined();
});

it('cheers for the side of the seat listening', () => {
  // Seat 2 plays for side 0.
  const { sounds } = sportSounds(sport, 2);
  expect(after(match(), sounds, (s) => sport.score(s, 0))).toEqual(['score', 'cheer']);
  expect(after(match(), sounds, (s) => sport.score(s, 1))).toEqual(['bad']);
});

it('tells shots, bumps, posts, and blocks apart', () => {
  const { sounds } = sportSounds(sport, 0);
  const s = match();
  expect(after(s, sounds, (n) => sport.send(n, 900, 300, 900, 'quick'))).toEqual(['smack']);
  expect(after(s, sounds, (n) => Object.assign(n.ball, { x: 500, y: 20, vy: 500 }))).toEqual([
    'bump',
  ]);
  expect(after(s, sounds, (n) => Object.assign(n.ball, { x: 950, y: 235, vx: -600 }))).toEqual([
    'clank',
  ]);
  expect(
    after(s, sounds, (n) => Object.assign(n.ball, { by: -1, age: 0, vx: 500, flight: 'pass' })),
  ).toEqual(['thud']);
  expect(after(s, sounds, (n) => sport.take(n, 1, random))).toEqual(['knockLight']);
  expect(after(s, sounds, (n) => sport.take(n, 3, random))).toEqual(['knock']);
  expect(after(s, sounds, (n) => sport.dash(n.p[0], 1, 0))).toEqual(['skid']);
});

it('ticks through the last seconds and marks overtime', () => {
  const { sounds } = sportSounds(sport, 0);
  const s = match();
  s.clock = 5 * sport.rate + 1;
  expect(after(s, sounds, (n) => n.clock--)).toEqual(['tick']);
  expect(after(s, sounds, (n) => n.clock--)).toEqual([]);
  expect(after(s, sounds, (n) => (n.extra = true))).toEqual(['gong']);
});

it('takes other sounds and more of them', () => {
  const { sounds } = sportSounds(sport, 0, {
    pass: 'throw',
    shot: 'throw',
    flights: { lob: 'whoosh' },
    score: false,
    sounds: { throw: (was, now) => now.t > was.t + 5 && 0.3, ding: (_, now) => now.t === 99 },
  });
  expect(sounds.tok).toBeUndefined();
  expect(sounds.score).toBeUndefined();
  const s = match();
  const was = structuredClone(s);
  sport.pass(s, 1);
  expect(sounds.throw!(was, s)).toEqual({ force: 0.8 });
  const later = { ...structuredClone(was), t: was.t + 9 };
  expect(sounds.throw!(was, later)).toEqual({ force: 0.3 });
  expect(after(match(), sounds, (n) => sport.send(n, 900, 300, 900, 'quick'))).toEqual(['throw']);
  expect(after(match(), sounds, (n) => sport.send(n, 900, 300, 900, 'lob'))).toEqual(['whoosh']);
  expect(after(match(), sounds, (n) => (n.t = 99))).toContain('ding');
});

it('hears extra balls and follows the runner this seat steers', () => {
  type Many = SportState & { more: SportBall };
  const many = teamSport<Many>({ court: { width: 1000, height: 600 }, size: 2, ready: 0 });
  const s: Many = { ...many.start({}, random), more: many.newBall(600, 300) };
  const { sounds, loops } = sportSounds(many, 1, {
    balls: (n) => [n.ball, n.more],
    move: 'gliding',
  });
  expect(after(s, sounds, (n) => many.take(n, 3, random, n.more))).toEqual(['knockLight']);
  expect(loops.gliding!(s)).toBe(false);
  for (let i = 0; i < 20; i++) many.tick(s, [null, toPad({ y: 1 })], random);
  expect(readHeard(loops.gliding!(s))?.force).toBeGreaterThan(0);
  expect(sportSounds(many, 1).loops).toEqual({});
});

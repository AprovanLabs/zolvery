import { describe, expect, it } from 'vitest';
import { fixedSquad, type Random, type SquadStart, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  actions,
  along,
  BASES,
  batting,
  CAP,
  CX,
  fence,
  HOME,
  heading,
  hit,
  LATE,
  launch,
  legOf,
  legsOf,
  limit,
  mark,
  meter,
  PICK_BASE,
  PLATE,
  pitchClock,
  pitcher,
  pitchWindow,
  reach,
  type State,
  sport,
  start,
  step,
  sweet,
  timer,
} from './play';

const fixed = (v: number): Random => ({
  next: () => v,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
});
const random = fixed(0.5);

const run = (s: State, n: number, seat = 0, input: unknown = null) => {
  const inputs: unknown[] = [];
  inputs[seat] = input;
  for (let i = 0; i < n; i++) step(s, inputs, random);
};
const until = (s: State, done: () => boolean, most = 400) => {
  for (let i = 0; i < most && !done(); i++) step(s, [], random);
  expect(done()).toBe(true);
};
const press = (s: State, seat = 0, x = 0, y = 0) =>
  run(s, 1, seat, toPad({ x, y, taps: s.seats[seat].taps + 1 }));
const alt = (s: State, seat = 0) => run(s, 1, seat, toPad({ altTaps: s.seats[seat].alts + 1 }));
const pick = (s: State, seat: number, id = -1) =>
  run(s, 1, seat, toPad({ swapTaps: s.seats[seat].swaps + 1, pick: id }));

function ready(seats = 2, squad?: SquadStart, count = 3) {
  const s = start(count, random, seats, squad);
  until(s, () => s.phase === 'play');
  return s;
}

/** Holds Pitch until the meter reaches `n`. */
function pitch(s: State, n = meter.peak) {
  const taps = s.seats[s.ps].taps + 1;
  run(s, n - 1, s.ps, toPad({ held: true, taps }));
  run(s, 1, s.ps, toPad({ taps }));
}
function thrown(s: State) {
  pitch(s);
  until(s, () => s.st === 'pitch');
}
/** Swings `off` steps from the best moment. */
function swing(s: State, off = 0, bunt = false) {
  until(s, () => s.k >= s.due + off - 1);
  if (bunt) alt(s, s.bs);
  else press(s, s.bs);
}
function ball(
  s: State,
  kind: 'ground' | 'line' | 'fly' | 'pop',
  turn: number,
  dist: number,
  time = 0,
) {
  s.ball.x = PLATE.x;
  s.ball.y = PLATE.y;
  const [ux, uy] = heading(turn);
  launch(s, kind, ux, uy, dist, time);
}
function onBase(s: State, d: number, by = s.bs) {
  const i = sport.members(batting(s)).find((j) => j !== s.bat && !legOf(s, j))!;
  s.legs.push({ i, d, to: d, from: d, f: 0, by, w: 0 });
  Object.assign(s.p[i], along(d));
  delete s.p[i].out;
  return i;
}
const put = (s: State, i: number, x: number, y: number) =>
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0 });
/** Lets the pause pass and play go on. */
const onward = (s: State) => {
  until(s, () => s.phase !== 'play' || s.over);
  until(s, () => s.phase === 'play' || s.over);
};
/** Gives fielder `i` a loose ball where it stands. */
function give(s: State, i: number) {
  const p = s.p[i];
  p.cool = 0;
  Object.assign(s.ball, { x: p.x, y: p.y, vx: 0, vy: 0, z: 0, vz: 0, flight: '' });
  s.k = Math.max(s.k, 20);
  until(s, () => s.ball.has >= 0, 5);
}

describe('baseball', () => {
  it('starts with five a side and a pitch clock', async () => {
    const m = await play(game, { settings: { innings: '2' } });
    expect(m.state.p).toHaveLength(10);
    expect(m.state.inn.of).toBe(2);
    expect(m.state.ball.has).toBe(pitcher(m.state));
    await m.advance(Array.from({ length: 60 }, () => []));
    expect(timer(m.state)?.[2]).toBe('Pitch clock');
    expect(actions(m.state, 0)).toEqual(['Swing', 'Bunt']);
    expect(actions(m.state, 1)).toEqual(['Pitch', 'Curve']);
  });

  it('aims and times a pitch', () => {
    const s = ready();
    run(s, 30, 1, toPad({ x: 1 }));
    expect(s.aim).toBe(1);
    expect(pitchWindow(1, false)).toBeLessThan(pitchWindow(0, false));
    thrown(s);
    expect(s.m.rel).toBe(0);
    expect(s.at).toBe(1);
    until(s, () => s.k === s.due);
    expect(Math.abs(s.ball.y - PLATE.y)).toBeLessThan(3);

    const t = ready();
    t.aim = 1;
    pitch(t, meter.peak - 14);
    expect(t.m.rel).toBe(-1);
    expect(t.q).toBeLessThan(s.q);
    expect(sweet(t)).toBeGreaterThan(sweet(s));
  });

  it('throws a slower curve on a second tap', () => {
    const s = ready();
    alt(s, 1);
    run(s, meter.peak - 2, 1);
    press(s, 1);
    expect(s.m.rel).toBe(0);
    until(s, () => s.st === 'pitch');
    expect(s.ball.flight).toBe('curve');
    const t = ready();
    pitch(t);
    expect(s.due).toBeGreaterThan(t.due);
  });

  it('pitches by itself when the clock runs out', () => {
    const s = ready();
    s.pc.left = 3;
    run(s, 4);
    expect(s.st).toBe('wind');
    expect(pitchClock.full).toBe(300);
  });

  it('strikes out after two strikes and changes sides after two outs', () => {
    const s = ready();
    thrown(s);
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('strike');
    expect(s.strikes).toBe(1);
    onward(s);
    thrown(s);
    swing(s, -25);
    expect(s.sw.rel).toBe(-1);
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('struck');
    expect(s.inn.outs).toBe(1);
    onward(s);
    expect(s.strikes).toBe(0);
    s.strikes = 1;
    thrown(s);
    onward(s);
    expect(batting(s)).toBe(1);
    expect(s.inn.outs).toBe(0);
    expect(actions(s, 0)[0]).toBe('Pitch');
  });

  it('pulls an early swing and pushes a late one', () => {
    const s = ready();
    thrown(s);
    swing(s, -6);
    expect(s.sw.rel).toBe(-1);
    expect(s.ball.vx).toBeLessThan(0);
    const t = ready();
    thrown(t);
    swing(t, 6);
    expect(t.sw.rel).toBe(1);
    expect(t.ball.vx).toBeGreaterThan(0);
    const u = ready();
    thrown(u);
    swing(u, 0);
    expect(u.sw.rel).toBe(0);
    expect(u.st).toBe('live');
    expect(actions(u, 0)).toEqual(['Run', 'Back']);
  });

  it('forgives one foul with a strike against the batter', () => {
    const s = ready();
    s.strikes = 1;
    hit(s, -1, 0.2, fixed(0.1));
    expect(s.call).toBe('foul');
    onward(s);
    expect(s.inn.outs).toBe(0);
    hit(s, -1, 0.2, fixed(0.1));
    expect(s.call).toBe('struck');
    expect(s.inn.outs).toBe(1);
  });

  it('bunts softly', () => {
    const s = ready();
    thrown(s);
    swing(s, 0, true);
    expect(s.ball.flight).toBe('bunt');
  });

  it('keeps the fielder while the ball is loose and hands over the throw', () => {
    const s = ready();
    const mine = s.seats[1].on;
    ball(s, 'line', -0.5, 420, 0.65);
    run(s, 20);
    expect(s.seats[1].on).toBe(mine);
    expect(actions(s, 1)).toEqual(['Dive', 'Switch']);
    const mate = s.ch;
    expect(mate).not.toBe(mine);
    give(s, mate);
    expect(s.ball.has).toBe(mate);
    expect(s.seats[1].on).toBe(mate);
    expect(actions(s, 1)).toEqual(['Throw', 'Tag']);
  });

  it('switches to the fielder nearest the landing mark', () => {
    const s = ready();
    ball(s, 'fly', 0.6, 450, 1.5);
    const near = s.ch;
    expect(sport.nearest(s, 1, mark(s))).toBe(near);
    pick(s, 1);
    expect(s.seats[1].on).toBe(near);
  });

  it('dives for the ball', () => {
    const s = ready();
    ball(s, 'ground', 0.1, 500);
    press(s, 1);
    expect(s.p[s.seats[1].on].dash).toBeGreaterThan(0);
  });

  it('catches a fly ball for an out', () => {
    const s = ready();
    ball(s, 'pop', -0.5, 300, 1);
    put(s, 8, s.ball.lx, s.ball.ly);
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('caught');
    expect(s.inn.outs).toBe(1);
  });

  it('throws the batter out at first', () => {
    const s = ready();
    ball(s, 'ground', -0.5, 500);
    put(s, 6, BASES[1].x, BASES[1].y);
    give(s, 7);
    expect(s.tgt).toBe(1);
    press(s, 1);
    expect(s.ball.flight).toBe('pass');
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('out');
    expect(s.legs).toHaveLength(0);
  });

  it('chooses a base by direction or by tapping it', () => {
    const s = ready();
    ball(s, 'ground', 0, 500);
    give(s, 8);
    run(s, 1, 1, toPad({ x: -1 }));
    expect(s.tgt).toBe(3);
    pick(s, 1, PICK_BASE + 2);
    expect(s.tgt).toBe(2);
    expect(s.ball.flight).toBe('pass');
  });

  it('runs for another base and turns back', () => {
    const s = ready();
    ball(s, 'line', 0, 500, 0.65);
    for (const i of sport.members(1)) s.p[i].cool = 999;
    const l = s.legs[0];
    run(s, 20);
    press(s);
    expect(l.to).toBe(2);
    until(s, () => l.d > 1.2);
    alt(s);
    expect(l.to).toBe(1);
    until(s, () => l.d === 1);
    give(s, 8);
    run(s, 2);
    expect(timer(s)?.[2]).toBe('Play ends');
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('single');
  });

  it('scores every runner on a home run', () => {
    const s = ready();
    onBase(s, 2);
    ball(s, 'fly', 0, fence(0, -1) * 1.1, 1.2);
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('homer');
    expect(s.scores).toEqual([2, 0]);
  });

  it('ends the half at the run limit', () => {
    const s = ready();
    s.got = CAP - 1;
    s.scores[0] = CAP - 1;
    const i = onBase(s, 3);
    ball(s, 'ground', 0, 500);
    for (const j of sport.members(1)) s.p[j].cool = 999;
    Object.assign(legOf(s, i)!, { d: 3.95, to: 4 });
    until(s, () => s.phase === 'pause');
    expect(s.scores[0]).toBe(CAP);
    onward(s);
    expect(batting(s)).toBe(1);
  });

  it('wins on a walk-off', async () => {
    const s = ready(2, undefined, 1);
    Object.assign(s.inn, { half: 1, side: 1 });
    s.bs = 1;
    s.ps = 0;
    s.bat = 5;
    delete s.p[5].out;
    const i = onBase(s, 3);
    ball(s, 'ground', 0, 500);
    Object.assign(legOf(s, i)!, { d: 3.95, to: 4 });
    const m = await play<typeof game>({ ...game, setup: () => s });
    await m.advance(Array.from({ length: 20 }, () => []));
    expect(m.result?.winners).toEqual([1]);
  });

  it('plays on through extra innings with a runner on second', () => {
    const s = ready(2, undefined, 1);
    s.strikes = 1;
    s.inn.outs = 1;
    thrown(s);
    onward(s);
    s.strikes = 1;
    s.inn.outs = 1;
    thrown(s);
    onward(s);
    expect(s.extra).toBe(true);
    expect(s.inn.n).toBe(2);
    expect(s.legs[0].d).toBe(2);
    ball(s, 'ground', 0, 500);
    Object.assign(s.legs[0], { d: 3.95, to: 4 });
    until(s, () => s.scores[0] === 1);
    expect(s.over).toBe(false);
  });

  it('takes turns at bat and on the mound on a shared side', () => {
    const s = ready(6);
    expect(new Set(s.seats.map((t) => t.on)).size).toBe(6);
    expect([s.bs, s.ps]).toEqual([0, 1]);
    expect(actions(s, 2)[0]).toBe('Cheer');
    ball(s, 'ground', 0, 500);
    Object.assign(s.legs[0], { d: 1, to: 1, f: 0 });
    give(s, 8);
    onward(s);
    expect([s.bs, s.ps]).toEqual([2, 3]);
    expect(actions(s, 0)).toEqual(['Lead off', 'Stay']);
    press(s, 0);
    ball(s, 'fly', 0, 450, 1.4);
    expect(legsOf(s, 0)[0].d).toBeGreaterThan(1);
    expect(legsOf(s, 2)[0].i).toBe(s.bat);
    expect(JSON.stringify(s).length).toBeLessThan(3200);
  });

  it('leaves throws to fixed computer teammates', async () => {
    const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed' } });
    expect(fixedSquad(m.state)).toBe(true);
    expect(m.state.seats).toHaveLength(2);

    const s = ready(2, { control: 'fixed', bots: ['medium', null], strength: 'medium' });
    const mine = s.seats[1].on;
    ball(s, 'ground', -0.5, 500);
    expect(actions(s, 1)).toEqual(['Dive', 'Dash']);
    put(s, 6, BASES[1].x, BASES[1].y);
    give(s, 7);
    expect(s.seats[1].on).toBe(mine);
    until(s, () => s.ball.flight === 'pass');
    expect(s.seats[1].on).toBe(mine);
    until(s, () => s.phase === 'pause');
    expect(s.inn.outs).toBe(1);
  });

  it('gives people the turns beside a computer teammate', () => {
    const s = ready(4, {
      control: 'switch',
      bots: ['medium', 'medium', null, 'medium'],
      strength: 'medium',
    });
    expect(s.bs).toBe(2);
    expect(s.seats[2].on).toBe(s.bat);
  });

  it('has a computer swing and field', () => {
    const s = ready();
    s.lk = [0, 0.9, 0.9];
    thrown(s);
    for (let i = 0; i < 80 && !s.swung; i++) step(s, [choose(s, 0, 'hard')], random);
    expect(s.st).toBe('live');
    expect(reach(s)).toBeGreaterThan(sweet(s));
    expect(Math.abs(s.ball.x - CX)).toBeLessThan(40);
    expect(s.ball.y).toBeLessThan(HOME.y);
  });

  it('warns before time runs short and then makes the inning the last', () => {
    const s = ready();
    expect(limit(s)).toBeNull();
    s.t = LATE - 600;
    expect(limit(s)?.[0]).toBe(600);
    s.scores = [0, 1];
    s.t = LATE;
    s.inn.outs = 1;
    s.strikes = 1;
    run(s, 1);
    expect(s.inn.of).toBe(1);
    thrown(s);
    until(s, () => s.over, 600);
    const long = ready();
    long.t = sport.maxSteps - 100;
    expect(limit(long)?.[2]).toBe('Game ends');
  });
});

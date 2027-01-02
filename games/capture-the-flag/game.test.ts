import { describe, expect, it } from 'vitest';
import {
  fixedSquad,
  gapBetween as gap,
  type Json,
  type Random,
  type SquadStart,
  toPad,
} from 'zolvery';
import { play } from 'zolvery/test';
import { choose, step } from './bot';
import { help, MATE, plan, RAID, RESCUE, SUPPORT } from './brain';
import { CX, clear, field, H, home, MID, RING, route, SCREEN, SIZE, W } from './field';
import { game } from './game';
import {
  action,
  active,
  advance,
  atBase,
  EXTRA,
  FREEZE,
  flagOf,
  GRACE,
  nextFor,
  RANGE,
  REST,
  type State,
  second,
  sport,
  start,
  toss,
} from './play';

const random: Random = {
  next: () => 0.5,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
const still = () => {};
const run = (s: State, n: number, input: unknown = null, other: unknown = null) => {
  for (let i = 0; i < n; i++) advance(s, [input, other], random, still);
};
const until = (s: State, done: () => boolean, input: unknown = null) => {
  for (let i = 0; i < 400 && !done(); i++) run(s, 1, input);
  expect(done()).toBe(true);
};
const put = (s: State, i: number, x: number, y: number) => {
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0 });
};
const press = (s: State, x = 0, y = 0) => run(s, 1, toPad({ x, y, taps: s.seats[0].taps + 1 }));
const alt = (s: State) => run(s, 1, toPad({ altTaps: s.seats[0].alts + 1 }));
const swap = (s: State, pick?: number) =>
  run(s, 1, toPad({ swapTaps: s.seats[0].swaps + 1, ...(pick === undefined ? {} : { pick }) }));
const flag = field.goal(0);
const mine = field.home(0);

/** A match under way with everyone parked in a corner of their own half. */
function open(squad?: SquadStart, seats = 2) {
  const s = start(3, random, seats, squad);
  until(s, () => s.phase === 'play');
  for (let i = 0; i < 3; i++) {
    put(s, i, 40, 40 + i * 60);
    put(s, i + 3, W - 40, H - 40 - i * 60);
  }
  return s;
}
const take = (s: State, i: number) => {
  put(s, i, flag.x - 20, flag.y);
  run(s, 1);
  expect(flagOf(s, 1).has).toBe(i);
};

describe('capture the flag', () => {
  it('runs where the controls push', async () => {
    const m = await play(game);
    const on = m.state.seats[0].on;
    const y = m.state.p[on].y;
    const inputs: Json[][] = Array.from({ length: 90 }, () => []);
    inputs[0][0] = toPad({ y: 1 });
    await m.advance(inputs);
    expect(m.state.p[on].y).toBeGreaterThan(y + 50);
  });

  it('scores by carrying the flag over the middle line', () => {
    const s = open();
    s.p[0].rest = 50;
    take(s, 0);
    expect(s.p[0].rest).toBe(0);
    expect(second(s, 0)).toBe('Toss');
    put(s, 0, CX + 30, MID);
    until(s, () => s.phase === 'pause', toPad({ x: -1 }));
    expect(s.scores).toEqual([1, 0]);
    until(s, () => s.phase === 'ready');
    expect(atBase(flagOf(s, 1))).toBe(true);
    expect(gap(flagOf(s, 1), flag)).toBe(0);
  });

  it('wins on reaching the target', () => {
    const s = open();
    s.scores[0] = 2;
    take(s, 0);
    put(s, 0, CX - 5, MID);
    run(s, 200);
    expect(s.over).toBe(true);
  });

  it('freezes intruders for five seconds and sends them back', () => {
    const s = open();
    put(s, 3, 400, 250);
    put(s, 0, 370, 250);
    run(s, 1);
    expect(sport.frozen(s, 3)).toBe(true);
    expect(s.p[3].stun).toBe(FREEZE);
    expect(s.seats[1].on).toBe(3);
    run(s, FREEZE - 2);
    expect(sport.frozen(s, 3)).toBe(true);
    run(s, 3);
    expect(active(s, 3)).toBe(true);
    expect(home(1, s.p[3])).toBe(true);
  });

  it('tags nobody across the middle line', () => {
    const s = open();
    put(s, 0, CX - 20, MID);
    put(s, 3, CX + 20, MID);
    run(s, 5);
    expect(active(s, 0) && active(s, 3)).toBe(true);
  });

  it('frees a frozen teammate with a touch', () => {
    const s = open();
    put(s, 1, 800, 250);
    sport.freeze(s, 1);
    put(s, 0, 770, 250);
    run(s, 1);
    expect(active(s, 1)).toBe(true);
    expect(s.p[1].cool).toBe(GRACE);
    put(s, 3, 820, 250);
    run(s, 5);
    expect(active(s, 1)).toBe(true);
  });

  it('returns the flag when its carrier is tagged', () => {
    const s = open();
    take(s, 0);
    put(s, 0, 800, 250);
    put(s, 3, 830, 250);
    run(s, 1);
    expect(sport.frozen(s, 0)).toBe(true);
    expect(atBase(flagOf(s, 1))).toBe(true);
    expect(gap(flagOf(s, 1), flag)).toBe(0);
  });

  it('keeps defenders out of their own circle', () => {
    const s = open();
    put(s, 0, mine.x + 130, mine.y);
    run(s, 60, toPad({ x: -1 }));
    expect(gap(s.p[0], mine)).toBeGreaterThan(RING + SIZE - 1);
  });

  it('stops runners at hedges and finds a way around', () => {
    const s = open();
    put(s, 0, SCREEN + 60, MID);
    run(s, 40, toPad({ x: -1 }));
    expect(s.p[0].x).toBeGreaterThan(SCREEN + 30);
    const to = { x: SCREEN - 80, y: MID };
    expect(clear(s.p[0].x, s.p[0].y, to.x, to.y)).toBe(false);
    expect(route(s.p[0], to).far).toBeGreaterThan(gap(s.p[0], to));
    until(s, () => gap(s.p[0], to) < 30, toPad({ ...to, pointing: true }));
  });

  it('dashes, then rests', () => {
    const s = open();
    put(s, 0, 200, 600);
    expect(action(s, 0)).toBe('Dash');
    press(s, 1, 0);
    expect(s.p[0].dash).toBeGreaterThan(0);
    expect(s.p[0].rest).toBeGreaterThan(REST - 3);
    run(s, 20);
    press(s, 1, 0);
    expect(s.p[0].dash).toBe(0);
  });

  it('lunges to tag a nearby intruder', () => {
    const s = open();
    put(s, 0, 200, 600);
    put(s, 3, 300, 600);
    expect(action(s, 0)).toBe('Tag');
    press(s);
    run(s, 15);
    expect(sport.frozen(s, 3)).toBe(true);
  });

  it('wrong-foots a charging defender with a sideways dash', () => {
    const s = open();
    put(s, 0, 950, 450);
    put(s, 3, 950, 550);
    s.p[3].vy = -250;
    press(s, -1, 0);
    expect(s.slip[3]).toBeGreaterThan(0);
  });

  it('tosses to a teammate and follows the flag', () => {
    const s = open();
    take(s, 0);
    put(s, 0, 900, 250);
    put(s, 1, 720, 250);
    alt(s);
    expect(flagOf(s, 1).flight).toBe('pass');
    expect(s.seats[0].on).toBe(1);
    until(s, () => flagOf(s, 1).has === 1);
  });

  it('scores with a toss over the line', () => {
    const s = open();
    take(s, 0);
    put(s, 0, CX + 150, MID);
    put(s, 1, CX - 50, MID);
    swap(s, 1);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([1, 0]);
    expect(s.call).toBe('toss');
  });

  it('lets a defender cut off a toss', () => {
    const s = open();
    take(s, 0);
    put(s, 0, 960, 600);
    put(s, 1, 720, 600);
    put(s, 3, 840, 600);
    expect(toss(s, 0, 1)).toBe(true);
    until(s, () => atBase(flagOf(s, 1)));
    expect(s.call).toBe('cut');
  });

  it('waves a teammate over when nobody is in range', () => {
    const s = open();
    take(s, 0);
    put(s, 1, flag.x - RANGE - 100, 250);
    alt(s);
    expect(flagOf(s, 1).has).toBe(0);
    expect(s.seats[0].ask).toBeGreaterThan(0);
    plan(s, 0, MATE);
    expect(s.mind[1].j).toBe(SUPPORT);
  });

  it('hands over a teammate who grabs the flag', () => {
    const s = open();
    take(s, 2);
    expect(s.seats[0].on).toBe(2);
  });

  it('never switches by itself on defense', () => {
    const s = open();
    put(s, 2, 300, 250);
    put(s, 3, mine.x + 20, mine.y);
    run(s, 60);
    expect(flagOf(s, 0).has).toBe(3);
    expect(s.seats[0].on).toBe(0);
    expect(nextFor(s, 0)).toBe(2);
    swap(s);
    expect(s.seats[0].on).toBe(2);
  });

  it('goes to overtime on a tie', () => {
    const s = open();
    s.clock = 1;
    run(s, 3);
    expect(s.extra).toBe(true);
    expect(s.kit.full).toBe(EXTRA * 60);
    take(s, 0);
    put(s, 0, CX - 5, MID);
    run(s, 200);
    expect(s.over).toBe(true);
  });
});

describe('computer teammates', () => {
  const fixed: SquadStart = { control: 'fixed', bots: [null, 'medium'], strength: 'medium' };

  it('keeps one player in fixed control', async () => {
    const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed' } });
    expect(fixedSquad(m.state)).toBe(true);
    expect(m.state.seats).toHaveLength(6);
  });

  it('calls for the flag in fixed control', () => {
    const s = open(fixed);
    expect(second(s, 0)).toBe('Call');
    put(s, 1, flag.x - 20, flag.y);
    step(s, [], random);
    expect(flagOf(s, 1).has).toBe(1);
    expect(s.seats[0].on).toBe(0);
    put(s, 1, 900, 250);
    put(s, 0, 720, 250);
    step(s, [toPad({ altTaps: 1 })], random);
    for (let i = 0; i < 90 && flagOf(s, 1).has !== 0; i++) step(s, [], random);
    expect(flagOf(s, 1).has).toBe(0);
  });

  it('sends a teammate forward when called', () => {
    const s = open(fixed);
    put(s, 0, CX - 40, MID);
    put(s, 1, CX - 60, 100);
    put(s, 2, 250, 400);
    step(s, [toPad({ altTaps: 1 })], random);
    plan(s, 0, MATE);
    expect(s.mind[1].j).toBe(RAID);
  });

  it('takes over from a computer seat beside a person', () => {
    const s = open(
      { control: 'switch', bots: [null, null, 'medium', null], strength: 'medium' },
      4,
    );
    const held = s.seats[2].on;
    take(s, held);
    expect(s.seats[0].on).toBe(held);
  });

  it('rescues a frozen teammate', () => {
    const s = open();
    put(s, 0, 800, 250);
    sport.freeze(s, 0);
    put(s, 1, 640, 250);
    put(s, 2, 250, 400);
    plan(s, 0, MATE);
    expect(s.mind[1].j).toBe(RESCUE);
    for (let i = 0; i < 120 && !active(s, 0); i++) advance(s, [], random, help);
    expect(active(s, 0)).toBe(true);
  });

  it('plays a whole computer side at the chosen difficulty', async () => {
    const m = await play(game, { seats: [null, 'easy'] });
    expect(m.state.level).toEqual([0, 1]);
    expect(start(3, random, 2, { ...fixed, bots: [null, 'hard'] }).level).toEqual([0, 3]);
  });

  it('attacks when steered by the computer', () => {
    const s = start(3, random);
    for (let i = 0; i < 200; i++) step(s, [choose(s, 0, 'hard'), null], random);
    expect(s.p.slice(0, 3).some((p) => p.x > CX)).toBe(true);
  });
});

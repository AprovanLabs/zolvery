import { describe, expect, it } from 'vitest';
import { type Random, sideWinners } from 'zolvery';
import { play } from 'zolvery/test';
import { choose, planFor } from './bot';
import {
  arcOf,
  CMD,
  canKick,
  captain,
  drivesLeft,
  EXTRA,
  type Input,
  input,
  KICK_FROM,
  lead,
  MOST_PLAYS,
  opening,
  owns,
  PLAN_TIME,
  planBody,
  planOf,
  START,
  type State,
  share,
  start,
  step,
  throwBody,
  withCall,
} from './field';
import { game } from './game';
import {
  ALL,
  ATTACKS,
  type Attack,
  assign,
  attackOf,
  BACK,
  BEATS,
  BOOK,
  COVERS,
  type Cover,
  copyPlan,
  coverOf,
  draw,
  edgeOf,
  GUARD,
  job,
  LINEUP,
  LOSES,
  PATH,
  type Plan,
  pack,
  QB,
  RUSH,
  SIDE,
  type Spot,
  thin,
  unpack,
  ZONE,
} from './plan';

const random: Random = {
  next: () => 0.5,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
const say = (s: State, seat: number, cmd: number, body = '') => {
  const inputs: (Input | null)[] = s.team.map(() => null);
  inputs[seat] = input({}, cmd, s.counts[seat] + 1, 0, body);
  step(s, inputs, random);
};
const until = (s: State, done: () => boolean, inputs: unknown[] = []) => {
  for (let i = 0; i < 900 && !done(); i++) step(s, inputs, random);
  expect(done()).toBe(true);
};
const ready = (s: State, seat: number, p: Plan) => say(s, seat, CMD.ready, planBody(s, seat, p));
const snap = (s: State, a: Attack = 'run', c: Cover = 'man', ctrl = QB) => {
  ready(s, s.poss, { ...copyPlan(BOOK[a][0]), ctrl });
  ready(s, 1 - s.poss, copyPlan(BOOK[c][0]));
  until(s, () => s.phase === 'live');
};
const freeze = (s: State) => {
  for (let d = SIDE; d < ALL; d++) s.held[d] = 400;
};
const pass = (s: State, i: number, power = 60) => {
  const [x, y] = lead(s, i, arcOf(power));
  say(s, s.poss, CMD.throw, throwBody(x, y, power, i));
};
/** Ends a run with the carrier tackled at `x`. */
const tackledAt = (s: State, x: number) => {
  snap(s);
  s.ran = 60;
  s.x[BACK] = x - 0.6;
  s.y[BACK] = 18;
  s.x[SIDE] = x + 0.5;
  s.y[SIDE] = 18;
  s.held = s.held.map(() => 0);
  s.mark = s.mark.map(() => -2);
  until(s, () => s.phase === 'dead');
};
const next = (s: State) => until(s, () => s.phase !== 'dead' || s.over);

describe('sketched plays', () => {
  it('reads every ready-made play as its style and packs it exactly', () => {
    for (const a of ATTACKS)
      for (const p of BOOK[a]) {
        expect(attackOf(p)).toBe(a);
        expect(unpack(pack(p))!.plan).toEqual(p);
      }
    for (const c of COVERS)
      for (const p of BOOK[c]) {
        expect(coverOf(p)).toBe(c);
        expect(unpack(pack(p))!.plan).toEqual(p);
      }
    expect(unpack('!!')).toBeNull();
  });

  it('fits the longest plan in one input', () => {
    const s = start(2, random);
    s.n = 99;
    const far: Spot[] = [
      [1, 2],
      [5, 9],
      [9, 3],
      [20, 30],
    ];
    const p: Plan = {
      jobs: [0, 1, 2, 3, 4].map(() => job(PATH, far)),
      run: 1,
      ctrl: 0,
      kick: true,
    };
    const sent = input({ taps: 999 }, CMD.ready, 9999, 3, planBody(s, 0, p));
    expect(JSON.stringify(sent).length).toBeLessThanOrEqual(96);
  });

  it('gives every call one win, one loss, and one even matchup', () => {
    for (const a of ATTACKS) {
      expect(COVERS.map((c) => edgeOf(a, c)).sort()).toEqual([-1, 0, 1]);
      expect(BEATS[a]).not.toBe(LOSES[a]);
    }
    for (const c of COVERS) expect(ATTACKS.map((a) => edgeOf(a, c)).sort()).toEqual([-1, 0, 1]);
  });

  it('turns strokes into routes and assignments', () => {
    const stroke: Spot[] = [];
    for (let x = -2; x <= 8; x++) stroke.push([x, 5]);
    for (let y = 6; y <= 16; y++) stroke.push([8, y]);
    expect(thin(stroke)).toEqual([
      [8, 5],
      [8, 16],
    ]);
    const p = copyPlan(BOOK.quick[0]);
    expect(attackOf(draw(p, QB, [LINEUP[QB], [10, 20]]))).toBe('run');
    expect(draw(p, 2, stroke).jobs[2].pts).toHaveLength(2);
    expect(assign(1, [LINEUP[6], LINEUP[QB]])!.kind).toBe(RUSH);
    expect(assign(1, [LINEUP[6], LINEUP[3]])).toMatchObject({ kind: GUARD, on: 3 });
    expect(assign(1, [LINEUP[6], [15, 25]])).toMatchObject({ kind: ZONE, pts: [[15, 25]] });
  });
});

describe('american football', () => {
  it('waits for both plans, then reveals the matchup', () => {
    const s = start(2, random);
    ready(s, 0, copyPlan(BOOK.deep[0]));
    for (let i = 0; i < 20; i++) step(s, [], random);
    expect(s.phase).toBe('plan');
    ready(s, 1, copyPlan(BOOK.man[0]));
    expect(s.phase).toBe('reveal');
    expect(s.edge).toBe(1);
  });

  it('keeps a draft when time runs out and ignores stale plans', () => {
    const s = start(2, random);
    say(s, 0, CMD.ready, `7:${pack(BOOK.run[0])}`);
    expect(s.ready[0]).toBe(0);
    say(s, 0, CMD.draft, planBody(s, 0, { ...BOOK.run[0], ctrl: -1 }));
    s.t = PLAN_TIME - 1;
    step(s, [], random);
    expect(s.phase).toBe('reveal');
    expect(planOf(s, 0).run).toBe(BACK);
    expect(s.ctrl).toEqual([-1, SIDE + 4]);
  });

  it('gives a first down after ten yards', () => {
    const s = start(2, random);
    tackledAt(s, START + 4);
    expect([s.down, s.los, s.left]).toEqual([2, START + 4, MOST_PLAYS - 1]);
    next(s);
    tackledAt(s, START + 11);
    expect(s.call).toBe('first');
    expect([s.down, s.first]).toEqual([1, START + 21]);
  });

  it('turns the ball over after four downs', () => {
    const s = start(2, random);
    s.down = 4;
    tackledAt(s, START + 2);
    expect(s.call).toBe('downs');
    next(s);
    expect(s.poss).toBe(1);
    expect(s.los).toBe(START);
    expect(drivesLeft(s, 0)).toBe(1);
  });

  it('steers the runner', () => {
    const run = (y: number) => {
      const s = start(2, random);
      snap(s);
      freeze(s);
      for (let i = 0; i < 40; i++) step(s, [input({ y })], random);
      return s.y[BACK];
    };
    expect(run(1)).toBeGreaterThan(run(-1) + 8);
  });

  it('throws faster with more power and hands control to the catcher', () => {
    const flight = (power: number) => {
      const s = start(2, random);
      snap(s, 'deep');
      freeze(s);
      for (let i = 0; i < 15; i++) step(s, [], random);
      pass(s, 2, power);
      expect(s.ball).toBe(1);
      const n = s.flight;
      until(s, () => s.ball !== 1);
      expect(s.carrier).toBe(2);
      expect(s.ctrl[0]).toBe(2);
      step(s, [input({ taps: 1 })], random);
      expect(s.dash).toBeGreaterThan(0);
      return n;
    };
    expect(flight(10)).toBeGreaterThan(flight(60));
    expect(flight(60)).toBeGreaterThan(flight(100));
  });

  it('lets a defender tip a bullet but not a lob', () => {
    const thrown = (power: number) => {
      const s = start(2, random);
      snap(s, 'quick', 'zone');
      for (let i = 0; i < 20; i++) step(s, [], random);
      freeze(s);
      const [x, y] = lead(s, 2, arcOf(power));
      s.held[9] = 0;
      s.x[9] = (s.x[QB] + x) / 2;
      s.y[9] = (s.y[QB] + y) / 2;
      pass(s, 2, power);
      return s.target;
    };
    expect(thrown(100)).toBeLessThan(-1);
    expect(thrown(10)).toBe(2);
  });

  it('throws for a player who controls a receiver', () => {
    const s = start(2, random);
    snap(s, 'quick', 'blitz', 2);
    step(s, [input({ taps: 1 })], random);
    expect(s.want).toBe(2);
    until(s, () => s.ball !== 0 || s.phase !== 'live');
    expect(s.target).toBe(2);
  });

  it('sacks a passer who holds the ball', () => {
    const s = start(2, random);
    snap(s, 'deep');
    until(s, () => s.phase === 'dead');
    expect(s.call).toBe('sack');
    expect(s.gain).toBeLessThan(0);
  });

  it('offers a field goal on fourth down in range', () => {
    const s = start(2, random);
    s.los = s.snap = KICK_FROM + 10;
    s.first = s.los + 10;
    s.down = 4;
    expect(canKick(s)).toBe(true);
    ready(s, 0, { ...opening(s, 0), kick: true });
    ready(s, 1, opening(s, 1));
    until(s, () => s.phase === 'dead');
    expect(s.scores).toEqual([3, 0]);
  });

  it('ends early when the lead is safe', async () => {
    const s = start(1, random);
    s.scores = [14, 0];
    tackledAt(s, 101);
    expect(s.scores).toEqual([21, 0]);
    const m = await play<typeof game>({ ...game, setup: () => s });
    await m.advance(Array.from({ length: 90 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('plays overtime after a tie', () => {
    const s = start(1, random);
    s.drive = 2;
    s.poss = 1;
    s.down = 4;
    tackledAt(s, START);
    next(s);
    expect([s.over, s.poss, s.los]).toEqual([false, 0, EXTRA]);
  });

  it('splits a side between teammates', () => {
    const s = start(1, random, 4);
    expect(s.team).toEqual([0, 1, 0, 1]);
    expect(share(s, 0) & share(s, 2)).toBe(0);
    expect(share(s, 0) | share(s, 2)).toBe(31);
    const mate = [1, 2, 3, 4].find((i) => owns(s, 2, i))!;
    const p = copyPlan(BOOK.quick[0]);
    p.jobs[mate] = job(PATH, [[20, 20]]);
    p.ctrl = mate;
    ready(s, 2, p);
    ready(s, 0, { ...copyPlan(BOOK.deep[0]), ctrl: QB });
    ready(s, 1, opening(s, 1));
    expect(s.phase).toBe('plan');
    ready(s, 3, opening(s, 3));
    expect(planOf(s, 0).jobs[mate].pts).toEqual([[20, 20]]);
    expect(s.ctrl[2]).toBe(mate);
    until(s, () => s.phase === 'live');
    freeze(s);
    pass(s, mate);
    until(s, () => s.ball !== 1);
    expect(s.ctrl[2]).toBe(mate);
    expect(s.ctrl[0]).toBe(QB);
    s.scores = [7, 0];
    expect(sideWinners(s.scores, s.team)).toEqual([0, 2]);
    const six = start(2, random, 6);
    expect(six.team.map((_, i) => share(six, i)).reduce((a, b) => a + b)).toBe(62);
    expect(JSON.stringify(six).length).toBeLessThan(3000);
  });

  it('lets the captain call a play around what teammates drew', () => {
    const s = start(1, random, 4);
    const deep = 8;
    say(s, 0, withCall(CMD.draft, deep, 1), planBody(s, 0, opening(s, 0), 0));
    expect(planOf(s, 0).jobs).toEqual(BOOK.deep[0].jobs);
    const p = opening(s, 2);
    p.jobs[2] = job(PATH, [[3, 9]]);
    // Only the captain calls for the team.
    say(s, 2, withCall(CMD.draft, 0, 1), planBody(s, 2, p, 1 << 2));
    expect(planOf(s, 0).run).toBe(0);
    say(s, 0, withCall(CMD.draft, 5, 2), planBody(s, 0, opening(s, 0), 0));
    expect(planOf(s, 0).jobs[2].pts).toEqual([[3, 9]]);
    expect(planOf(s, 0).jobs[3]).toEqual(BOOK.quick[1].jobs[3]);
  });

  it('passes the call between teammates', () => {
    const s = start(1, random, 4);
    expect(captain(s, 0)).toBe(0);
    s.t = PLAN_TIME - 1;
    until(s, () => s.phase === 'dead' || s.n > 1);
    s.ended = 0;
    s.phase = 'dead';
    next(s);
    expect([captain(s, 0), captain(s, 1)]).toEqual([2, 3]);
    expect(owns(s, 2, QB) && owns(s, 2, BACK)).toBe(true);
  });

  it('keeps each person in one position with permanent teammates', async () => {
    const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed' } });
    expect(m.state.fixed).toBe(1);

    const s = start(2, random, 2, true);
    snap(s, 'deep', 'man', 2);
    expect(s.ctrl).toEqual([QB, SIDE + 4]);
    freeze(s);
    for (let i = 0; i < 15; i++) step(s, [], random);
    pass(s, 2);
    until(s, () => s.ball !== 1);
    expect(s.carrier).toBe(2);
    expect(s.ctrl[0]).toBe(QB);

    const t = start(1, random, 4, true);
    const blank = opening(t, 2);
    blank.jobs[2] = job();
    ready(t, 2, blank);
    t.t = PLAN_TIME - 1;
    until(t, () => t.phase === 'live');
    expect(t.ctrl[2]).toBe(2);
    expect(planOf(t, 0).jobs[2].kind).toBe(PATH);
    t.ended = 0;
    t.phase = 'dead';
    next(t);
    expect([captain(t, 0), captain(t, 1)]).toEqual([0, 1]);
    expect(opening(t, 2).ctrl).toBe(2);
  });

  it('leaves the play to people who have computer teammates', () => {
    const s = start(1, random, 4);
    const bots = () =>
      [null, null, null, null].map((_, i) => (i === 2 ? null : choose(s, i, 'hard')));
    step(s, bots(), random);
    expect(captain(s, 0)).toBe(2);
    expect(share(s, 2)).toBe(31);
    expect(s.ready).toEqual([1, 1, 0, 1]);
    expect(planOf(s, 0).jobs).toEqual(BOOK.quick[0].jobs);
  });

  it('lets a teammate steer into a block', () => {
    const s = start(1, random, 4);
    ready(s, 0, { ...copyPlan(BOOK.run[0]), ctrl: QB });
    ready(s, 2, opening(s, 2));
    ready(s, 1, opening(s, 1));
    ready(s, 3, opening(s, 3));
    until(s, () => s.phase === 'live');
    freeze(s);
    const k = s.ctrl[2];
    s.x[9] = s.x[k];
    s.y[9] = s.y[k] + 4;
    const push = [null, null, input({ y: 1 })];
    until(s, () => s.mark[k] === -2, push);
    expect(s.held[k]).toBeGreaterThan(0);
  });

  it('kicks as soon as the captain says so', () => {
    const s = start(1, random, 4);
    s.los = s.snap = KICK_FROM + 10;
    s.down = 4;
    ready(s, 0, { ...opening(s, 0), kick: true });
    expect(s.phase).toBe('kick');
  });

  it('plays out with two to a team', async () => {
    const m = await play(game, {
      seats: ['hard', 'easy', 'hard', 'easy'],
      settings: { drives: '1' },
    });
    await m.autoplay();
    expect(m.state.over).toBe(true);
    expect([2, 4]).toContain(m.result?.winners.length);
  });

  it('counters habits without peeking at the plan under way', () => {
    const s = start(2, random);
    const before = planFor(s, 1, 'hard');
    ready(s, 0, copyPlan(BOOK.run[1]));
    expect(planFor(s, 1, 'hard')).toEqual(before);
    s.past[0] = [0, 0, 0, 0];
    let man = 0;
    for (let i = 0; i < 50; i++) {
      s.luck = i * 97;
      if (coverOf(planFor(s, 1, 'hard')) === 'man') man++;
    }
    expect(man).toBeGreaterThan(30);
  });

  it('plays out between computers', async () => {
    const m = await play(game, { seats: ['hard', 'easy'], settings: { drives: '1' } });
    await m.autoplay();
    expect(m.state.over).toBe(true);
  });
});

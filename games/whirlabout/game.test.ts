import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { ARENAS, CX, ground, MID, route, SIZE, shove } from './arenas';
import { choose } from './bot';
import { game } from './game';
import {
  action,
  armed,
  BUBBLE,
  BURST,
  CALM,
  CAUGHT,
  CREEP,
  dashTarget,
  EV,
  GIANT,
  REST,
  SEEKER,
  type State,
  sport,
  start,
  step,
  TRIO,
  USES,
  WIND,
} from './play';

const random: Random = {
  next: () => 0.5,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
type Input = { x?: number; y?: number; main?: boolean; alt?: boolean };
const run = (s: State, n: number, seat = 0, o?: Input) => {
  for (let i = 0; i < n; i++) {
    const inputs: unknown[] = [];
    const t = s.seats[seat];
    if (o)
      inputs[seat] = toPad({
        x: o.x,
        y: o.y,
        taps: t.taps + (o.main ? 1 : 0),
        altTaps: t.alts + (o.alt ? 1 : 0),
      });
    step(s, inputs, random);
  }
};
const until = (s: State, done: () => boolean) => {
  for (let i = 0; i < 400 && !done(); i++) step(s, [], random);
  expect(done()).toBe(true);
};
const put = (s: State, i: number, x: number, y: number) =>
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0, fx: 1, fy: 0 });
const give = (s: State, i: number, k: number) => Object.assign(s.h[i], { k, u: USES });

/** Two players facing each other across open lawn. */
function duel(seats = 2, apart = 260) {
  const s = start('usual', 'clover', seats, random);
  until(s, () => s.phase === 'play');
  s.gifts.next = 100000;
  put(s, 0, CX - apart / 2, MID);
  put(s, 1, CX + apart / 2, MID);
  for (let i = 2; i < seats; i++) put(s, i, 60 + i * 100, 50);
  return s;
}
const press = (s: State, seat = 0) => run(s, 1, seat, { main: true });
const toss = (s: State, seat = 0) => {
  press(s, seat);
  run(s, WIND);
};

describe('whirlabout', () => {
  it('moves where the controls push', async () => {
    const m = await play(game, { settings: { arena: 'clover' } });
    const y = m.state.p[0].y;
    const inputs: Json[][] = Array.from({ length: 90 }, () => []);
    inputs[0][0] = toPad({ y: 1 });
    await m.advance(inputs);
    expect(m.state.p[0].y).toBeGreaterThan(y + 40);
  });

  it('winds up before a throw leaves the hand', () => {
    const s = duel();
    press(s);
    expect(armed(s, 0)).toBe(true);
    run(s, WIND);
    expect(armed(s, 0)).toBe(false);
  });

  it('brings a missed throw back and brings the next dash nearer', () => {
    const s = duel();
    toss(s);
    expect(armed(s, 0)).toBe(false);
    put(s, 1, CX, 560);
    s.p[0].rest = 500;
    let left = 500;
    until(s, () => {
      if (armed(s, 0)) return true;
      left = s.p[0].rest;
      return false;
    });
    expect(left - s.p[0].rest).toBe(CAUGHT + 1);
    expect(s.h[0].q).toBeGreaterThan(0);
  });

  it('scores for a bonk and for winning the round', () => {
    const s = duel();
    toss(s);
    until(s, () => !!s.p[1].out);
    expect(s.scores).toEqual([2, 0]);
    expect(s.phase).toBe('pause');
    until(s, () => s.round === 2);
    expect(s.p[1].out).toBeFalsy();
  });

  it('plays on while rivals remain', () => {
    const s = duel(3);
    toss(s);
    until(s, () => !!s.p[1].out);
    expect(s.scores).toEqual([1, 0, 0]);
    expect(s.phase).toBe('play');
  });

  it('recalls a throw early', () => {
    const s = duel();
    toss(s);
    expect(action(s, 0)).toBe('Recall');
    run(s, 8);
    press(s);
    expect(s.f[0].leg).toBe(3);
    expect(s.f[0].vx).toBeLessThan(0);
  });

  it('dashes through a throw', () => {
    const s = duel();
    toss(s);
    until(s, () => s.f[0].x > s.p[1].x - 70);
    run(s, 1, 1, { x: -1, alt: true });
    run(s, 10);
    expect(s.p[1].out).toBeFalsy();
    expect(s.p[1].rest).toBeGreaterThan(0);
  });

  it('bonks a rival by dashing through them, then waits for the next dash', () => {
    const s = duel(3, 115);
    expect(dashTarget(s, 0, [1, 0.3])).toBe(1);
    run(s, 1, 0, { x: 1, y: 0.3, alt: true });
    until(s, () => !!s.p[1].out);
    expect(s.scores).toEqual([1, 0, 0]);
    expect(s.note[1]).toBe(EV.zip);
    expect(s.h[1].g).toBeDefined();
    expect(s.p[0].rest).toBeGreaterThan(REST / 2);
    run(s, 60);
    expect(s.p[0].x).toBeGreaterThan(s.p[1].x);
    expect(s.h[0].m).toBeUndefined();
    run(s, 1, 0, { x: 1, alt: true });
    expect(s.p[0].dash).toBe(0);
    run(s, REST);
    run(s, 1, 0, { x: 1, alt: true });
    expect(s.p[0].dash).toBeGreaterThan(0);
  });

  it('falls short of a rival beyond reach', () => {
    const s = duel(3, 175);
    expect(dashTarget(s, 0, [1, 0])).toBe(-1);
    run(s, 1, 0, { x: 1, alt: true });
    run(s, 20);
    expect(s.p[1].out).toBeFalsy();
  });

  it('misses with a dash that passes by', () => {
    const s = duel(3, 130);
    put(s, 1, s.p[0].x + 70, MID + 70);
    run(s, 1, 0, { x: 1, alt: true });
    run(s, 20);
    expect(s.p[1].out).toBeFalsy();
    expect(s.p[0].rest).toBeGreaterThan(0);
  });

  it('bounces two dashes apart', () => {
    const s = duel(3, 130);
    const inputs = [1, -1].map((x, i) => toPad({ x, altTaps: s.seats[i].alts + 1 }));
    step(s, inputs, random);
    until(s, () => s.note[1] === EV.bump);
    run(s, 20);
    expect(s.p.some((p) => p.out)).toBe(false);
    expect(s.p[1].x - s.p[0].x).toBeGreaterThan(60);
  });

  it('knocks a dash back with a swat', () => {
    const s = duel(3, 120);
    run(s, 1, 0, { x: 1, alt: true });
    expect(action(s, 1)).toBe('Swat');
    press(s, 1);
    until(s, () => s.note[1] === EV.block);
    run(s, 20);
    expect(s.p.some((p) => p.out)).toBe(false);
  });

  it('pops a bubble with a dash', () => {
    const s = duel(3, 120);
    s.h[1].b = 1;
    run(s, 1, 0, { x: 1, alt: true });
    run(s, 20);
    expect(s.h[1].b).toBe(0);
    expect(s.p[1].out).toBeFalsy();
    expect(s.p[0].rest).toBeGreaterThan(0);
  });

  it('blocks an incoming throw with a swat', () => {
    const s = duel();
    toss(s);
    until(s, () => s.f[0].x > s.p[1].x - 110);
    expect(action(s, 1)).toBe('Swat');
    press(s, 1);
    until(s, () => armed(s, 0));
    expect(s.p[1].out).toBeFalsy();
  });

  it('swats a rival up close', () => {
    const s = duel(3, 60);
    expect(action(s, 0)).toBe('Swat');
    press(s);
    expect(s.p[1].out).toBe(true);
  });

  it('turns back at a hedge unless giant', () => {
    const hedge = ground(0).hedges[0];
    for (const giant of [false, true]) {
      const s = duel();
      put(s, 0, hedge.ax - 150, hedge.ay);
      put(s, 1, hedge.ax + 150, hedge.ay);
      if (giant) give(s, 0, GIANT);
      toss(s);
      run(s, 50);
      expect(!!s.p[1].out).toBe(giant);
    }
  });

  it('hands out power-ups', () => {
    const s = duel();
    Object.assign(s.gifts.at[0], { x: s.p[0].x, y: s.p[0].y, k: TRIO });
    run(s, 1);
    expect(s.h[0].k).toBe(TRIO);
    toss(s);
    expect(s.f.filter((b) => b.leg && b.o === 0)).toHaveLength(3);
    expect(s.h[0].u).toBe(USES - 1);
  });

  it('survives one hit in a bubble', () => {
    const s = duel();
    Object.assign(s.gifts.at[0], { x: s.p[1].x, y: s.p[1].y, k: BUBBLE });
    toss(s);
    until(s, () => armed(s, 0));
    expect(s.h[1].b).toBe(0);
    expect(s.p[1].out).toBeFalsy();
  });

  it('curves a seeker and sets off a burst', () => {
    const s = duel();
    give(s, 0, SEEKER);
    toss(s);
    s.p[1].y += 60;
    run(s, 10);
    expect(s.f[0].vy).toBeGreaterThan(0);

    const t = duel();
    give(t, 0, BURST);
    toss(t);
    t.p[1].y += 80;
    until(t, () => !!t.p[1].out);
  });

  it('closes in with brambles', () => {
    const s = duel();
    s.rt = CALM + CREEP / 2;
    put(s, 1, 60, MID);
    put(s, 0, CX, MID);
    until(s, () => !!s.p[1].out);
    expect(s.scores).toEqual([1, 0]);
  });

  it('ends the match on reaching the target', () => {
    const s = duel();
    s.scores[0] = s.goal - 1;
    toss(s);
    until(s, () => s.over);
    expect(sport.end(s)?.winners).toEqual([0]);
  });

  it('keeps starts and power-ups clear of hedges in every arena', () => {
    ARENAS.forEach((_, i) => {
      const g = ground(i);
      for (const q of [...g.starts, ...g.gifts]) expect(shove(g, { ...q }, SIZE + 6)).toBe(false);
      expect(shove(g, { x: CX, y: MID }, SIZE + 20)).toBe(false);
    });
    const g = ground(3);
    const via = route(g, g.starts[0], { x: CX, y: MID });
    expect(via.y).not.toBe(MID);
  });

  it('lets computer players score', () => {
    const s = start('short', 'clover', 2, random);
    for (let i = 0; i < 600 && !s.scores[0]; i++) step(s, [choose(s, 0, 'hard'), null], random);
    expect(s.scores[0]).toBeGreaterThan(0);
  });
});

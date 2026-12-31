import { describe, expect, it } from 'vitest';
import type { Strength } from '../api';
import { chance } from '../runtime/chance';
import { toPad } from './pad';
import { type AirBody, alternateSides, arcs, court, sideWinners, sportClock } from './sport';
import { type SportState, teamSport } from './team';

const random = () => chance('ab'.repeat(32));
const field = { width: 1000, height: 600, line: 40 };

function playOut(sport: ReturnType<typeof teamSport>, s: SportState, levels: Strength[]) {
  const bot = sport.bot();
  const r = random();
  for (let i = 0; i < sport.maxSteps && !s.over; i++)
    sport.tick(
      s,
      levels.map((l, k) => bot(s, k, l)),
      r,
    );
  return s;
}

describe('sportClock', () => {
  it('counts in steps at any rate and plays overtime', () => {
    const c = sportClock({ rate: 30, ready: 1, pause: 1, overtime: 10 });
    const s = c.start({ goal: 3, seconds: 1 });
    expect(s.clock).toBe(30);
    for (let i = 0; i < 30; i++) expect(c.tick(s)).toBe('ready');
    for (let i = 0; i < 30; i++) c.tick(s);
    expect(c.tick(s, true)).toBe('play');
    expect(s.extra).toBe(false);
    c.tick(s);
    expect(s.extra).toBe(true);
    c.score(s, 1);
    expect(c.end(s)).toEqual({ winners: [1] });
  });

  it('needs a lead of `by`', () => {
    const c = sportClock({ by: 2, pause: 0.1 });
    const s = c.start({ goal: 3 });
    s.scores = [2, 2];
    c.score(s, 0);
    expect(s.over).toBe(false);
    let phase = '';
    while (phase !== 'restart') phase = c.tick(s);
    c.ready(s, 0);
    c.score(s, 0);
    expect(c.end(s, [0, 1, 0, 1])).toEqual({ winners: [0, 2] });
  });

  it('maps sides to seats', () => {
    expect(alternateSides(4)).toEqual([0, 1, 0, 1]);
    expect(sideWinners([1, 2], [1, 1, 0])).toEqual([0, 1]);
  });
});

describe('court', () => {
  const c = court({ ...field, blocks: [{ at: 200, r: 40 }], halves: 10 });
  it('mirrors places and keeps runners in their half', () => {
    expect(c.spot(1, 100, 50)).toEqual({ x: 900, y: 250 });
    const p = { x: 700, y: 300 };
    c.keep(p, 20, 0);
    expect(p.x).toBe(470);
    const q = { x: 210, y: 300 };
    c.keep(q, 20, 0);
    expect(q.x).toBe(260);
  });
  it('finds a way around obstacles', () => {
    const to = { x: 300, y: 300 };
    expect(Math.abs(c.around({ x: 100, y: 300 }, to, 20).y - 300)).toBeGreaterThan(60);
    expect(c.around({ x: 100, y: 100 }, { x: 300, y: 100 }, 20)).toEqual({ x: 300, y: 100 });
  });
});

describe('arcs', () => {
  const air = arcs();
  const body = (): AirBody => ({ x: 100, y: 300, z: 0, vx: 0, vy: 0, vz: 0 });
  const land = (b: AirBody) => {
    for (let i = 0; i < 600; i++) if (air.step(b)) return b;
    throw new Error('never landed');
  };
  it('lands where aimed, straight or curved', () => {
    for (const curve of [0, 80, -80]) {
      const b = body();
      const t = air.lob(b, 700, 400, { time: 1.2, curve });
      const mid = air.after(b, t / 2);
      const off = Math.abs((mid.x - 100) * 100 - (mid.y - 300) * 600) / Math.hypot(600, 100);
      expect(off).toBeCloseTo(Math.abs(curve), -1);
      expect(air.after(b).x).toBeCloseTo(700, -1);
      land(b);
      expect(Math.hypot(b.x - 700, b.y - 400)).toBeLessThan(15);
    }
  });
  it('clears a net', () => {
    const b = body();
    air.lob(b, 900, 300, { time: 0.5, over: { x: 500, z: 200 } });
    expect(air.heightAt(b, 500)).toBeGreaterThan(198);
  });
});

describe('teamSport', () => {
  it('plays a whole match with a plain net', () => {
    const sport = teamSport({ court: field, size: 3, net: 70, overtime: 20 });
    const s = playOut(sport, sport.start({ goal: 3, seconds: 90 }, random()), ['hard', 'easy']);
    expect(s.over).toBe(true);
    expect(s.scores[0] + s.scores[1]).toBeGreaterThan(0);
  });

  it('plays at 30 steps a second with four a side', () => {
    const sport = teamSport({ court: field, size: 4, net: 70, rate: 30 });
    const s = playOut(sport, sport.start({ goal: 2, seconds: 60 }, random()), ['medium', 'medium']);
    expect(s.over).toBe(true);
    expect(s.scores[0] + s.scores[1]).toBeGreaterThan(0);
  });

  it('gives each seat on a side its own runner', () => {
    const sport = teamSport({ court: field, size: 3, net: 70 });
    for (const n of [4, 6]) {
      const r = random();
      const s = sport.start({ goal: 5, seconds: 40, sides: n }, r);
      const bot = sport.bot();
      for (let i = 0; i < 1500 && !s.over; i++) {
        sport.tick(
          s,
          s.seats.map((_, k) => bot(s, k, 'medium')),
          r,
        );
        expect(new Set(s.seats.map((t) => t.on)).size).toBe(n);
        for (const t of s.seats) expect(sport.sideOf(t.on)).toBe(t.side);
        if (s.ball.has >= 0) expect(sport.seatOf(s, s.ball.has)).toBeGreaterThanOrEqual(0);
      }
      expect(JSON.stringify(s).length).toBeLessThan(3000);
      s.scores = [1, 0];
      s.over = true;
      expect(sport.end(s)!.winners).toEqual(n === 4 ? [0, 2] : [0, 2, 4]);
    }
  });

  it('switches a defender only when asked', () => {
    const sport = teamSport({ court: field, size: 3, net: 70, ready: 0, steal: false });
    const r = random();
    const s = sport.start({}, r);
    const t = s.seats[1];
    const still = { help: () => true };
    Object.assign(s.p[0], { x: 700, y: 300 });
    Object.assign(s.p[3], { x: 150, y: 100 });
    Object.assign(s.p[4], { x: 200, y: 500 });
    Object.assign(s.p[5], { x: 800, y: 300 });
    for (let i = 0; i < 120; i++) sport.tick(s, [], r, still);
    expect(t.on).toBe(3);
    const bot = sport.bot();
    sport.tick(s, [null, bot(s, 1, 'medium')], r, still);
    expect(t.on).toBe(5);
    sport.tick(s, [null, toPad({ altTaps: 1 })], r, still);
    expect(t.on).toBe(3);
    sport.tick(s, [null, toPad({ altTaps: 1, swapTaps: 1, pick: 4 })], r, still);
    expect(t.on).toBe(4);
  });

  it('handles several balls, players out, and stuns', () => {
    const sport = teamSport({
      court: { ...field, halves: true },
      size: 3,
      switching: { claim: false },
    });
    const r = random();
    const s = sport.start({}, r);
    const other = sport.newBall(600, 300);
    sport.take(s, 1, r, other);
    expect(other.has).toBe(1);
    expect(s.seats[0].on).toBe(0);
    sport.send(s, s.p[3].x, s.p[3].y, 600, 'throw', other);
    let got = -1;
    for (let i = 0; i < 120 && got < 0; i++) got = sport.fly(s, { ball: other });
    expect(got).toBeGreaterThanOrEqual(3);
    sport.bench(s, 0);
    expect(s.seats[0].on).not.toBe(0);
    expect(s.ball.has).toBe(-1);
    sport.unbench(s, 0);
    expect(s.p[0].out).toBeUndefined();
    sport.stun(s.p[0], 0.5);
    for (let i = 0; i < 30; i++) sport.count(s);
    expect(s.p[0].stun).toBeUndefined();
  });

  it('holds a carrier still and expires a long hold', () => {
    const sport = teamSport({ court: field, size: 3, carry: 0, limit: 1, steal: false, ready: 0 });
    const r = random();
    const s = sport.start({}, r);
    const x = s.p[0].x;
    let expired = 0;
    for (let i = 0; i < 70; i++)
      sport.tick(s, [toPad({ x: 1 })], r, {
        expire: (st, rnd) => {
          expired++;
          sport.take(st, 3, rnd);
        },
      });
    expect(expired).toBe(1);
    expect(Math.abs(s.p[0].x - x)).toBeLessThan(60);
    const mark = { x: 500, y: 300 };
    sport.steerMark(mark, sport.read(s, [toPad({ y: 1 })])[0], 600);
    expect(mark.y).toBe(310);
  });
});

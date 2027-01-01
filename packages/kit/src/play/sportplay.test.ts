import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { type Pad, toPad } from './pad';
import { sportClock } from './sport';
import { holdClock, holdPad, innings, scoreOn, shotMeter, turnSeat } from './sportparts';
import { type PlayHooks, type PlayState, sportPlay } from './sportplay';
import type { TeamSport } from './team';

const random = () => chance('ab'.repeat(32));
const field = { width: 1000, height: 600, line: 50 };
const pad = (o: Partial<Pad> = {}): Pad => ({
  x: 0,
  y: 0,
  pointing: false,
  held: false,
  pressed: false,
  ...o,
});

describe('shotMeter', () => {
  const meter = shotMeter();
  it('releases when let go', () => {
    const m = meter.start();
    meter.step(m, pad({ pressed: true, held: true }), 4, 2);
    while (m.rise < meter.peak - 1) expect(meter.step(m, pad({ held: true }))).toBeNull();
    const r = meter.step(m, pad(), 4, 2)!;
    expect(r.perfect).toBe(true);
    expect(r.quality).toBe(1);
    expect([m.rel, m.by, m.rise]).toEqual([0, 2, 0]);
  });
  it('runs on after a tap until a second press', () => {
    const m = meter.start();
    meter.step(m, pad({ pressed: true }), 3);
    for (let i = 0; i < 15; i++) expect(meter.step(m, pad())).toBeNull();
    const r = meter.step(m, pad({ pressed: true }))!;
    expect(r.timing).toBe(-1);
    expect(r.quality).toBeLessThan(1);
  });
  it('scales the zone', () => {
    const open = meter.window({ far: 200 });
    expect(meter.window({ far: 300 })).toBeLessThan(open);
    expect(meter.window({ far: 200, pressure: 1 })).toBeLessThan(open);
    expect(meter.window({ far: 200, fresh: true })).toBeGreaterThan(open);
    expect(meter.window({ far: 200, steady: 1 })).toBeGreaterThan(open);
  });
});

describe('flow pieces', () => {
  it('keeps the possession clock through passes', () => {
    const c = holdClock({ seconds: 10, again: 6 });
    const t = c.start(0);
    for (let i = 0; i < 400; i++) c.tick(t);
    c.give(t, 0);
    expect(t.left).toBe(200);
    c.give(t, 0, true);
    expect(t.left).toBe(360);
    c.give(t, 1);
    expect(t.left).toBe(600);
  });
  it('scores without stopping', () => {
    const c = sportClock({ ready: 0 });
    const s = c.start({ goal: 3 });
    expect(scoreOn(c, s, 0, 2, 'hit')).toBe(false);
    expect(s.phase).toBe('play');
    expect(s.call).toBe('hit');
    expect(scoreOn(c, s, 0)).toBe(true);
    expect(s.over).toBe(true);
  });
  it('plays innings with extras and walk-offs', () => {
    const c = sportClock();
    const g = innings({ count: 1, outs: 2 });
    const s = c.start({});
    const t = g.start();
    expect(g.out(t, s)).toBe('on');
    expect(g.out(t, s)).toBe('change');
    expect(t.side).toBe(1);
    expect(g.out(t, s, 2)).toBe('change');
    expect([t.n, t.side, s.extra]).toEqual([2, 0, true]);
    g.end(t, s);
    s.scores[1] = 1;
    expect(g.check(t, s)).toBe('over');
  });
  it('rotates seats', () => {
    const seats = [0, 1, 0, 1].map((side) => ({ side }));
    expect([0, 1, 2].map((n) => turnSeat(seats, 1, n))).toEqual([1, 3, 1]);
  });
});

describe('sportPlay', () => {
  const sport = sportPlay({
    court: field,
    size: 3,
    ready: 0,
    meter: { close: 120 },
    dribble: true,
    tackle: { help: 0.3 },
    air: { pass: 20 },
    hold: 15,
    keepers: { mouth: 90 },
    spots: {
      at: [
        [200, -180],
        [200, 180],
        [320, 0],
      ],
    },
  });
  const asBase: TeamSport<PlayState> = sport;
  void asBase;
  const fresh = (sides = 2) => sport.start({ goal: 3, seconds: 90, sides }, random());

  it('plays out a match between bots', () => {
    const bot = sport.bot();
    const s = fresh(4);
    const r = random();
    let shots = 0;
    while (!s.over) {
      const was = s.ball.has;
      sport.tick(
        s,
        s.seats.map((_, k) => bot(s, k, 'medium')),
        r,
      );
      if (was >= 0 && s.ball.flight && s.ball.flight !== 'pass') shots++;
    }
    expect(shots).toBeGreaterThan(2);
    expect(s.scores[0] + s.scores[1]).toBeGreaterThan(0);
    expect(JSON.stringify(s).length).toBeLessThan(3000);
  });

  it('shoots through the meter', () => {
    const s = fresh();
    const r = random();
    const t = s.seats[0];
    sport.tick(s, [holdPad(t, true, true)], r);
    expect(s.kit.meters![0].rise).toBe(1);
    while (s.kit.meters![0].rise < sport.meter!.peak - 1) sport.tick(s, [holdPad(t, true)], r);
    sport.tick(s, [holdPad(t, false)], r);
    expect(s.ball.flight).toBe('quick');
    expect(s.kit.meters![0].rel).toBe(0);
  });

  it('lands a lofted pass and fires a queued shot', () => {
    const s = fresh();
    const r = random();
    const fired: boolean[] = [];
    const h: PlayHooks = { fire: (_s, _k, _r, _p, _x, q) => void fired.push(q) };
    s.p[1].x = 880;
    s.p[1].y = 300;
    for (const i of [3, 4, 5]) s.p[i].y = 40;
    sport.pass(s, 1);
    expect(sport.landing(s.ball)).not.toBeNull();
    sport.tick(s, [toPad({ taps: 1 })], r, h);
    for (let i = 0; i < 90 && !fired.length; i++) sport.tick(s, [toPad({ taps: 1 })], r, h);
    expect(fired).toEqual([true]);
  });

  it('hands the ball over when possession runs out, rotating seats', () => {
    const s = fresh(4);
    const r = random();
    expect(s.seats[0].on).toBe(s.ball.has);
    s.kit.hold!.left = 1;
    sport.tick(s, [], r);
    expect(sport.sideOf(s.ball.has)).toBe(1);
    expect(s.seats[1].on).toBe(s.ball.has);
    sport.giveTo(s, 0, r);
    expect(s.seats[2].on).toBe(s.ball.has);
  });

  it('keeps the ball in front of flush end walls', () => {
    const walled = sportPlay({
      court: field,
      size: 3,
      ready: 0,
      air: true,
      keepers: { mouth: 90, flush: true },
    });
    const r = random();
    const s = walled.start({ goal: 3 }, r);
    s.p[0].y = s.ball.y = 60;
    walled.loft(s, 990, 60, { speed: 900, z: 30 });
    for (let i = 0; i < 60; i++) {
      walled.tick(s, [], r);
      expect(s.ball.x).toBeLessThanOrEqual(950);
    }
    expect(s.scores).toEqual([0, 0]);
  });

  it('never switches a defender by itself', () => {
    const s = fresh();
    const r = random();
    const on = s.seats[1].on;
    s.p[on].x = 100;
    for (let i = 0; i < 120; i++) sport.tick(s, [], r);
    expect(s.seats[1].on).toBe(on);
  });

  it('handles several balls and freezes', () => {
    const many = sportPlay({
      court: { ...field, halves: 10 },
      size: 3,
      ready: 0,
      freeze: 2,
      balls: [
        { x: 450, y: 200 },
        { x: 550, y: 400 },
      ],
    });
    const r = random();
    const s: PlayState = many.start({ goal: 5 }, r);
    expect(many.balls(s)).toHaveLength(2);
    many.take(s, 1, r, many.balls(s)[1]);
    expect(s.seats[0].on).toBe(0);
    expect(many.held(s, 1)).toBe(s.kit.more![0]);
    many.freeze(s, 0);
    let thawed = -1;
    for (let i = 0; i < 60; i++) many.tick(s, [toPad({ x: 1 })], r);
    expect(many.frozen(s, 0)).toBe(true);
    expect(s.seats[0].on).toBe(0);
    for (let i = 0; i < 70; i++)
      many.tick(s, [], r, {
        thaw: (_s, j) => {
          thawed = j;
        },
      });
    expect(thawed).toBe(0);
  });
});

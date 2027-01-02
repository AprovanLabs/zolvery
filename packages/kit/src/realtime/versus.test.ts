import { describe, expect, it } from 'vitest';
import type { Json, Observation, Strength } from '../api';
import { defineGame } from '../core';
import { leaders, raceTrack, readPad, steerBy, toPad } from '../play/pad';
import { arena } from '../play/physics';
import {
  bridgeFor,
  checksMoves,
  createDeviceHost,
  createLocalHost,
  directRules,
  hasTables,
  isVersus,
  readToGuest,
  readToHost,
  resumeMatch,
} from '../runtime';
import { play } from '../test';
import { glider } from './glide';
import { liveNotice, pointIn, type RunDown, type RunRole, readLive } from './link';
import { createVersus, NET } from './net';
import type { Run } from './run';
import { hearLive, listenLive } from './wire';

const seed = 'cd'.repeat(32);
const RATE = 50;

const game = defineGame({
  name: 'Race',
  seats: [2, 3],
  setup: ({ seats }) => ({ x: Array<number>(seats).fill(0), n: 0 }),
  moves: {},
  realtime: {
    rate: RATE,
    maxSteps: 5000,
    tick(s, inputs: (number | null)[], { random }) {
      inputs.forEach((v, i) => {
        if (typeof v === 'number') s.x[i] += v;
      });
      if (s.x[0] % 7 === 3) s.n += random.int(1, 5);
    },
    bot: (_, { random, strength }) => (strength === 'hard' ? 3 : random.int(0, 2)),
  },
  end: (s) => (Math.max(...s.x) >= 2000 ? { winners: leaders(s.x) } : null),
});
const rules = directRules(game);
const seatsOf = (bots: (Strength | null)[]) => bots.map((bot, i) => ({ name: `P${i}`, bot }));
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('real-time games for several seats', () => {
  it('declares a casual game with tables', async () => {
    const m = await rules.call('describe', {});
    expect(isVersus(m)).toBe(true);
    expect(hasTables(m)).toBe(true);
    expect(m.hasBot).toBe(true);
    expect(checksMoves(m)).toBe(false);
    const bad = (o: object) => directRules({ ...game, ...o } as any).call('describe', {});
    await expect(bad({ seats: 7 })).rejects.toThrow(/2 to 6/);
    await expect(bad({ daily: {} })).rejects.toThrow(/casual/);
  });

  it('holds inputs and lets bots play', async () => {
    const m = await play(game);
    expect(m.turn).toEqual([]);
    await m.advance([[2, 1], [], [null, 5]]);
    expect(m.state.x).toEqual([6, 7]);
    await m.autoplay('hard');
    expect(m.result?.winners).toEqual([1]);
  });

  it('seats bots beside one person on a device', async () => {
    const m = await rules.call('describe', {});
    const host = await createLocalHost(rules, m, {
      seed,
      day: '2026-01-01',
      seats: seatsOf([null, null]),
    });
    expect(host.get().run?.bots).toEqual([null, 'medium']);
    const bridge = bridgeFor(host);
    const run = createVersus(game, host.get(), async (a) => bridge('match', 'run', a as any), {
      countMs: 0,
    });
    expect(run.many!.hold?.kind).toBe('start');
    expect(run.tick()).toBe(false);
    run.many!.go();
    run.input(100);
    while (run.tick());
    await flush();
    expect(host.get().result).toEqual({ winners: [0] });
    expect(run.phase).toBe('done');
  });

  it('keeps and ends a match devices run', async () => {
    const setup = { day: '2026-01-01', seats: seatsOf([null, null]), settings: {} };
    const saved = await resumeMatch(rules, setup, [], false);
    const sent: any[] = [];
    const told: any[] = [];
    const host = createDeviceHost({
      rules,
      saved,
      checked: false,
      live: true,
      me: 0,
      audience: () => [0, 1],
      show() {},
      fail(e) {
        throw e;
      },
      send: (_, m) => sent.push(m),
      changed: (_, r) => told.push(r),
    });
    await host.join(1);
    expect(sent[0]).toMatchObject({ t: 'start', seed: saved.match.seed });
    const at = { step: 400, cursor: 0, state: { x: [5, 5], n: 0 }, result: null };
    host.mark(at, 100);
    const again = await resumeMatch(rules, setup, [saved, { match: host.match, log: [] }], false);
    expect(again.match.step).toBe(400);
    await host.finish({ ...at, step: 500, result: { winners: [1] } });
    expect(told.at(-1)).toMatchObject({ seq: 101, mover: 0, result: { winners: [1] } });
    const text = JSON.stringify({ t: 'live', m: { a: 1 } });
    expect(readToHost(text)).toEqual({ t: 'live', m: { a: 1 } });
    expect(readToGuest(text, 2)).toEqual({ t: 'live', m: { a: 1 } });
    expect(pointIn(at, 2)).toEqual(at);
    expect(pointIn({ step: -1 }, 2)).toBeNull();
  });
});

/** Devices joined by a link that delays every message. */
async function network(bots: (Strength | null)[], delay = 60, more: Partial<RunRole> = {}) {
  const m = await rules.call('start', { seed, day: '2026-01-01', seats: seatsOf(bots) });
  let t = 1000;
  const air: { at: number; go: () => void }[] = [];
  const ends: any[] = [];
  const devices = bots.map((bot, me) => {
    if (bot) return null;
    const d = {
      me,
      ear: null as ((d: RunDown) => void) | null,
      cut: false,
      hidden: false,
      sent: 0,
      run: null as unknown as Run,
      role: null as RunRole | null,
    };
    const seen: Observation = {
      state: m.state,
      me,
      seats: bots.map((b, seat) => ({ seat, name: `P${seat}`, bot: !!b, local: seat === me })),
      turn: [],
      result: null,
      settings: {},
      day: m.day,
      daily: false,
      seq: 0,
      run: { seed: '', cursor: 0, step: 0, content: null, link: true },
    };
    d.run = createVersus(
      game,
      seen,
      async (a: any) => {
        if (a.end) ends.push({ me, ...a.end });
        if (a.live) d.sent++;
        if (a.live && !d.cut) {
          const msg = JSON.parse(JSON.stringify(a.live));
          for (const o of devices)
            if (o && o !== d && (d.role?.role === 'host' || o.role?.role === 'host'))
              air.push({
                at: t + delay,
                go: () => !o.cut && o.ear?.({ from: me, term: a.term, m: msg }),
              });
        }
        return { ok: true };
      },
      {
        now: () => t,
        countMs: 500,
        hidden: () => d.hidden,
        listen(fn) {
          d.ear = fn;
          if (d.role) fn({ role: d.role });
          return () => {
            d.ear = null;
          };
        },
      },
    );
    d.run.many!.attach();
    return d;
  });
  const all = devices.filter((d) => !!d);
  const elect = (host: number, term: number, at?: RunRole['at']) => {
    for (const d of all) {
      d.role = {
        term,
        role: d.me === host ? 'host' : 'guest',
        seed,
        bots,
        pace: 20,
        at:
          d.me === host ? (at ?? { step: 0, cursor: 0, state: m.state, result: null }) : undefined,
        ...more,
      };
      d.ear?.({ role: d.role });
    }
  };
  const pass = async (ms: number) => {
    for (let i = 0; i < ms / (1000 / RATE); i++) {
      t += 1000 / RATE;
      while (air.length && air[0].at <= t) air.shift()!.go();
      for (const d of all) {
        if (d.cut) continue;
        d.run.many!.pump();
        d.run.tick();
      }
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { all, elect, pass, ends };
}

describe('a match across devices', () => {
  it('counts down, predicts ahead, and agrees with the host', async () => {
    const n = await network([null, null, 'easy']);
    const [host, guest] = n.all;
    expect(guest.run.many!.hold?.kind).toBe('connect');
    n.elect(0, 1);
    expect(host.run.many!.hold).toMatchObject({ kind: 'away', seats: [1] });
    await n.pass(300);
    expect(guest.run.many!.hold?.kind).toBe('count');
    await n.pass(600);
    expect(guest.run.many!.hold).toBeNull();
    expect(guest.run.many!.rtt).toBeGreaterThan(100);
    expect(guest.run.many!.rtt).toBeLessThan(180);

    host.run.input(1);
    guest.run.input(2);
    await n.pass(20);
    // The guest's own input shows at once.
    expect(guest.run.state.x[1]).toBe(2);
    await n.pass(1000);
    guest.run.input(0);
    await n.pass(600);
    expect(guest.run.state.x[1]).toBe(host.run.state.x[1]);
    expect(host.run.state.x[1]).toBeGreaterThan(90);
    expect(guest.run.step).toBeGreaterThan(host.run.step);

    guest.run.input(50);
    await n.pass(2000);
    expect(n.ends).toHaveLength(1);
    expect(n.ends[0]).toMatchObject({ me: 0, result: { winners: [1] } });
    expect(guest.run.state).toEqual(n.ends[0].state);
  });

  it('waits for an absent player, fills in, and hands back', async () => {
    const n = await network([null, null]);
    const [host, guest] = n.all;
    n.elect(0, 1);
    await n.pass(1500);
    guest.cut = true;
    await n.pass(NET.silentMs + 200);
    expect(host.run.many!.hold).toMatchObject({ kind: 'away', seats: [1] });
    const held = host.run.step;
    await n.pass(1000);
    expect(host.run.step).toBe(held);
    await n.pass(NET.waitMs);
    expect(host.run.many!.filled).toEqual([1]);
    expect(host.run.state.x[1]).toBeGreaterThan(0);
    guest.cut = false;
    await n.pass(1000);
    expect(host.run.many!.filled).toEqual([]);
    expect(guest.run.many!.hold).toBeNull();
  });

  it('keeps waiting for an absent player in a matched game', async () => {
    const n = await network([null, null], 60, { matched: true });
    const [host, guest] = n.all;
    n.elect(0, 1);
    await n.pass(1500);
    guest.hidden = true;
    await n.pass(NET.silentMs + NET.waitMs + 1000);
    expect(host.run.many!.hold).toMatchObject({ kind: 'away', seats: [1] });
    expect(host.run.many!.filled).toEqual([]);
    guest.hidden = false;
    await n.pass(1500);
    expect(guest.run.many!.hold).toBeNull();
  });

  it('sends as often as its pace allows between steps', async () => {
    const n = await network([null, null], 60, { pace: 14 });
    n.elect(0, 1);
    await n.pass(1500);
    const before = n.all[0].sent;
    await n.pass(5000);
    expect(n.all[0].sent - before).toBeGreaterThanOrEqual(69);
    expect(n.all[0].sent - before).toBeLessThanOrEqual(71);
  });

  it('carries on under a new host', async () => {
    const n = await network([null, null]);
    const [host, guest] = n.all;
    n.elect(0, 1);
    await n.pass(1000);
    host.run.input(3);
    await n.pass(500);
    const at = { step: host.run.step, cursor: 0, state: host.run.state as Json, result: null };
    host.cut = true;
    await n.pass(NET.stallMs + 200);
    expect(guest.run.many!.hold).toMatchObject({ kind: 'away', seats: [0] });
    n.elect(1, 2, at);
    expect(guest.run.step).toBe(at.step);
    await n.pass(NET.waitMs + 1500);
    expect(guest.run.step).toBeGreaterThan(at.step);
    guest.run.many!.stop({ winners: [1] }, at.state);
    expect(guest.run.phase).toBe('done');
  });

  it('replays the role to a view that listens late', () => {
    const role: RunRole = { term: 4, role: 'none', seed: '', bots: [], pace: 0 };
    expect(readLive(liveNotice({ role }))).toEqual({ role });
    expect(hearLive('room:3')).toBe(false);
    hearLive(liveNotice({ role }));
    const got: RunDown[] = [];
    listenLive((d) => got.push(d))();
    expect(got).toEqual([{ role }]);
  });
});

describe('helpers for real-time games', () => {
  it('reads controls safely and counts presses once', () => {
    const taps = [0];
    const p = toPad({ x: 3, y: -0.5, held: true, taps: 1 });
    expect(readPad(p, taps, 0)).toEqual({
      x: 1,
      y: -0.5,
      pointing: false,
      held: true,
      pressed: true,
    });
    expect(readPad(p, taps, 0).pressed).toBe(false);
    expect(readPad('junk').x).toBe(0);
    const alts = [0];
    const q = toPad({ taps: 1, altTaps: 1 });
    expect(readPad(q, taps, 0, alts)).toMatchObject({ pressed: false, alt: true });
    expect(readPad(q, taps, 0, alts).alt).toBe(false);
    expect(readPad(p, taps, 0, alts).alt).toBe(false);
    const swaps = [0];
    const w = toPad({ swapTaps: 1, pick: 4 });
    expect(readPad(w, taps, 0, alts, swaps)).toMatchObject({ swap: true, pick: 4 });
    expect(readPad(w, taps, 0, alts, swaps)).toMatchObject({ swap: false, pick: -1 });
    expect(readPad(toPad({ swapTaps: 2 }), taps, 0, alts, swaps)).toMatchObject({
      swap: true,
      pick: -1,
    });
    expect(steerBy(readPad(toPad({ x: 100, y: 0, pointing: true })), 0, 0, 10)).toEqual([10, 0]);
    expect(steerBy(readPad(toPad({ x: 1 })), 95, 0, 10, [0, 0, 100, 100])).toEqual([100, 0]);
    expect(leaders([2, 5, 5])).toEqual([1, 2]);
  });

  it('flies bodies off walls and moving blocks', () => {
    const a = arena({ width: 200, height: 100, radius: 5, cushion: 1 });
    const b = { x: 100, y: 10, vx: 100, vy: -200 };
    expect(a.fly(b, 0.05)[0]).toMatchObject({ kind: 'edge', normal: [0, 1] });
    expect(b.vy).toBe(200);
    const c = { x: 100, y: 50, vx: 100, vy: 0 };
    a.fly(c, 0.1, {
      meet: () => ({ t: 0.05, index: 0, normal: [-1, 0] }),
      bump: (body) => {
        body.vx = -300;
        return true;
      },
    });
    expect(c.x).toBe(90);
    const open = arena({ width: 200, height: 100, radius: 5, edges: 'open' });
    expect(open.fly({ x: 195, y: 50, vx: 100, vy: 0 }, 0.1)[0].out).toBe(true);
  });

  it('measures a loop', () => {
    const ring = raceTrack(
      Array.from({ length: 12 }, (_, i): [number, number] => [
        100 * Math.cos((i / 6) * Math.PI),
        100 * Math.sin((i / 6) * Math.PI),
      ]),
    );
    expect(ring.length).toBeCloseTo(628, -1);
    expect(ring.bendAhead(0, 100)).toBeCloseTo(0.01, 2);
    const s = ring.at(0, 10);
    expect(Math.hypot(s.x, s.y)).toBeCloseTo(90, 0);
  });

  it('glides between steps and over corrections', () => {
    const g = glider({ paths: ['a.*'], jump: 50 });
    g.step({ a: [0] });
    g.step({ a: [10] });
    expect(g.draw({ a: [10] }, 0.5, 0).a[0]).toBe(5);
    g.correct({ a: [20] });
    expect(g.draw({ a: [20] }, 1, 0).a[0]).toBe(10);
    expect(g.draw({ a: [20] }, 1, 2000).a[0]).toBeCloseTo(20);
  });
});

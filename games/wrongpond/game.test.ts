import { describe, expect, it } from 'vitest';
import { flood, type Settings } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { BEST, blocked, LONGEST, matchOf, roundsFor, routeProblem, wayTo } from './rules';
import summary from './summary';
import { bends, g, makeValley, spareValley, type Valley, walk, wrongMarks } from './valley';

const start = (seats = 3, settings: Settings = {}) => play(game, { seats, settings });
type M = Awaited<ReturnType<typeof start>>;
const seed = (i: number) => chance(i.toString(16).padStart(8, '0').repeat(8));

async function round(m: M, keep = 99) {
  const route = m.state.valley.route.slice(0, keep);
  for (const s of [...m.turn]) await m.move(['draw', route], s);
}

function sound(v: Valley, count: number) {
  const wrong = wrongMarks(v);
  expect(routeProblem(v.route, v.route[0], blocked(wrong))).toBe('');
  expect(routeProblem(v.route, v.route[0], blocked(v.marks))).toBe('');
  expect(new Set(v.marks.map((m) => m.kind)).size).toBe(v.marks.length);
  expect(v.marks.some((m) => m.kind === 'pond')).toBe(true);
  expect(new Set(v.mistakes.map((m) => m.how)).size).toBe(count);
  const all = [...v.marks.map((m) => m.at), ...v.mistakes.map((m) => m.now)].filter((c) => c >= 0);
  all.forEach((a, i) => {
    for (const b of all.slice(i + 1)) expect(g.distance(a, b)).toBeGreaterThan(1);
  });
  for (const m of v.mistakes) {
    const real = v.marks.find((x) => x.kind === m.kind)!.at;
    // Mistakes sit where the guide is likely to mention them.
    expect(v.route.some((c) => g.distance(c, real) === 1)).toBe(true);
    const seen = wrong.filter((x) => x.kind === m.kind).map((x) => x.at);
    expect(seen).toEqual(m.how === 'missing' ? [] : m.how === 'moved' ? [m.now] : [real, m.now]);
  }
  const shut = blocked(wrong);
  expect(flood(g, v.route[0], (c) => !shut[c]).length).toBe(g.size - wrong.length - 1);
}

describe('Wrongpond valleys', () => {
  it('makes winding routes with mistakes beside them', () => {
    const spare = JSON.stringify(spareValley(3).route);
    for (let i = 1; i <= 12; i++) {
      const count = 2 + (i % 2);
      const v = makeValley(seed(i), count);
      sound(v, count);
      expect(JSON.stringify(v.route)).not.toBe(spare);
      expect(bends(v.route).length).toBeGreaterThanOrEqual(3);
      expect(v.route.length - 1).toBeGreaterThanOrEqual(12);
    }
    sound(spareValley(2), 2);
    sound(spareValley(3), 3);
  });

  it('makes the same valley from the same seed', () => {
    expect(makeValley(seed(5), 3)).toEqual(makeValley(seed(5), 3));
  });
});

describe('Wrongpond routes', () => {
  const v = spareValley(3);
  const shut = blocked(wrongMarks(v));

  it('refuses broken routes', () => {
    expect(routeProblem('x', 66, shut)).toMatch(/start/);
    expect(routeProblem([66, 58], 66, shut)).toMatch(/longer/);
    expect(routeProblem([66, 50, 51, 52], 66, shut)).toMatch(/unbroken/);
    expect(routeProblem([66, 58, 66, 67], 66, shut)).toMatch(/cross/);
    expect(routeProblem([66, 67, 68, 69], 66, shut)).toMatch(/around/);
    expect(routeProblem([66, 58, 59, 1.5], 66, shut)).toMatch(/unbroken/);
    const long = g.cells.slice(0, LONGEST + 2);
    expect(routeProblem(long, 0, g.fill(false))).toMatch(/at most/);
  });

  it('extends a route around landmarks with few turns', () => {
    const open = g.fill(false);
    expect(wayTo([64], 40, open)).toEqual([56, 48, 40]);
    const way = wayTo([64, 56], 42, open)!;
    expect(bends([64, 56, ...way]).length).toBe(1);
    const around = wayTo([66], 69, shut)!;
    expect(around).not.toContain(68);
    expect(routeProblem([66, ...around], 66, shut)).toBe('');
    expect(wayTo([66], 68, shut)).toBeNull();
    expect(wayTo([66, 58], 66, shut)).toBeNull();
  });

  it('scores how closely routes match', () => {
    expect(matchOf(v.route, v.route)).toBe(BEST);
    expect(matchOf(v.route, [])).toBe(0);
    const near = matchOf(v.route, v.route.slice(0, -1));
    expect(near).toBe(BEST - 1);
    const half = matchOf(v.route, v.route.slice(0, 8));
    expect(half).toBeGreaterThan(2);
    expect(half).toBeLessThan(7);
    expect(matchOf(v.route, [66, 67, 68, 69, 70, 71])).toBeLessThan(2);
    // Wandering on past the finish costs points too.
    expect(matchOf(v.route, [...v.route, 10, 9, 17, 25, 33, 41, 49, 57])).toBeLessThan(BEST - 1);
  });

  it('pays little for cutting straight to the finish', () => {
    let sum = 0;
    for (let i = 1; i <= 8; i++) {
      const w = makeValley(seed(i + 20), 2);
      const end = w.route[w.route.length - 1];
      const cut = [w.route[0], ...wayTo([w.route[0]], end, blocked(wrongMarks(w)))!];
      expect(walk(cut[0], end)).toBeLessThanOrEqual(cut.length - 1);
      sum += matchOf(w.route, cut);
    }
    expect(sum / 8).toBeLessThan(5);
  });
});

describe('Wrongpond', () => {
  it('plays only online and sizes the game to the table', async () => {
    const m = await start(2);
    expect(m.manifest).toMatchObject({ onlineOnly: true, hasBot: false });
    expect([roundsFor(2, 'full'), roundsFor(6, 'full'), roundsFor(6, 'short')]).toEqual([4, 6, 2]);
    expect(m.state.total).toBe(4);
    const hard = await start(3, { mistakes: '3', length: 'short' });
    expect(hard.state.total).toBe(2);
    expect(hard.state.valley.mistakes.length).toBe(3);
  });

  it('shows the route to the guide alone', async () => {
    const m = await start();
    const guide = m.state.first;
    const [a, b] = m.turn;
    expect(m.turn).not.toContain(guide);
    const lead = await m.view(guide);
    expect(lead.route).toEqual(m.state.valley.route);
    expect(lead.marks).toEqual(m.state.valley.marks);
    await m.refused(['draw', m.state.valley.route], guide);
    await m.refused(['draw', [lead.start]], a);
    await m.move(['draw', m.state.valley.route], a);
    expect((await m.view(a)).mine).toEqual(m.state.valley.route);
    for (const s of [b, null]) {
      const seen = await m.view(s);
      expect(seen.route).toBeNull();
      expect(seen.mine).toBeNull();
      expect(seen.marks).toEqual(wrongMarks(m.state.valley));
      expect(seen.ready[a]).toBe(true);
      expect(seen.rounds).toEqual([]);
    }
    expect((await m.view(guide)).mine).toBeNull();
  });

  it('passes the lead around and wins together', async () => {
    const m = await start();
    const first = m.state.first;
    await round(m);
    expect((await m.view(null)).guide).toBe((first + 1) % 3);
    expect((await m.summary(summary))?.note).toBe('Round 2 of 3 · 10 of 21 points');
    await round(m);
    await round(m);
    expect(m.result).toEqual({
      winners: [0, 1, 2],
      label: 'Found the way with 30 points',
      coop: 'won',
    });
  });

  it('loses together when routes go astray', async () => {
    const m = await start(2, { length: 'short' });
    await round(m, 4);
    await round(m, 4);
    expect(m.result?.coop).toBe('lost');
    expect(m.result?.label).toMatch(/Lost in the valley with \d+ of 14 points/);
  });

  it('carries on without absent players', async () => {
    const m = await start(4, { length: 'short' });
    const guide = m.state.first;
    await m.move(['draw', m.state.valley.route], m.turn[0]);
    await m.carryOn(guide);
    expect(m.state.rounds[0].points).toBe(BEST);
    await m.carryOn((guide + 1) % 4);
    expect(m.state.rounds[1].points).toBe(0);
    expect(m.result?.coop).toBe('lost');
  });
});

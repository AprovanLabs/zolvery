import { describe, expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { type Choice, choose } from './bot';
import { game } from './game';
import { type Box, groundOf, H, PATH, STEPS, spot, tagAt, W } from './layout';
import {
  above,
  advance,
  call,
  DEADLINE,
  FINISH,
  type Finished,
  mustCall,
  OFFERS,
  open,
  order,
  outcome,
  over,
  payout,
  rowOf,
  STONES,
  type State,
  scores,
  slide,
  start,
  worthAt,
} from './rules';
import summary from './summary';

const rng = () => chance('ab'.repeat(32));

function round(seats: number, at: number[], up = [0, 0, 0, 0], rounds = 2): State {
  return { ...start(seats, rng(), rounds), at, up };
}

describe('cairn call', () => {
  it('starts with two stacks and three different stones on offer', async () => {
    const m = await play(game, { seats: 3 });
    const s = m.state;
    expect(s.at.slice().sort()).toEqual([0, 0, 1, 1]);
    expect(s.up.slice().sort()).toEqual([0, 0, 1, 1]);
    for (const offer of [s.offer, s.next]) {
      expect(new Set(offer.map((o) => o[0])).size).toBe(OFFERS);
      for (const [, d] of offer) expect([1, 2, 3]).toContain(d);
    }
    const said = await m.summary(summary);
    expect(said).toMatchObject({ scores: [0, 0, 0], unit: 'points', note: 'Round 1 of 2' });
    expect(said!.board!.cells[10]?.piece).toEqual({ tone: 'dark', label: '2' });
    await m.move(['slide', 1]);
    expect(m.state.offer).toEqual(s.next);
    expect(m.turn).toEqual([1]);
  });

  it('carries the stones above and stacks onto those it lands on', () => {
    const t = { at: [2, 2, 2, 5], up: [0, 1, 2, 0] };
    expect(above(t, 1)).toEqual([2]);
    expect(slide(t, 1, 3)).toBe(5);
    expect(t).toEqual({ at: [2, 5, 5, 5], up: [0, 1, 2, 0] });
    expect(order(t)).toEqual([2, 1, 3, 0]);
    expect(slide(t, 3, 20)).toBe(FINISH);
    expect(t.up).toEqual([0, 1, 2, 0]);
  });

  it('values early calls more and pays half for second', () => {
    expect([1, 4, 5, 9, 10, 13].map(worthAt)).toEqual([10, 10, 8, 8, 6, 6]);
    expect([0, 1, 2, 3].map((p) => payout(p, 8))).toEqual([8, 4, 0, 0]);
  });

  it('calls once per round without using the turn', async () => {
    const m = await play(game);
    await m.move(['call', 2]);
    expect(m.turn).toEqual([0]);
    expect(m.state.calls[0]).toEqual({ stone: 2, worth: 10 });
    expect(await m.refused(['call', 1])).toMatch(/already made/);
    await m.move(['slide', 0]);
    expect(await m.refused(['call', 2])).toMatch(/taken/);
  });

  it('lets a second player join for less at bigger tables', () => {
    const s = round(4, [6, 3, 2, 1]);
    call(s, 0);
    s.turn = 1;
    call(s, 0);
    expect(s.calls.slice(0, 2)).toEqual([
      { stone: 0, worth: 8 },
      { stone: 0, worth: 6 },
    ]);
    s.turn = 2;
    expect(() => call(s, 0)).toThrow(/taken/);
  });

  it('requires a call once the leader reaches the top row', () => {
    const s = round(2, [DEADLINE, 3, 2, 1]);
    expect(mustCall(s)).toBe(true);
    expect(() => advance(s, 0, rng())).toThrow(/call first/);
    call(s, 0);
    expect(mustCall(s)).toBe(false);
    advance(s, 0, rng());
  });

  it('refuses bad moves', async () => {
    const m = await play(game);
    for (const bad of [null, -1, 4, 1.5, '1'])
      expect(await m.refused(['call', bad])).toMatch(/Choose a stone/);
    for (const bad of [null, -1, OFFERS, '0'])
      expect(await m.refused(['slide', bad])).toMatch(/Choose one/);
  });

  it('scores the finish and passes the first move along', () => {
    const s = round(2, [12, 12, 11, 3], [0, 1, 0, 0]);
    s.calls = [
      { stone: 0, worth: 10 },
      { stone: 1, worth: 8 },
    ];
    s.offer = [
      [0, 3],
      [2, 1],
      [3, 1],
    ];
    const next = advance(s, 0, rng());
    expect(next.done[0].points).toEqual([5, 8]);
    expect(scores(next)).toEqual([5, 8]);
    expect(next.turn).toBe(1);
    expect(next.calls).toEqual([null, null]);
    expect(outcome(next)).toBeNull();
  });

  it('breaks ties by winning calls, then the last round', () => {
    const r = (a: number, b: number, points: number[]): Finished => ({
      at: [14, 10, 5, 1],
      up: [0, 0, 0, 0],
      calls: [
        { stone: a, worth: 8 },
        { stone: b, worth: 8 },
      ],
      points,
    });
    const end = (...done: Finished[]) => outcome({ ...start(2, rng()), done })!.winners;
    expect(end(r(0, 1, [8, 4]), r(2, 3, [0, 0]))).toEqual([0]);
    expect(end(r(0, 1, [6, 5]), r(2, 1, [0, 1]))).toEqual([0]);
    expect(end(r(0, 2, [8, 0]), r(2, 0, [0, 8]))).toEqual([1]);
    expect(end(r(1, 1, [4, 4]), r(2, 3, [0, 0]))).toEqual([0, 1]);
  });
});

const inside = (a: Box) => a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H;
const apart = (a: Box, b: Box) =>
  a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

describe('cairn call layout', () => {
  it('keeps every stone apart and on the board, however high they stack', () => {
    const boxes: Box[] = STEPS.flatMap((s) => Array.from({ length: STONES }, (_, l) => spot(s, l)));
    boxes.forEach((a, i) => {
      expect(inside(a)).toBe(true);
      expect(boxes.slice(i + 1).every((b) => apart(a, b))).toBe(true);
    });
  });

  it('keeps stacks and their tag clear of the path above', () => {
    for (const s of STEPS) {
      const ceiling = rowOf(s) < rowOf(FINISH) ? groundOf(rowOf(s) + 1) + PATH : 0;
      expect(spot(s, STONES - 1).y).toBeGreaterThanOrEqual(ceiling);
      for (let l = 1; l < STONES; l++) {
        const tag = tagAt(s, l)!;
        expect(inside(tag)).toBe(true);
        expect(tag.y).toBeGreaterThanOrEqual(ceiling);
        for (let k = 0; k <= l; k++) expect(apart(tag, spot(s, k))).toBe(true);
      }
    }
  });
});

type Player = (s: State, r: Random) => Choice;
const bot =
  (level: Strength): Player =>
  (s, r) =>
    choose(s, level, r);

function share(a: Player, b: Player, games: number) {
  const r = chance('cd'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    let s = start(2, r, 1);
    const me = g % 2;
    while (!over(s)) {
      const [kind, i] = (s.turn === me ? a : b)(s, r);
      if (kind === 'call') call(s, i);
      else s = advance(s, i, r);
    }
    const w = outcome(s)!.winners;
    if (w.includes(me)) won += 1 / w.length;
  }
  return won / games;
}

describe('cairn call bot', () => {
  it('finishes at every table size', async () => {
    const levels: Strength[] = ['hard', 'medium', 'easy'];
    for (const seats of [2, 3, 4]) {
      const m = await play(game, { seats, settings: { rounds: seats === 3 ? '2' : '1' } });
      await m.autoplay(levels[seats - 2]);
      expect(over(m.state)).toBe(true);
      expect(m.state.done).toHaveLength(seats === 3 ? 2 : 1);
      for (const d of m.state.done) expect(d.calls.every(Boolean)).toBe(true);
      const said = await m.summary(summary);
      expect(said).toMatchObject({ scores: scores(m.state), unit: 'points' });
      expect(said!.note).toBeUndefined();
      expect(said!.board!.cells[4]?.piece).toBeDefined();
    }
  });

  it('finishes the round with its own stone', () => {
    const s = round(2, [12, 11, 5, 3]);
    s.calls = [
      { stone: 0, worth: 8 },
      { stone: 1, worth: 8 },
    ];
    s.offer = [
      [0, 2],
      [1, 3],
      [2, 1],
    ];
    for (const level of ['medium', 'hard'] as const)
      expect(choose(s, level, rng())).toEqual(['slide', 0]);
  });

  it('calls a runaway leader', () => {
    const s = round(2, [11, 2, 3, 1]);
    s.calls[1] = { stone: 2, worth: 10 };
    expect(choose(s, 'medium', rng())).toEqual(['call', 0]);
  });

  it('beats careless play', () => {
    const careless: Player = (s, r) =>
      !s.calls[s.turn] && (mustCall(s) || r.next() < 0.3)
        ? ['call', r.pick(open(s))]
        : ['slide', r.int(0, OFFERS - 1)];
    expect(share(bot('easy'), careless, 60)).toBeGreaterThan(0.65);
    expect(share(bot('medium'), bot('easy'), 12)).toBeGreaterThan(0.55);
  });
});

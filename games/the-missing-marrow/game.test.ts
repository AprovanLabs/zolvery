import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import { bit, holder, maybe, notesOf, pairs } from './notes';
import { pick, readPlan } from './plan';
import {
  ask,
  GUESS,
  guess,
  NONE,
  outcome,
  pathOf,
  RING,
  ROUNDS,
  reachable,
  type State,
  see,
  start,
  steps,
  UNSEEN,
} from './rules';
import summary from './summary';

const random = () => chance('ab'.repeat(32));

/** Three players at stall 0. Cards 0 and 8 are hidden, and the rest go round the table. */
function dealt(): State {
  const s = start(3, random());
  let i = 0;
  s.owner = s.owner.map((_, c) => (c === 0 || c === RING ? 3 : i++ % 3));
  s.at = [0, 0, 0];
  return s;
}
const held = (s: State, seat: number, villager = false) =>
  s.owner.findIndex((o, c) => o === seat && c >= RING === villager);
const near = (s: State, seat: number) => reachable(0).find((c) => s.owner[c] === seat)!;

describe('the missing marrow', () => {
  it('hides one stall and one villager and deals even hands', () => {
    for (const n of [3, 4, 5, 6]) {
      const s = start(n, random());
      const hidden = s.owner.flatMap((o, c) => (o === n ? [c] : []));
      expect(hidden).toHaveLength(2);
      expect(hidden[0]).toBeLessThan(RING);
      expect(hidden[1]).toBeGreaterThanOrEqual(RING);
      const v = see(s, 0);
      for (let p = 0; p < n; p++) expect(s.owner.filter((o) => o === p)).toHaveLength(v.hand);
      expect(new Set(s.at).size).toBe(n);
    }
  });

  it('walks the short way around the green', () => {
    expect(steps(0, 7)).toBe(-1);
    expect(pathOf(1, 7)).toEqual([1, 0, 7]);
    expect(reachable(0)).toEqual([6, 7, 0, 1, 2]);
  });

  it('shows a matching card only to the two players involved', () => {
    const s = dealt();
    const stall = near(s, 1);
    const who = held(s, 2, true);
    ask(s, 0, [stall, who, 1], random());
    expect(s.at[0]).toBe(stall);
    expect(s.turn).toBe(1);
    expect(see(s, 0).log[0]).toMatchObject({ who, shown: stall });
    expect(see(s, 1).log[0]).toMatchObject({ who, shown: stall });
    expect(see(s, 2).log[0]).toMatchObject({ stall, who: UNSEEN, shown: UNSEEN });
    expect(see(s, null).known.every((o) => o === -1)).toBe(true);
    expect(holder(notesOf(see(s, 0), 0), stall)).toBe(1);
  });

  it('gives a second question after a miss', () => {
    const s = dealt();
    const who = held(s, 2, true);
    ask(s, 0, [0, who, 1], random());
    expect([s.turn, s.again]).toEqual([0, true]);
    expect(see(s, 2).log[0].shown).toBe(NONE);
    expect(() => ask(s, 0, [1, who, 1], random())).toThrow(/second question/);
    const k = notesOf(see(s, 0), 0);
    expect(k.can[0] & bit(1)).toBe(0);
    expect(k.can[who] & bit(1)).toBe(0);
    expect(notesOf(see(s, 2), 2).can[0] & bit(1)).toBe(0);
    expect(readPlan(see(s, 0), k, null)).toEqual({ solve: false, stall: 0, who });
    ask(s, 0, [0, RING, 1], random());
    expect([s.turn, s.again]).toEqual([1, false]);
    // Neither rival holds stall 0, so it is the hidden one.
    ask(s, 1, [0, RING, 2], random());
    expect(holder(notesOf(see(s, 0), 0), 0)).toBe(3);
    expect(maybe(notesOf(see(s, 0), 0), near(s, 2))).toBe(false);
  });

  it('shows the same card again when the player holds both', () => {
    const s = dealt();
    const stall = near(s, 1);
    const who = held(s, 1, true);
    ask(s, 0, [stall, who, 1], random());
    const first = s.log[0].shown;
    expect([stall, who]).toContain(first);
    s.turn = 0;
    ask(s, 0, [stall, who, 1], chance('cd'.repeat(32)));
    expect(s.log[1].shown).toBe(first);
  });

  it('sits out two turns after a wrong guess and wins with a right one', () => {
    const s = dealt();
    guess(s, 0, [0, 9]);
    expect(s.rest[0]).toBe(2);
    expect(see(s, 2).log[0]).toMatchObject({ to: GUESS, who: 9 });
    const k = notesOf(see(s, 2), 2);
    expect(pairs(k).some(([a, b]) => a === 0 && b === 9)).toBe(false);
    expect(pick(k, { solve: true, stall: 0, who: -1 }, 9)).toEqual({
      solve: true,
      stall: -1,
      who: 9,
    });
    const order: number[] = [];
    while (s.turn !== 0) {
      order.push(s.turn);
      const other = s.turn === 1 ? 2 : 1;
      ask(s, s.turn, [0, held(s, other, true), other], random());
    }
    expect(order).toEqual([1, 2, 1, 2, 1, 2]);
    guess(s, 0, [0, RING]);
    expect(outcome(s)?.winners).toEqual([0]);
    expect(see(s, null).known).toEqual(s.owner);
  });

  it('ends with a last guess for everyone', () => {
    const s = dealt();
    s.round = ROUNDS - 2;
    s.turn = 2;
    guess(s, 2, [1, 9]);
    expect(s.round).toBe(ROUNDS - 1);
    expect(() => ask(s, 0, [0, 9, 1], random())).toThrow(/guess/);
    expect(choose(see(s, 0), 0, 'easy', random())[0]).toBe('guess');
    for (const p of [0, 1, 2]) guess(s, p, [1, 9]);
    expect(outcome(s)?.winners).toEqual([]);
  });

  it('refuses bad moves and plays through the engine', async () => {
    const m = await play(game, { seats: 3 });
    const at = m.state.at[0];
    expect(m.manifest.shared).toBe(false);
    expect(await m.refused(['ask', [(at + 4) % RING, RING, 1]])).toMatch(/two away/);
    expect(await m.refused(['ask', [at, RING, 0]])).toMatch(/another player/);
    expect(await m.refused(['ask', [at, 3, 1]])).toMatch(/villager/);
    expect(await m.refused(['guess', 'x'])).toMatch(/stall/);
    expect((await m.summary(summary))?.note).toBe(`Round 1 of ${ROUNDS}`);
    await m.move((await m.bot(0, 'hard'))!);
    const owner = m.state.owner;
    await m.move(['guess', [owner.indexOf(3), owner.lastIndexOf(3)]]);
    expect(m.result?.winners).toHaveLength(1);
  });
});

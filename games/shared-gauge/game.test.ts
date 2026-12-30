import { describe, expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose, odds } from './bot';
import { game } from './game';
import {
  ask,
  canAsk,
  claim,
  current,
  give,
  handsFor,
  heldBack,
  type Role,
  remaining,
  setup,
  sum,
  tableFor,
  turn,
  view,
} from './rules';

// Seat 0 keeps and asks first. Seat 3 is the Thief.
const DEAL = [
  [1, 0, -1],
  [2, 1, -1],
  [1, -1, -2],
  [0, -2, -2],
];
const ROLES: Role[] = ['keeper', 'keeper', 'keeper', 'thief'];
const fixed = {
  ...game,
  setup: (ctx: any) => {
    const s = game.setup(ctx);
    s.roles = ROLES;
    s.asker = 0;
    s.deals = [DEAL, DEAL, DEAL];
    s.rounds[0].hands = DEAL;
    return s;
  },
};
const start = () => play(fixed as typeof game, { seats: 4 });
type M = Awaited<ReturnType<typeof start>>;

async function claims(m: M, lie?: number) {
  for (const i of [...m.turn])
    await m.move(['claim', i === 3 && lie !== undefined ? lie : sum(DEAL[i])], i);
}
async function draw(m: M, from: number, card: number) {
  await m.move(['ask', from]);
  await m.move(['give', card]);
}
/** A round that leaves the gauge where it was and ends with seat 0 asking. */
async function level(m: M) {
  await draw(m, 1, 1);
  await draw(m, 2, -1);
  await draw(m, 1, -1);
  await draw(m, 0, 1);
}

describe('shared gauge', () => {
  it('deals one hand of each total every round', async () => {
    for (const n of [4, 5, 6]) {
      const t = tableFor(n);
      for (const total of t.totals)
        for (const h of handsFor(total)) {
          expect(sum(h)).toBe(total);
          expect(Math.min(...h)).toBeGreaterThan(-t.start);
          expect(Math.max(...h)).toBeLessThan(t.top - t.start);
        }
      const m = await play(game, { seats: n });
      expect(m.state.roles.filter((r) => r === 'thief')).toHaveLength(t.thieves);
      expect(m.state.gauge).toBe(t.start);
      for (const d of m.state.deals) expect(d.map(sum).sort((a, b) => a - b)).toEqual(t.totals);
      expect(m.turn).toHaveLength(n);
    }
  });

  it('hides roles, hands, and claims', async () => {
    const m = await start();
    expect(m.manifest.serverHosted).toBe(true);
    expect(m.manifest.shared).toBe(false);
    await m.move(['claim', 0], 0);
    expect(await m.refused(['claim', 1], 1)).toMatch(/totals in play/);
    const other = await m.view(1);
    expect(other.roles).toEqual([null, 'keeper', null, null]);
    expect(other.ready).toEqual([true, false, false, false]);
    expect(other.mine).toBe(null);
    expect(other.rounds[0].claims).toEqual([null, null, null, null]);
    expect(other.rounds[0].hands).toEqual([null, DEAL[1], null, null]);
    expect('deals' in other).toBe(false);
    expect((await m.view(0)).mine).toBe(0);
    const watcher = await m.view(null);
    expect(watcher.roles.every((r) => r === null)).toBe(true);
    expect(watcher.rounds[0].hands.every((h) => h === null)).toBe(true);

    const five = await play(game, { seats: 5 });
    const thief = five.state.roles.indexOf('thief');
    expect((await five.view(thief)).roles.filter((r) => r)).toEqual(['thief']);
  });

  it('passes the turn to whoever gave a card', async () => {
    const m = await start();
    expect(await m.refused(['ask', 1], 0)).toMatch(/not time/);
    await claims(m, 2);
    expect((await m.view(2)).rounds[0].claims).toEqual([0, 2, -2, 2]);
    expect(await m.refused(['ask', 0])).toMatch(/another player/);
    expect(await m.refused(['ask', 7])).toMatch(/Choose a player/);
    await m.move(['ask', 1]);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['give', 3])).toMatch(/hold that card/);
    await m.move(['give', 2]);
    expect(m.state.gauge).toBe(6);
    expect(m.turn).toEqual([1]);
    await draw(m, 0, -1);
    await draw(m, 1, 1);
    await draw(m, 2, 1);
    expect(m.state.gauge).toBe(7);
    expect(m.state.rounds).toHaveLength(2);
    expect(m.state.phase).toBe('claim');
    expect(m.state.asker).toBe(2);
    // Only those who gave a card show their hands.
    expect((await m.view(null)).rounds[0].hands).toEqual([DEAL[0], DEAL[1], DEAL[2], null]);
  });

  it('takes at most two cards from one player', async () => {
    const m = await play(game, { seats: 5 });
    const hands = current(m.state).hands as number[][];
    for (const i of [...m.turn]) await m.move(['claim', sum(hands[i])], i);
    const a = m.state.asker;
    const b = (a + 1) % 5;
    const c = (a + 2) % 5;
    const mid = (i: number) => hands[i].slice().sort((x, y) => Math.abs(x) - Math.abs(y));
    await draw(m, b, mid(b)[0]);
    await draw(m, a, mid(a)[0]);
    await draw(m, b, mid(b)[1]);
    await draw(m, c, mid(c)[0]);
    expect(canAsk(current(m.state), c, b)).toBe(false);
    expect(await m.refused(['ask', b])).toMatch(/two cards/);
    expect(remaining([1, 1, 0], [1])).toEqual([1, 0]);
    expect(remaining([1, 0], [2])).toBe(null);
    expect(heldBack([2, 1, 0], [2, 1])).toBe(false);
    expect(heldBack([2, 1, 0], [1])).toBe(true);
  });

  it('gives the win to every Keeper when the gauge fills', async () => {
    const m = await start();
    await claims(m);
    await draw(m, 1, 2);
    await draw(m, 2, 1);
    await draw(m, 1, 1);
    await draw(m, 0, 1);
    await claims(m);
    await draw(m, 1, 2);
    await draw(m, 2, 1);
    expect(m.state.gauge).toBe(12);
    expect(m.result).toEqual({ winners: [0, 1, 2], label: 'The Keepers win' });
    expect((await m.entries()).map((e) => e.seat)).toEqual([0, 1, 2]);
    const seen = await m.view(null);
    expect(seen.roles).toEqual(ROLES);
    expect(seen.rounds[1].hands).toEqual(DEAL);
  });

  it('gives the win to the Thief when the gauge empties', async () => {
    const m = await start();
    await claims(m);
    await draw(m, 3, -2);
    await draw(m, 2, -2);
    expect(m.state.gauge).toBe(0);
    expect(m.result).toEqual({ winners: [3], label: 'The Thief wins' });
  });

  it('gives the win to the Thief when the rounds run out', async () => {
    const m = await start();
    for (let k = 0; k < 3; k++) {
      await claims(m);
      await level(m);
    }
    expect(m.state.gauge).toBe(4);
    expect(m.result).toEqual({ winners: [3], label: 'The Thief wins' });
  });
});

describe('shared gauge bots', () => {
  it('claim and give honestly as Keepers', async () => {
    const m = await start();
    expect(await m.bot(1)).toEqual(['claim', 2]);
    await claims(m);
    expect(await m.bot(0, 'hard')).toEqual(['ask', 1]);
    await m.move(['ask', 1]);
    expect(await m.bot(1)).toEqual(['give', 2]);
  });

  it('distrust a player who repeats their own claim', async () => {
    const m = await start();
    await claims(m, 0);
    const p = odds(await m.view(0), 'hard');
    expect(p[3]).toBeGreaterThan(0.9);
    expect(p[0]).toBe(0);
  });

  it('remember a liar from an earlier round', async () => {
    const m = await start();
    await claims(m, 2);
    await draw(m, 3, 0);
    await draw(m, 1, 2);
    await draw(m, 2, 1);
    await draw(m, 0, 1);
    await claims(m);
    expect(odds(await m.view(0), 'hard')[3]).toBeGreaterThan(0.9);
  });

  it('win far more often by reading the table than by guessing', () => {
    const random = chance('ab'.repeat(32));
    const moves = { claim, ask, give };
    const wins = (guess: boolean) => {
      let won = 0;
      for (let g = 0; g < 12; g++) {
        const s = setup(5, chance(g.toString(16).padStart(64, '1')));
        while (!s.winner) {
          const i = turn(s)[0];
          let [what, arg] = choose(view(s, i), i, 'hard', random);
          if (guess && what === 'ask' && s.roles[i] === 'keeper')
            arg = random.pick([0, 1, 2, 3, 4].filter((j) => canAsk(current(s), i, j)));
          moves[what](s, i, arg);
        }
        if (s.winner === 'keeper') won++;
      }
      return won;
    };
    expect(wins(false)).toBeGreaterThan(wins(true) + 2);
  });

  it.each([
    [4, 'easy'],
    [5, 'medium'],
    [6, 'hard'],
  ])('finish a game of %i on %s', async (n, level) => {
    const m = await play(game, { seats: n as number, seed: `bots${n}` });
    await m.autoplay(level as Strength, 200);
    expect(m.result).not.toBe(null);
  });
});

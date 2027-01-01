import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { courseMap, type Fork, forkCourse, stopsOf, walks } from './forks';
import { game } from './game';
import summary from './summary';
import {
  advance,
  balance,
  type Choice,
  choices,
  FORKS,
  INN,
  LIMIT,
  MUD,
  makeValley,
  opening,
  type Sides,
  type Valley,
  valleyOf,
  winnerOf,
} from './valley';

// Long way 1-8 with inns on 2 and 6, short way 9-13 with mud on 10 and 12, then fork 14.
const FORK: Fork = {
  long: { length: 8, marks: [1, 5] },
  short: { length: 5, marks: [1, 3] },
  shape: [50, 50, 50, 50],
};
const COURSE = [FORK, FORK, FORK];
const V = valleyOf(COURSE);

async function arranged(sides: Sides, roll: number) {
  const m = await play(game, { seats: sides.length });
  Object.assign(m.state, { forks: COURSE, sides, turn: 0, dice: [roll], passed: [], last: null });
  m.match.turn = [0];
  return m;
}
const go = (from: number, to: number): ['move', { from: number; to: number }] => [
  'move',
  { from, to },
];

describe('forkfoot', () => {
  it('opens with a roll and refuses bad moves', async () => {
    const m = await play(game);
    expect(m.state.dice).toHaveLength(1);
    expect(m.state.forks).toHaveLength(FORKS);
    expect(await m.refused(['roll'])).toMatch(/Play the dice/);
    expect(await m.refused(['move', null])).toMatch(/Pick a traveler/);
    expect(await m.refused(go(0, 99))).toMatch(/can't reach/);
    expect(await m.refused(go(3, 4))).toMatch(/can't reach/);
    const s = await m.summary(summary);
    expect(s?.scores).toEqual([0, 0]);
    expect(s?.board?.rows).toBeLessThanOrEqual(20);
  });

  it('offers both ways at a fork and passes the turn', async () => {
    expect(choices(V, opening(2), 0, 1).map((c) => [c.to, c.way])).toEqual([
      [1, 1],
      [9, 2],
    ]);
    const m = await arranged(opening(2), 1);
    await m.move(go(0, 9));
    expect(m.state.sides[0]).toEqual([9, 0]);
    expect(m.state.turn).toBe(1);
  });

  it('rolls again after an inn', async () => {
    const m = await arranged(opening(2), 2);
    await m.move(go(0, 2));
    expect(m.state.turn).toBe(0);
    expect(m.state.dice).toHaveLength(1);
  });

  it('keeps travelers out of mud', async () => {
    const m = await arranged(opening(2), 2);
    expect(await m.refused(go(0, 10))).toMatch(/mud/);
    expect(
      choices(
        V,
        [
          [9, V.end],
          [0, 0],
        ],
        0,
        1,
      ),
    ).toEqual([]);
  });

  it('sends a rival back to the start', async () => {
    const m = await arranged(
      [
        [0, 0],
        [3, 0],
      ],
      3,
    );
    await m.move(go(0, 3));
    expect(m.state.sides).toEqual([
      [3, 0],
      [0, 0],
    ]);
    expect(m.state.last?.hit).toBe(1);
  });

  it('never lands on its own traveler', async () => {
    const m = await arranged(
      [
        [0, 3],
        [0, 0],
      ],
      3,
    );
    expect(await m.refused(go(0, 3))).toMatch(/other traveler/);
  });

  it('walks on past the next fork', async () => {
    expect(walks(V, 13, 2)).toEqual([
      [14, 15],
      [14, 23],
    ]);
    expect(walks(V, 0, 6).filter((p) => p.at(-1) === 14)).toHaveLength(1);
  });

  it('wins when both travelers reach the top', async () => {
    const m = await arranged(
      [
        [V.end - 1, V.end],
        [0, 0],
      ],
      6,
    );
    expect(await m.bot(0, 'hard')).toEqual(go(V.end - 1, V.end));
    expect(await m.bot(0, 'medium')).toEqual(go(V.end - 1, V.end));
    await m.move(go(V.end - 1, V.end));
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
  });

  it('stops at the move limit', async () => {
    const m = await arranged(
      [
        [0, 0],
        [20, 0],
      ],
      1,
    );
    m.state.moves = LIMIT - 1;
    await m.move(go(0, 1));
    expect(m.result).toEqual({ winners: [1] });
  });

  it('finishes games for two and four', async () => {
    for (const seats of [2, 4]) {
      const m = await play(game, { seats });
      expect(m.state.sides).toHaveLength(seats);
      await m.autoplay('medium');
      expect(m.result?.winners).toHaveLength(1);
    }
  });
});

describe('valleys', () => {
  const random = chance('ab'.repeat(32));
  const valleys = Array.from({ length: 40 }, () => valleyOf(makeValley(random)));

  it('keeps both ways of every fork worth taking', () => {
    for (const v of valleys)
      v.forks.forEach((f, k) => {
        expect(f.long.length - f.short.length).toBeGreaterThanOrEqual(2);
        expect(stopsOf(v, v.forks, k, false).filter((s) => v.kind[s] === INN)).toHaveLength(2);
        expect(stopsOf(v, v.forks, k, true).filter((s) => v.kind[s] === MUD)).toHaveLength(2);
        const { edge, wins } = balance(valleyOf(v.forks.slice(k)));
        expect(Math.abs(edge)).toBeLessThan(0.4);
        expect(wins).toBeGreaterThanOrEqual(2);
        expect(wins).toBeLessThanOrEqual(4);
      });
  });

  it('draws stops apart and inside the board', () => {
    for (const v of valleys) {
      const map = courseMap(v.forks);
      expect(map.height).toBeLessThan(10.5);
      map.at.forEach(([x, y], i) => {
        expect(Math.min(x, y, map.width - x, map.height - y)).toBeGreaterThan(0.4);
        for (const [a, b] of map.at.slice(i + 1))
          expect(Math.hypot(a - x, b - y)).toBeGreaterThan(0.75);
      });
      for (const w of map.ways) expect(w.legs).toHaveLength(w.stops.length - 1);
    }
  });

  it('falls back when no marks fit', () => {
    const made = forkCourse(random, {
      count: 2,
      lengths: [[3, 2]],
      marks: [3, 2],
      fallback: FORK,
    });
    expect(made).toEqual([FORK, FORK]);
  });

  type Policy = (v: Valley, s: Sides, seat: number, roll: number) => Choice;
  const bot: Policy = (v, s, seat, roll) => choose(v, s, seat, roll, 'medium', random);
  const always =
    (way: number): Policy =>
    (v, s, seat, roll) => {
      const best = bot(v, s, seat, roll);
      if (!best.way || best.way === way) return best;
      return choices(v, s, seat, roll).find((c) => c.who === best.who && c.way === way) ?? best;
    };
  const share = (a: Policy, b: Policy, games = 300) => {
    let won = 0;
    for (let g = 0; g < games; g++) {
      const v = valleys[g % valleys.length];
      const s = opening(2);
      const mine = g % 2;
      for (let turn = 0, n = 0; n < 400; n++) {
        const roll = random.die();
        if (choices(v, s, turn, roll).length) {
          const c = (turn === mine ? a : b)(v, s, turn, roll);
          advance(v, s, turn, c);
          if (winnerOf(v, s) >= 0) {
            if (turn === mine) won++;
            break;
          }
          if (v.kind[c.to] === INN) continue;
        }
        turn = 1 - turn;
      }
    }
    return won / games;
  };

  it('rewards choosing a way over always taking the same one', () => {
    const even = share(always(1), always(2));
    expect(even).toBeGreaterThan(0.35);
    expect(even).toBeLessThan(0.65);
    expect(share(bot, always(1))).toBeGreaterThan(0.54);
    expect(share(bot, always(2))).toBeGreaterThan(0.54);
    expect(
      share(bot, (v, s, seat, roll) => random.pick(choices(v, s, seat, roll)), 100),
    ).toBeGreaterThan(0.7);
  });
});

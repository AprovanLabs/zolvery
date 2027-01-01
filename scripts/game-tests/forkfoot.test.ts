import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/forkfoot/bot';
import { courseMap, stopsOf } from '../../games/forkfoot/forks';
import {
  advance,
  balance,
  type Choice,
  choices,
  INN,
  MUD,
  makeValley,
  opening,
  type Sides,
  type Valley,
  valleyOf,
  winnerOf,
} from '../../games/forkfoot/valley';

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

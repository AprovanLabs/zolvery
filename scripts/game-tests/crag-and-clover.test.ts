import { expect, it } from 'vitest';
import { type LandShape, territoryGraph } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose, type Level, STYLE, type Style } from '../../games/crag-and-clover/bot';
import { HILL, type Land, makeLand } from '../../games/crag-and-clover/land';
import {
  claim,
  groundOf,
  outcome,
  over,
  type State,
  start,
} from '../../games/crag-and-clover/rules';

const random = chance('c7'.repeat(32));
const lands: Land[] = Array.from({ length: 40 }, () => makeLand(random));

type Player = (s: State) => number;
const bot =
  (level: Partial<Level>, style: Partial<Style> = {}): Player =>
  (s) =>
    choose(
      s,
      'hard',
      random,
      { ...STYLE, ...style },
      { nodes: 300, depth: 12, width: 10, noise: 0.5, ...level },
    );

function winner(land: Land, players: Player[], seen?: (s: State, at: number) => void) {
  const s = start(land);
  while (!over(s)) {
    const at = players[s.turn](s);
    seen?.(s, at);
    claim(s, s.turn, at);
  }
  return outcome(s)!.winners[0];
}

/** The share of games `a` wins against `b`, each map played from both seats. */
function share(a: Player, b: Player, maps = lands.length) {
  let won = 0;
  for (const land of lands.slice(0, maps)) {
    if (winner(land, [a, b]) === 0) won++;
    if (winner(land, [b, a]) === 1) won++;
  }
  return won / (2 * maps);
}

it('makes a fair map of every shape', () => {
  for (const shape of ['mainland', 'isthmus', 'ring'] as LandShape[])
    for (let k = 0; k < 15; k++) {
      const { map, height, owner } = makeLand(random, shape);
      const sym = territoryGraph(map).symmetry!;
      expect(map.shape).toBe(shape);
      expect(map.borders.some((b) => b.kind !== 'open')).toBe(false);
      const a = owner.indexOf(0);
      expect(sym.half).toContain(a);
      expect(owner[sym.twin(a)]).toBe(1);
      expect(height[a]).toBe(HILL);
    }
});

it('rewards looking further ahead', () => {
  expect(share(bot({ nodes: 600 }), bot({ nodes: 1, depth: 1 }), 20)).toBeGreaterThan(0.8);
  const easy: Player = (s) => choose(s, 'easy', random);
  const medium: Player = (s) => choose(s, 'medium', random);
  expect(share(medium, easy, 20)).toBeGreaterThan(0.65);
});

it('favors neither seat much', () => {
  const p = bot({ nodes: 150, depth: 3, noise: 2 });
  let first = 0;
  for (let k = 0; k < 4; k++) for (const land of lands) if (winner(land, [p, p]) === 0) first++;
  const rate = first / (4 * lands.length);
  expect(rate).toBeGreaterThan(0.35);
  expect(rate).toBeLessThan(0.65);
});

it('keeps different plans in the running', () => {
  const even = bot({ nodes: 300 });
  const leaps = (p: Player) => {
    let n = 0;
    for (const land of lands.slice(0, 10))
      winner(land, [p, p], (s, at) => {
        if (!groundOf(s).near[at].some((j) => s.owner[j] === s.turn)) n++;
      });
    return n;
  };
  const roam = bot({ nodes: 300 }, { leap: 1 });
  const hold = bot({ nodes: 300 }, { leap: -0.7 });
  expect(leaps(roam)).toBeGreaterThan(leaps(hold) * 1.3);
  for (const plan of [roam, hold, bot({ nodes: 300 }, { lean: [1, 0, 0] })])
    expect(share(plan, even, 20)).toBeGreaterThan(0.25);
});

import { expect, it } from 'vitest';
import { type LandShape, territoryGraph } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose, type Level, STYLE, type Style } from '../../games/cut-the-cart-road/bot';
import { type Land, makeLand } from '../../games/cut-the-cart-road/land';
import { act, outcome, over, type State, start } from '../../games/cut-the-cart-road/rules';

const random = chance('ca'.repeat(32));
const lands: Land[] = Array.from({ length: 30 }, () => makeLand(random));

type Player = (s: State) => ['build' | 'ride', number];
const bot =
  (level: Partial<Level>, style: Partial<Style> = {}): Player =>
  (s) =>
    choose(
      s,
      'hard',
      random,
      { ...STYLE, ...style },
      { nodes: 200, depth: 12, width: 10, noise: 0.5, ...level },
    );

const seen = { rides: 0, cuts: 0 };

function winner(land: Land, players: Player[]) {
  const s = start(land);
  while (!over(s)) {
    const [kind, at] = players[s.turn](s);
    act(s, s.turn, kind, at);
    if (kind === 'ride') seen.rides++;
    if (s.last!.cut.length > 1) seen.cuts++;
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
      const { map, homes, villages } = makeLand(random, shape);
      const sym = territoryGraph(map).symmetry!;
      expect(map.shape).toBe(shape);
      expect(sym.half).toContain(homes[0]);
      expect(sym.twin(homes[0])).toBe(homes[1]);
      expect(new Set(villages).size).toBe(6);
      for (const v of villages) {
        expect(villages).toContain(sym.twin(v));
        expect(homes).not.toContain(v);
        expect(map.territories[v].terrain).toBe('plain');
      }
    }
});

it('rewards looking further ahead', () => {
  expect(share(bot({ nodes: 600 }), bot({ nodes: 1, depth: 1 }), 20)).toBeGreaterThan(0.6);
  const easy: Player = (s) => choose(s, 'easy', random);
  const medium: Player = (s) => choose(s, 'medium', random);
  expect(share(medium, easy, 15)).toBeGreaterThan(0.65);
});

it('favors neither seat much and sees roads cut', () => {
  const p = bot({ nodes: 120, depth: 4, noise: 2 });
  seen.rides = 0;
  seen.cuts = 0;
  let first = 0;
  const games = 4 * lands.length;
  for (let k = 0; k < 4; k++) for (const land of lands) if (winner(land, [p, p]) === 0) first++;
  expect(first / games).toBeGreaterThan(0.33);
  expect(first / games).toBeLessThan(0.67);
  expect(seen.rides / games).toBeGreaterThan(5);
  expect(seen.rides / games).toBeLessThan(20);
  expect(seen.cuts / games).toBeGreaterThan(0.7);
});

it('keeps different plans in the running', () => {
  const even = bot({});
  const raid = bot({}, { ride: 0.35, hunt: 1 });
  const build = bot({}, { ride: -0.35, keep: 0.85 });
  const rides = (p: Player) => {
    seen.rides = 0;
    for (const land of lands.slice(0, 8)) winner(land, [p, p]);
    return seen.rides;
  };
  expect(rides(raid)).toBeGreaterThan(rides(build) * 1.3);
  for (const plan of [raid, build, bot({}, { loop: -0.8 })])
    expect(share(plan, even, 15)).toBeGreaterThan(0.2);
});

import { expect, it } from 'vitest';
import type { Seat, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose, LEVELS } from '../../games/dear-victory/bot';
import { over, playCard, type State, start, TRICKS, toPlay } from '../../games/dear-victory/rules';

const random = chance('d5'.repeat(32));
type Player = (s: State, seat: Seat) => number;
const bot =
  (k: Strength): Player =>
  (s, seat) =>
    choose(s, seat, k, random);

function winner(from: State, players: Player[]) {
  const s = structuredClone(from);
  while (!over(s)) {
    const seat = toPlay(s);
    playCard(s, seat, players[seat](s, seat), random);
  }
  return s.taken[0] > s.taken[1] ? 0 : 1;
}

/** The share of rounds `a` wins against `b`, each deal played from both seats. */
function share(a: Player, b: Player, deals: number) {
  let won = 0;
  for (let i = 0; i < deals; i++) {
    const s = start(1, random);
    if (winner(s, [a, b]) === 0) won++;
    if (winner(s, [b, a]) === 1) won++;
  }
  return won / (2 * deals);
}

it('gets stronger at each level', () => {
  const greedy: Player = (s, seat) => {
    const h = s.hands[seat];
    return s.led ? (h.find((c) => c > s.led) ?? h[0]) : h[h.length - 1];
  };
  expect(share(bot('easy'), greedy, 50)).toBeGreaterThan(0.7);
  expect(share(bot('medium'), bot('easy'), 60)).toBeGreaterThan(0.62);
  expect(share(bot('hard'), bot('medium'), 40)).toBeGreaterThan(0.62);
});

it('favors neither seat much', () => {
  const kept = LEVELS.medium;
  LEVELS.medium = { ...kept, slip: 0 };
  const p = bot('medium');
  let first = 0;
  for (let i = 0; i < 600; i++) if (winner(start(1, random), [p, p]) === 0) first++;
  LEVELS.medium = kept;
  expect(first / 600).toBeGreaterThan(0.42);
  expect(first / 600).toBeLessThan(0.58);
});

it('offers a real choice on most tricks', () => {
  let open = 0;
  let ducked = 0;
  for (let i = 0; i < 40; i++) {
    const s = start(1, random);
    while (!over(s)) {
      const seat = toPlay(s);
      const h = s.hands[seat];
      expect(h.length).toBeLessThanOrEqual(TRICKS);
      const c = choose(s, seat, 'medium', random);
      if (s.led && h[0] < s.led && h[h.length - 1] > s.led) {
        open++;
        if (c < s.led) ducked++;
      }
      playCard(s, seat, c, random);
    }
  }
  expect(open / 40).toBeGreaterThan(6);
  expect(ducked / open).toBeGreaterThan(0.2);
  expect(ducked / open).toBeLessThan(0.7);
});

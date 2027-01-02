import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose, type Play } from '../../games/the-missing-marrow/bot';
import { bit, notesOf, pairs } from '../../games/the-missing-marrow/notes';
import {
  ask,
  choices,
  guess,
  lastRound,
  RING,
  type State,
  see,
  start,
  type View,
  winner,
} from '../../games/the-missing-marrow/rules';

type Player = (v: View, me: number, r: Random) => Play;
const bot =
  (level: Strength): Player =>
  (v, me, r) =>
    choose(v, me, level, r);

function run(players: Player[], r: Random, each?: (s: State) => void) {
  const s = start(players.length, r);
  while (!s.over) {
    const [kind, args] = players[s.turn](see(s, s.turn), s.turn, r);
    if (kind === 'ask') ask(s, s.turn, args, r);
    else guess(s, s.turn, args);
    each?.(s);
  }
  return s;
}

/** How often `a` wins against a table of `b`, where 1 is an even share. */
function edge(a: Player, b: Player, n: number, games: number) {
  const r = chance('ab'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const me = g % n;
    const s = run(
      Array.from({ length: n }, (_, i) => (i === me ? a : b)),
      r,
    );
    if (winner(s) === me) won++;
  }
  return (won / games) * n;
}

it('never rules out the truth', () => {
  const r = chance('cd'.repeat(32));
  for (const n of [3, 4, 5, 6])
    for (let g = 0; g < 6; g++)
      run(Array(n).fill(bot(g % 2 ? 'hard' : 'easy')), r, (s) => {
        if (s.log.length % 3) return;
        for (const me of [0, 1, null])
          for (const deep of [false, true]) {
            const k = notesOf(see(s, me), me, deep);
            s.owner.forEach((o, c) => {
              if (!(k.can[c] & bit(o))) throw new Error(`card ${c} ruled out`);
            });
          }
      });
});

it('finishes well before the last round', () => {
  const r = chance('ef'.repeat(32));
  for (const n of [3, 4, 5, 6]) {
    let rounds = 0;
    for (let g = 0; g < 40; g++) rounds += run(Array(n).fill(bot('medium')), r).round + 1;
    expect(rounds / 40).toBeGreaterThan(3);
    expect(rounds / 40).toBeLessThan(10);
  }
});

it('rewards stronger play', () => {
  expect(edge(bot('hard'), bot('easy'), 4, 200)).toBeGreaterThan(1.3);
  expect(edge(bot('medium'), bot('easy'), 4, 200)).toBeGreaterThan(1.1);
});

it('rewards careful questions over random ones', () => {
  const careless: Player = (v, me, r) => {
    const left = pairs(notesOf(v, me, true));
    if (left.length <= 2 || lastRound(v)) return ['guess', r.pick(left)];
    const to = (me + r.int(1, v.at.length - 1)) % v.at.length;
    return ['ask', [r.pick(choices(v)), r.int(RING, v.known.length - 1), to]];
  };
  expect(edge(careless, bot('hard'), 4, 200)).toBeLessThan(0.6);
});

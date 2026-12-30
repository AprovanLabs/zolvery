// Checked by the type checker: inference for common ways of writing a game.
import { defineGame, refuse, type ViewProps } from './index';
export const game = defineGame({
  name: 'Pig',
  seats: [2, 4],
  setup: ({ seats }) => ({ scores: Array(seats).fill(0) as number[], turn: 0, pot: 0 }),
  turn: (s) => s.turn,
  moves: {
    roll(s, _, { random }) {
      s.pot += random.die();
    },
    hold(s) {
      if (!s.pot) refuse('Roll first');
    },
    pick(s, n: number) {
      s.pot = n;
    },
  },
  end: (s) => (s.pot > 100 ? { winners: [0] } : null),
  bot: (s) => (s.pot >= 20 ? ['hold'] : ['roll']),
  boards: { wins: { title: 'Wins', period: 'week', keep: 'sum', score: (s, f) => +f.won + s.pot } },
});
export const g2 = defineGame({
  name: 'x',
  setup: () => ({ n: 0 }),
  moves: {
    inc(s) {
      s.n++;
    },
  },
  bot: () => ['inc'],
});
export const g3 = defineGame({
  name: 'x',
  daily: { content: () => 'word' },
  setup: ({ content }) => ({ w: content.toUpperCase() }),
  moves: {
    a(s) {
      s.w = '';
    },
  },
  view: (s) => ({ len: s.w.length }),
});
export default function V({ state, move }: ViewProps<typeof game>) {
  move('roll');
  move('hold');
  move('pick', 3);
  // @ts-expect-error
  move('pick', 'x');
  // @ts-expect-error
  move('nope');
  // @ts-expect-error
  move('hold', 1);
  return <b>{state.pot}</b>;
}
export function W({ state }: ViewProps<typeof g3>) {
  return <b>{state.len}</b>;
}
export const g4 = defineGame({
  name: 'x',
  setup: () => ({ w: 'a' }),
  moves: {
    a(s) {
      s.w = '';
    },
  },
  view: (s) => ({ len: s.w.length }),
});
export const g5 = defineGame({
  name: 'x',
  setup: () => ({ w: 'a' }),
  moves: {
    a(s) {
      s.w = '';
    },
  },
  view: (s) => ({ len: s.w.length }),
  bot: (v) => (v.len ? ['a'] : null),
});
export const g6 = defineGame({
  name: 'x',
  setup: ({ content }) => ({ w: content.toUpperCase() }),
  moves: {
    a(s) {
      s.w = '';
    },
  },
});
export const g7 = defineGame({
  name: 'x',
  setup: (c) => ({ w: c.content.toUpperCase() }),
  moves: {
    a(s) {
      s.w = '';
    },
  },
});
export const g8 = defineGame({
  name: 'x',
  setup: ({ seats }) => ({ w: seats }),
  moves: {
    a(s) {
      s.w = 1;
    },
  },
});
export const g9 = defineGame({
  name: 'x',
  setup: ({ random }) => ({ w: random.die() }),
  moves: {
    a(s) {
      s.w = 1;
    },
  },
});

import { it } from 'vitest';

it('infers game types', () => {});

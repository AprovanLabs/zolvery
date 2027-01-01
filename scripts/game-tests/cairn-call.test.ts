import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { type Choice, choose } from '../../games/cairn-call/bot';
import { game } from '../../games/cairn-call/game';
import {
  advance,
  call,
  mustCall,
  OFFERS,
  open,
  outcome,
  over,
  type State,
  scores,
  start,
} from '../../games/cairn-call/rules';
import summary from '../../games/cairn-call/summary';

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

it('beats careless play', () => {
  const careless: Player = (s, r) =>
    !s.calls[s.turn] && (mustCall(s) || r.next() < 0.3)
      ? ['call', r.pick(open(s))]
      : ['slide', r.int(0, OFFERS - 1)];
  expect(share(bot('easy'), careless, 60)).toBeGreaterThan(0.65);
  expect(share(bot('medium'), bot('easy'), 12)).toBeGreaterThan(0.55);
});

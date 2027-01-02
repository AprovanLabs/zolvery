import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { chooseBid, chooseCard, chooseShift } from '../../games/truf/bot';
import * as r from '../../games/truf/rules';

function run(levels: Strength[], hands: number) {
  const random = chance('ab'.repeat(32));
  const s = r.start(levels.length, hands, random);
  const modes = { chase: 0, dodge: 0 };
  while (s.phase !== 'over') {
    const seat = r.acting(s)[0];
    const v = r.see(s, seat);
    if (s.phase === 'bid') r.bid(s, seat, chooseBid(v, levels[seat], random));
    else if (s.phase === 'shift') r.shift(s, chooseShift(v, seat));
    else if (s.phase === 'scored') r.next(s, seat, random);
    else {
      if (!s.history.length && !s.trick.length) modes[s.mode!]++;
      r.playCard(s, seat, chooseCard(v, seat, levels[seat], random));
    }
  }
  return { scores: s.scores, modes };
}

it('chases and dodges in fair measure', () => {
  for (const n of [3, 4]) {
    const { modes } = run(Array(n).fill('medium'), 60);
    expect(modes.chase).toBeGreaterThan(15);
    expect(modes.dodge).toBeGreaterThan(15);
  }
});

it('makes harder computers stronger', () => {
  const { scores } = run(['hard', 'easy', 'hard', 'easy'], 60);
  expect(scores[0] + scores[2]).toBeGreaterThan(scores[1] + scores[3]);
});

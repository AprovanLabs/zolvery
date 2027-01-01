import { expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import * as b from '../../games/briscola-chiamata/bot';
import * as r from '../../games/briscola-chiamata/rules';

it('makes harder computers stronger', () => {
  const random = chance('ef'.repeat(32));
  const s = r.start(40, random);
  const level = (seat: number): Strength => ((seat + s.hand) % 5 < 2 ? 'hard' : 'easy');
  let edge = 0;
  while (s.phase !== 'over') {
    const seat = r.acting(s)[0];
    const v = r.see(s, seat);
    if (s.phase === 'bid') {
      const n = b.chooseBid(v, level(seat), random);
      if (n === null) r.pass(s, seat);
      else r.bid(s, seat, n);
    } else if (s.phase === 'call') r.call(s, b.chooseCall(v));
    else if (s.phase === 'play') {
      r.playCard(s, seat, b.chooseCard(v, seat, level(seat), random));
      if (s.scored) for (const i of r.SEATS) if (level(i) === 'hard') edge += s.scored.change[i];
    } else r.next(s, seat, random);
  }
  expect(edge).toBeGreaterThan(0);
});

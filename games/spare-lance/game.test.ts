import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play as match } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  acting,
  arrange,
  CARDS,
  carried,
  handOf,
  type Lineup,
  outcome,
  PRIZES,
  play,
  prizeAt,
  type State,
  scores,
  see,
  sendSpare,
  stake,
  start,
  suggest,
  TOTAL,
  wins,
} from './rules';
import summary from './summary';
import { spareOrder, timeline } from './timeline';

const L = (a: number[], b: number[], c: number[], spare: number): Lineup => ({
  rounds: [a, b, c],
  spare,
});
const A = L([1, 5, 9], [2, 6, 7], [3, 4, 10], 8);
const B = L([4, 6, 10], [2, 5, 7], [1, 3, 8], 9);

function begun(a = A, b = B): State {
  const s = start(chance('cd'.repeat(32)));
  s.prizes = [1, 2, 3];
  arrange(s, 0, a);
  arrange(s, 1, b);
  return s;
}
function clash(s: State, a: number, b: number) {
  play(s, 0, a);
  play(s, 1, b);
}
function hold(s: State) {
  while (s.open) sendSpare(s, acting(s)[0], false);
}

describe('spare lance', () => {
  it('lets the 1 beat the 10 and nothing else', () => {
    expect(wins(1, 10)).toBe(true);
    expect(wins(10, 1)).toBe(false);
    expect(wins(1, 2)).toBe(false);
    expect(wins(9, 8)).toBe(true);
    expect(wins(5, 5)).toBe(false);
  });

  it('raises the prize through each round', () => {
    const s = start(chance('ab'.repeat(32)));
    expect(s.prizes.slice().sort()).toEqual(PRIZES);
    expect([0, 1, 2, 3, 8, 9].map((k) => prizeAt([1, 2, 3], k))).toEqual([1, 2, 3, 2, 5, 0]);
  });

  it('suggests valid lineups', () => {
    const random = chance('ef'.repeat(32));
    for (let i = 0; i < 50; i++) {
      const l = suggest(random.shuffle(PRIZES), random);
      expect([...l.rounds.flat(), l.spare].sort((a, b) => a - b)).toEqual(CARDS);
    }
  });

  it('keeps lineups and picks hidden', async () => {
    const m = await match(game);
    expect(m.manifest.shared).toBe(false);
    expect((await m.view(0)).mine!.drafts.length).toBeGreaterThan(1);
    await m.move(['arrange', A], 0);
    await m.refused(['arrange', A], 0);
    const other = await m.view(1);
    expect(other.ready).toEqual([true, false]);
    expect(other.mine!.lineup).toBeNull();
    expect((await m.view(null)).mine).toBeNull();
    expect((await m.summary(summary))?.note).toBe('Planning lineups');

    await m.move(['arrange', B], 1);
    await m.move(['play', 9], 0);
    expect((await m.view(0)).mine!.pick).toBe(9);
    for (const seat of [1, null]) {
      const v = await m.view(seat);
      expect(v.ready).toEqual([true, false]);
      expect(v.mine?.pick ?? null).toBeNull();
      expect(v.lineups).toBeNull();
    }
  });

  it('refuses bad moves', async () => {
    const m = await match(game);
    for (const bad of [null, {}, { rounds: [[1, 2, 3]], spare: 4 }, { ...A, rounds: [1, 2, 3] }])
      expect(await m.refused(['arrange', bad])).toMatch(/three cards/);
    expect(await m.refused(['arrange', { ...A, spare: 9 }])).toMatch(/once/);
    expect(await m.refused(['play', 5])).toMatch(/Not now/);
    await m.move(['arrange', A], 0);
    await m.move(['arrange', B], 1);
    for (const bad of [2, 8, '5', null]) expect(await m.refused(['play', bad])).toMatch(/round/);
    expect(await m.refused(['spare', true])).toMatch(/spare/);
    await m.move(['play', 5], 0);
    await m.move(['play', 6], 1);
    expect(await m.refused(['spare', 'yes'])).toMatch(/spare/);
  });

  it('plays the third card of a round by itself', () => {
    const s = begun();
    clash(s, 9, 4);
    expect(s.open).toBeNull();
    clash(s, 5, 6);
    hold(s);
    expect(s.fought).toHaveLength(3);
    expect(s.fought[2]).toMatchObject({ cards: [1, 10], winner: 0, points: 3 });
    expect(scores(s.fought)).toEqual([4, 2]);
    expect(handOf(A, s.fought, 0)).toEqual([2, 6, 7]);
  });

  it('carries ties over, even into the next round', () => {
    const s = begun();
    clash(s, 9, 4);
    clash(s, 5, 6);
    hold(s);
    clash(s, 2, 2);
    hold(s);
    expect(carried(s.fought)).toBe(2);
    expect(stake(s.prizes, s.fought)).toBe(5);
    clash(s, 7, 7);
    hold(s);
    expect(s.fought[5]).toMatchObject({ winner: 0, points: 9 });
  });

  it('lets a spare turn a clash and be answered', () => {
    const s = begun();
    clash(s, 5, 6);
    expect(acting(s)).toEqual([0]);
    sendSpare(s, 0, true);
    expect(acting(s)).toEqual([1]);
    sendSpare(s, 1, true);
    expect(s.fought[0]).toMatchObject({ spares: [8, 9], winner: 1 });
    expect(spareOrder(s.fought[0])).toEqual([[0], [1]]);
    clash(s, 1, 4);
    expect(s.fought[1]).toMatchObject({ winner: 1 });
  });

  it('asks both players in secret after a tie', () => {
    const s = begun(L([5, 1, 2], [3, 4, 6], [7, 9, 10], 8), L([5, 1, 2], [3, 4, 6], [7, 8, 10], 9));
    clash(s, 5, 5);
    expect(acting(s)).toEqual([0, 1]);
    sendSpare(s, 0, true);
    expect(see(s, 1).open!.spares).toEqual([null, null]);
    expect(see(s, 1).mine!.answer).toBeNull();
    sendSpare(s, 1, true);
    expect(s.fought[0].winner).toBe(1);
    expect(spareOrder(s.fought[0])).toEqual([[0, 1]]);
  });

  it('ignores the upset once a spare is in', () => {
    const s = begun(L([2, 3, 4], [5, 6, 10], [7, 8, 9], 1), L([2, 3, 10], [4, 5, 6], [1, 7, 8], 9));
    clash(s, 2, 10);
    expect(s.open).toBeNull();
  });

  it('ends after nine clashes and shows both lineups', async () => {
    const m = await match(game);
    await m.move(['arrange', L([8, 9, 10], [5, 6, 7], [2, 3, 4], 1)], 0);
    await m.move(['arrange', L([2, 3, 4], [1, 5, 6], [8, 9, 10], 7)], 1);
    while (!m.result) {
      const seat = m.turn[0];
      const v = await m.view(seat);
      if (v.open) await m.move(['spare', false], seat);
      else await m.move(['play', handOf(v.mine!.lineup!, v.fought, seat)[0]], seat);
    }
    expect(m.state.fought).toHaveLength(TOTAL);
    expect(m.result).toEqual({ winners: [0] });
    expect((await m.view(null)).lineups).toHaveLength(2);
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('draws when every clash ties', () => {
    const s = begun(A, A);
    while (!outcome(s)) {
      if (s.open) hold(s);
      else {
        const c = handOf(A, s.fought, 0)[0];
        clash(s, c, c);
      }
    }
    expect(scores(s.fought)).toEqual([0, 0]);
    expect(outcome(s)).toEqual({ winners: [] });
  });

  it('tells each clash in order', () => {
    const s = begun();
    clash(s, 5, 6);
    const asked = timeline(see(s, 0));
    expect(asked.map((f) => !!f.down)).toEqual([true, false]);
    sendSpare(s, 0, true);
    sendSpare(s, 1, false);
    const told = timeline(see(s, 0));
    expect(told.slice(0, 2)).toEqual(asked);
    expect(told[3].done?.winner).toBe(0);
  });
});

describe('spare lance bot', () => {
  it('finishes at every strength', async () => {
    const a = await match(game, { seats: ['easy', 'medium'] });
    await a.autoplay();
    expect(a.state.fought).toHaveLength(TOTAL);
    const b = await match(game, { seats: ['hard', 'easy'] });
    await b.autoplay('hard');
    expect(b.state.fought).toHaveLength(TOTAL);
  });

  it('ignores a hidden pick', async () => {
    const moves = [];
    for (const c of [1, 9]) {
      const m = await match(game);
      await m.move(['arrange', A], 0);
      await m.move(['arrange', B], 1);
      await m.move(['play', c], 0);
      moves.push(await m.bot(1, 'hard'));
    }
    expect(moves[0]).toEqual(moves[1]);
  });

  it('uses its spare on the last clash', () => {
    const s = begun(L([1, 2, 3], [4, 5, 9], [6, 7, 8], 10), L([2, 3, 4], [5, 6, 10], [7, 8, 9], 1));
    while (s.fought.length < TOTAL - 1) {
      if (s.open) sendSpare(s, acting(s)[0], false);
      else
        clash(
          s,
          handOf(see(s, 0).mine!.lineup!, s.fought, 0)[0],
          handOf(see(s, 1).mine!.lineup!, s.fought, 1)[0],
        );
    }
    for (const level of ['easy', 'medium', 'hard'] as const)
      expect(choose(see(s, 0), 0, level, chance('01'.repeat(32)))).toEqual(['spare', true]);
  });

  it('usually beats the easy bot', () => {
    const random = chance('ab'.repeat(32));
    let won = 0;
    for (let g = 0; g < 60; g++) {
      const s = start(random);
      while (!outcome(s)) {
        const p = acting(s)[0];
        const [kind, arg] = choose(see(s, p), p, p === g % 2 ? 'hard' : 'easy', random);
        if (kind === 'arrange') arrange(s, p, arg);
        else if (kind === 'play') play(s, p, arg);
        else sendSpare(s, p, arg);
      }
      if (outcome(s)!.winners[0] === g % 2) won++;
    }
    expect(won).toBeGreaterThan(33);
  });
});

import { describe, expect, it } from 'vitest';
import { promptKey, seatOrder } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { bank, current, type DealArgs, gains, leftOf, wordFor, wordsOf } from './round';

const first = (count = 5, more: DealArgs = {}): ['deal', DealArgs] => [
  'deal',
  { roster: { kind: 'players', count }, ...more },
];

const open = () => play(game);

async function toVote(m: Awaited<ReturnType<typeof open>>) {
  await m.move(['looked']);
  await m.move(['talk']);
}

describe('stray word', () => {
  it('has a large supply of distinct pairs at both levels', () => {
    expect(bank.size).toBeGreaterThanOrEqual(400);
    const seen = new Set<string>();
    for (const p of bank.mix.ids) {
      const [a, b] = bank.pair(p);
      expect(a && b).toBeTruthy();
      expect(Math.max(a.length, b.length)).toBeLessThanOrEqual(20);
      expect(promptKey(a)).not.toBe(promptKey(b));
      const key = [promptKey(a), promptKey(b)].sort().join('|');
      expect(seen.has(key), `${a}|${b}`).toBe(false);
      seen.add(key);
      expect(`${a} ${b}`).not.toMatch(/chameleon|spyfall|undercover|impost|mr\.? white/i);
    }
    for (const d of bank.decks)
      for (const level of [1, 2]) expect(bank.count(d.id, { level })).toBeGreaterThanOrEqual(20);
  });

  it('deals one Stray and opens with someone from the group', async () => {
    const flips = new Set<boolean>();
    const m = await play(game);
    await m.move(first(6));
    for (let i = 0; i < 20; i++) {
      const r = current(m.state);
      flips.add(r.flip);
      expect(r.strays).toHaveLength(1);
      expect(r.strays).not.toContain(r.first);
      const [ours, theirs] = wordsOf(r);
      for (const p of seatOrder(6)) expect(wordFor(r, p)).toBe(p === r.strays[0] ? theirs : ours);
      await toVote(m);
      await m.move(['accuse', r.first]);
      await m.move(['deal', {}]);
    }
    expect(flips.size).toBe(2);
  });

  it('scores 1 each for a catch and 3 for an escape', async () => {
    const m = await play(game);
    await m.move(['deal', { roster: { kind: 'players', count: 4, names: ['Ada', 'Bo'] } }]);
    expect(m.state.roster.names).toEqual(['Ada', 'Bo', 'Player 3', 'Player 4']);
    let r = current(m.state);
    await toVote(m);
    await m.move(['accuse', r.strays[0]]);
    expect(m.state.roster.scores).toEqual(seatOrder(4).map((p) => (p === r.strays[0] ? 0 : 1)));
    const before = [...m.state.roster.scores];
    await m.move(['deal', {}]);
    r = current(m.state);
    await toVote(m);
    await m.move(['accuse', r.first]);
    expect(gains(current(m.state), 4)[r.strays[0]]).toBe(3);
    expect(m.state.roster.scores[r.strays[0]]).toBe(before[r.strays[0]] + 3);
    await m.move(['finish']);
    expect(m.result?.label).toMatch(/wins with [34] points/);
  });

  it('names the outcome of a single round', async () => {
    const m = await play(game);
    await m.move(first());
    const r = current(m.state);
    await toVote(m);
    await m.move(['accuse', r.first]);
    await m.move(['finish']);
    expect(m.result?.label).toBe(`Player ${r.strays[0] + 1} got away`);
  });

  it('adds a second Stray only for eight or more', async () => {
    const small = await play(game);
    await small.move(first(7, { two: true }));
    expect(current(small.state).strays).toHaveLength(1);

    const m = await play(game);
    await m.move(first(8, { two: true }));
    const r = current(m.state);
    expect(new Set(r.strays).size).toBe(2);
    expect(r.strays).not.toContain(r.first);
    expect(wordFor(r, r.strays[0])).toBe(wordFor(r, r.strays[1]));
    await toVote(m);
    await m.move(['accuse', r.strays[1]]);
    expect(m.state.roster.scores.reduce((a, b) => a + b)).toBe(6);
    expect(m.state.roster.scores[r.strays[0]]).toBe(0);
  });

  it('refuses bad choices and moves out of turn', async () => {
    const m = await play(game);
    expect(await m.refused(first(3))).toMatch(/4 to 10/);
    expect(await m.refused(first(11))).toMatch(/4 to 10/);
    expect(await m.refused(['deal', null])).toMatch(/playing/);
    expect(await m.refused(first(5, { deck: 'nope' }))).toMatch(/theme/);
    expect(await m.refused(first(5, { level: 3 }))).toMatch(/difficulty/);
    expect(await m.refused(first(5, { timer: 5 }))).toMatch(/timer/);
    expect(await m.refused(['finish'])).toMatch(/Finish/);
    await m.move(first());
    expect(await m.refused(['accuse', 0])).toMatch(/Talk/);
    expect(await m.refused(['talk'])).toMatch(/clues/);
    expect(await m.refused(['deal', {}])).toMatch(/Finish/);
    await toVote(m);
    expect(await m.refused(['accuse', 5])).toMatch(/players/);
    await m.move(['accuse', 0]);
    expect(await m.refused(['accuse', 1])).toMatch(/Talk/);
  });

  it('keeps to the level and theme without repeats', async () => {
    const m = await play(game);
    await m.move(first(4, { deck: 'treats', level: 2 }));
    const size = bank.count('treats', { level: 2 });
    for (let i = 0; i < size; i++) {
      const r = current(m.state);
      expect(bank.level(r.pair)).toBe(2);
      expect(bank.home(r.pair).id).toBe('treats');
      await toVote(m);
      await m.move(['accuse', r.first]);
      if (i < size - 1) await m.move(['deal', {}]);
    }
    expect(new Set(m.state.rounds.map((r) => r.pair)).size).toBe(size);
    expect(leftOf(m.state)).toBe(0);
    expect(await m.refused(['deal', {}])).toMatch(/used up/);
    await m.move(['deal', { deck: 'animals' }]);
    expect(bank.home(current(m.state).pair).id).toBe('animals');
  });

  it('plays itself to the end', async () => {
    const m = await play(game);
    await m.autoplay();
    expect(m.state.rounds).toHaveLength(2);
    expect(m.result).toBeTruthy();
  });
});

import { describe, expect, it } from 'vitest';
import { type Play, type PlayingCard, parseCards } from 'zolvery';
import { chance, hasTables, ranks } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choosePass, choosePlay } from './bot';
import { game } from './game';
import {
  acting,
  directionOf,
  giver,
  legal,
  next,
  outcome,
  pass,
  playCard,
  receiver,
  SEATS,
  type State,
  score,
  see,
  start,
  toPlay,
} from './rules';

const random = chance('ab'.repeat(32));
const trick = (leader: number, cards: string): Play[] =>
  parseCards(cards).map((card, i) => ({ seat: (leader + i) % 4, card }));

/** A position in play. `done` earlier tricks are filler. */
function at(hands: string[], o: Partial<State> & { played?: number } = {}): State {
  const { played = 1, ...rest } = o;
  const s = start(100, random);
  return {
    ...s,
    phase: 'play',
    hands: hands.map(parseCards),
    done: Array.from({ length: played }, () => trick(0, '2C 3C 4C 5C')),
    leader: 0,
    ...rest,
  };
}

describe('hearts passing', () => {
  it('seats four and deals thirteen each', async () => {
    const m = await play(game);
    expect(m.manifest.seats).toEqual({ min: 4, max: 4 });
    expect(m.manifest.shared).toBe(false);
    expect(hasTables(m.manifest)).toBe(true);
    expect(ranks(m.manifest, 'online')).toBe(true);
    expect(ranks(m.manifest, 'solo')).toBe(false);
    expect(m.state.target).toBe(100);
    expect(new Set(m.state.hands.flat()).size).toBe(52);
    expect((await play(game, { settings: { length: 'short' } })).state.target).toBe(50);
  });

  it('lets every seat pass at once and hides the cards', async () => {
    const m = await play(game);
    expect(m.turn).toEqual([0, 1, 2, 3]);
    const given = m.state.hands.map((h) => h.slice(0, 3));
    await m.move(['pass', given[2]], 2);
    expect(m.turn).toEqual([0, 1, 3]);
    expect(await m.refused(['pass', given[2]], 2)).toMatch(/turn/);

    const v = await m.view(3);
    expect(v.passed).toEqual([false, false, true, false]);
    expect(v.got).toBeNull();
    expect(v.gave).toBeNull();
    const text = JSON.stringify(v);
    for (const c of [...m.state.hands[0], ...given[2]]) expect(text).not.toContain(`"${c}"`);
    const watched = JSON.stringify(await m.view(null));
    for (const c of given.flat()) expect(watched).not.toContain(`"${c}"`);

    for (const i of [3, 0, 1]) await m.move(['pass', given[i]], i);
    for (const i of SEATS) {
      for (const c of given[i]) expect(m.state.hands[(i + 1) % 4]).toContain(c);
      expect((await m.view((i + 1) % 4)).got).toEqual(given[i]);
    }
    expect(m.state.hands[m.turn[0]]).toContain('2C');
  });

  it('refuses a bad pass', async () => {
    const m = await play(game);
    const [a, b, c] = m.state.hands[0];
    expect(await m.refused(['pass', [a, b]])).toMatch(/three cards/);
    expect(await m.refused(['pass', 'x'])).toMatch(/three cards/);
    expect(await m.refused(['pass', [a, a, b]])).toMatch(/different/);
    expect(await m.refused(['pass', [a, b, m.state.hands[1][0]]])).toMatch(/hand/);
    expect(await m.refused(['pass', [a, b, 7]])).toMatch(/hand/);
    expect(await m.refused(['play', c])).toMatch(/time/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('rotates left, right, across, hold', () => {
    expect([0, 1, 2, 3, 4].map(directionOf)).toEqual([1, 3, 2, 0, 1]);
    expect(receiver(0, 1)).toBe(3);
    expect(giver(0, 1)).toBe(1);
    const s = start(100, random);
    s.hand = 2;
    s.phase = 'scored';
    for (const i of SEATS) {
      expect(acting(s)).toContain(i);
      next(s, i, random);
    }
    expect(s.hand).toBe(3);
    expect(s.phase).toBe('play');
    expect(s.hands[s.leader]).toContain('2C');
    expect(see(s, 0).got).toBeNull();
  });
});

describe('hearts play', () => {
  it('opens with the two of clubs and no points', () => {
    const s = at(['2C 9C', '3C 4D', 'QS 5D 6H', '8H 7H'], { played: 0 });
    expect(() => playCard(s, 0, '9C')).toThrow(/two of clubs/);
    expect(() => playCard(s, 1, '3C')).toThrow(/turn/);
    expect(() => playCard(s, 0, 'AS')).toThrow(/hand/);
    playCard(s, 0, '2C');
    expect(() => playCard(s, 1, '4D')).toThrow(/clubs/);
    playCard(s, 1, '3C');
    expect(() => playCard(s, 2, 'QS')).toThrow(/first trick/);
    expect(() => playCard(s, 2, '6H')).toThrow(/first trick/);
    playCard(s, 2, '5D');
    playCard(s, 3, '7H');
    expect(s.taken).toEqual([0, 1, 0, 0]);
    expect(s.leader).toBe(1);
    expect(s.broken).toBe(true);
    expect(legal(parseCards('QS 2H'), { trick: trick(0, '2C'), done: [], broken: false })).toEqual([
      'QS',
      '2H',
    ]);
  });

  it('holds hearts back until broken', () => {
    const s = at(['9D 4H', 'QS 5S', 'AD 6H', '3H 8S']);
    expect(() => playCard(s, 0, '4H')).toThrow(/broken/);
    playCard(s, 0, '9D');
    playCard(s, 1, 'QS');
    expect(s.broken).toBe(false);
    playCard(s, 2, 'AD');
    expect(toPlay(s)).toBe(3);
    playCard(s, 3, '3H');
    expect(s.broken).toBe(true);
    expect(s.taken).toEqual([0, 0, 14, 0]);
    playCard(s, 2, '6H');
    expect(legal(parseCards('2H 3H'), at(['', '', '', '']))).toEqual(['2H', '3H']);
  });

  it('scores the moon for everyone else', () => {
    expect(score([13, 10, 3, 0])).toEqual({ points: [13, 10, 3, 0], moon: null });
    const s = at(['AH', '2H', '3H', '4H'], { played: 12, taken: [22, 0, 0, 0], broken: true });
    for (const i of SEATS) playCard(s, i, s.hands[i][0]);
    expect(s.phase).toBe('scored');
    expect(s.scores).toEqual([0, 26, 26, 26]);
    expect(s.history[0].moon).toBe(0);
    expect(outcome(s)).toBeNull();
  });

  it('ends at the target with the lowest score', () => {
    const s = at(['', '', '', ''], { phase: 'scored', scores: [99, 40, 40, 60] });
    expect(outcome(s)).toBeNull();
    s.scores[0] = 100;
    expect(outcome(s)).toEqual({ winners: [1, 2] });
    expect(outcome({ ...s, target: 0, scores: [5, 3, 9, 9] })).toEqual({ winners: [1] });
  });

  it('plays a one-hand match to the end', async () => {
    const m = await play(game, { settings: { length: 'single' } });
    await m.autoplay();
    expect(m.state.done).toHaveLength(13);
    expect(m.state.taken.reduce((a, b) => a + b)).toBe(26);
    const entries = await m.entries();
    expect(entries).toHaveLength(m.result!.winners.length === 1 ? 1 : 0);
  });
});

describe('hearts bots', () => {
  const choose = (s: State, level: 'easy' | 'medium' | 'hard' = 'medium'): PlayingCard =>
    choosePlay(see(s, toPlay(s)), toPlay(s), level, random);

  it('passes an unguarded queen', () => {
    const s = start(100, random);
    s.hands[0] = parseCards('2C 3C 4C 5C 6C 2D 3D 4D 5D QS 2H 3H 4H');
    expect(choosePass(see(s, 0), 'medium', random)).toContain('QS');
  });

  it('drops the queen and ducks', () => {
    const t = trick(1, '8S 9S KS');
    expect(choose(at(['QS 3S', '4S 5S', '6S 7S', 'TS JS'], { leader: 1, trick: t }))).toBe('QS');
    const d = trick(1, '8D 9D TD');
    expect(choose(at(['QS 3S 4H', '4S 5S', '6S 7S', 'TS JS'], { leader: 1, trick: d }))).toBe('QS');
    expect(
      choose(
        at(['3D 7D AD', '4S 5S', '6S 7S', 'TS JS'], {
          leader: 1,
          trick: trick(1, '9D KH 2H'),
          taken: [0, 0, 1, 1],
        }),
      ),
    ).toBe('7D');
  });

  it('stops a moon', () => {
    const s = at(['3H KH', '4S 5S', '6S 7S', 'TS JS'], {
      leader: 1,
      played: 11,
      trick: trick(1, '9H 2H 4H'),
      taken: [0, 20, 0, 0],
      broken: true,
    });
    expect(choose(s)).toBe('KH');
  });

  it('plays a legal hand at every strength', () => {
    for (const level of ['easy', 'hard'] as const) {
      const s = start(0, random);
      pass(s, 0, choosePass(see(s, 0), level, random));
      for (const i of [1, 2, 3]) pass(s, i, choosePass(see(s, i), 'medium', random));
      while (s.phase === 'play') playCard(s, toPlay(s), choose(s, toPlay(s) ? 'medium' : level));
      expect(outcome(s)).not.toBeNull();
    }
  });
});

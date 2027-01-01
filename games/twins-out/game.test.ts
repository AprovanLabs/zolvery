import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { candidates } from './bot';
import { game } from './game';
import {
  answersOf,
  bank,
  clueProblem,
  cluesOf,
  goalFor,
  guesserOf,
  isRight,
  roundsFor,
  scoreOf,
} from './rules';
import summary from './summary';

const id = (w: string) => bank.mix.ids.find((p) => bank.text(p) === w)!;
const fixed = {
  ...game,
  setup: (ctx: any) => {
    const s = game.setup(ctx);
    s.first = 0;
    s.writers = s.writers.map((_, i) => i + 1);
    s.deck = s.deck.map(() => id('elephant'));
    return s;
  },
};
const start = (seats = 4) => play(fixed as typeof game, { seats });
type M = Awaited<ReturnType<typeof start>>;
const give = async (m: M, ...words: string[]) => {
  const who = [...m.turn];
  for (let i = 0; i < who.length; i++) await m.move(['clue', words[i]], who[i]);
};

describe('twins out', () => {
  it('gives everyone the same number of guesses', async () => {
    for (let n = 3; n <= 8; n++) {
      expect(roundsFor(n) % n).toBe(0);
      expect(goalFor(roundsFor(n))).toBeLessThan(roundsFor(n));
    }
    const m = await play(game, { seats: 5 });
    expect(new Set(m.state.deck).size).toBe(5);
    expect(m.turn).toHaveLength(4);
    expect(m.turn).not.toContain(guesserOf(m.state, 0));
  });

  it('holds many words with fair clues', () => {
    expect(bank.size).toBeGreaterThan(700);
    const bad: string[] = [];
    for (let p = 0; p < bank.size; p += 7)
      for (const c of cluesOf(p)) if (clueProblem(c, answersOf(p))) bad.push(c);
    expect(bad).toEqual([]);
  });

  it('hides the word and sealed clues', async () => {
    const m = await start();
    await m.move(['clue', 'Trunk'], 1);
    expect((await m.view(1)).mine).toBe('trunk');
    expect((await m.view(2)).word).toBe('elephant');
    const other = await m.view(2);
    expect(other.ready[1]).toBe(true);
    expect(JSON.stringify(other)).not.toContain('trunk');
    for (const who of [0, null]) {
      const seen = JSON.stringify(await m.view(who));
      expect(seen).not.toContain('elephant');
      expect(seen).not.toContain('trunk');
    }
    expect(await m.refused(['clue', 'ivory'], 1)).toBeTruthy();
    expect(await m.refused(['clue', 'ivory'], 0)).toBeTruthy();
  });

  it('refuses clues that break the rules', async () => {
    const m = await start();
    expect(await m.refused(['clue', 'big ears'], 1)).toMatch(/one word/);
    expect(await m.refused(['clue', 'elephants'], 1)).toMatch(/too close/);
    expect(await m.refused(['clue', 'shit'], 1)).toMatch(/different clue/);
    expect(await m.refused(['clue', 'a'.repeat(30)], 1)).toMatch(/20 characters/);
    expect(await m.refused(['clue', 7], 1)).toBeTruthy();
    expect(await m.refused(['guess', 'elephant'], 1)).toMatch(/time to guess/);
  });

  it('scores a right guess and moves on', async () => {
    const m = await start();
    await give(m, 'trunk', 'ivory', 'peanut');
    expect(m.turn).toEqual([0]);
    const v = await m.view(0);
    expect(v.shown.slice().sort()).toEqual(['ivory', 'peanut', 'trunk']);
    expect(v.clues).toEqual([]);
    expect(v.word).toBe(null);
    await m.move(['guess', 'Elephants']);
    expect(m.state.rounds[0].got).toBe(true);
    expect((await m.view(0)).rounds[0].clues).toHaveLength(3);
    expect(guesserOf(m.state, 1)).toBe(1);
    const watched = JSON.stringify(await m.view(null));
    expect(watched).not.toContain('trunk');
    expect(watched).not.toContain('elephants');
    expect((await m.summary(summary))?.note).toBe('Round 2 of 8 · 1 of 5 points');
  });

  it('rewrites twins twice, then drops them', async () => {
    const m = await start();
    await give(m, 'tusk', 'tusks', 'peanut');
    expect(m.state.phase).toBe('rewrite');
    expect(m.state.rewrites).toBe(1);
    expect(m.turn).toEqual([1, 2]);
    expect((await m.view(0)).clues).toEqual([]);
    expect(await m.refused(['clue', 'peanuts'], 1)).toMatch(/already/);
    await give(m, 'grey', 'gray');
    expect(m.state.rewrites).toBe(1);
    expect((await m.view(0)).shown).toEqual(['peanut']);
    expect((await m.view(0)).out).toBe(4);
    await m.move(['guess', null]);
    expect(m.state.rounds[0]).toMatchObject({ got: false, guess: null, rewrote: true });

    await give(m, 'big', 'big', 'big');
    await give(m, 'huge', 'huge', 'huge');
    expect(m.state.rounds).toHaveLength(2);
    expect(m.state.rewrites).toBe(0);
    await give(m, 'big', 'big', 'huge');
    expect(m.state.phase).toBe('guess');
    expect(m.state.shown).toEqual(['huge']);
  });

  it('saves rewrites when most clues survive', async () => {
    const m = await start(6);
    await give(m, 'tusk', 'tusks', 'peanut', 'ivory', 'trunk');
    expect(m.state.phase).toBe('guess');
    expect(m.state.rewrites).toBe(2);
    expect(m.state.shown).toHaveLength(3);
  });

  it('forgives typos and accepts other names', () => {
    expect(isRight('elephnt', id('elephant'))).toBe(true);
    expect(isRight('a couch', id('sofa'))).toBe(true);
    expect(isRight('mice', id('mouse'))).toBe(true);
    expect(isRight('moose', id('mouse'))).toBe(false);
  });

  it('wins together on reaching the goal', async () => {
    const m = await start(3);
    for (let i = 0; i < 6; i++) {
      await give(m, 'trunk', 'ivory');
      await m.move(['guess', i < 4 ? 'elephant' : 'zebra']);
    }
    expect(m.result).toEqual({
      winners: [0, 1, 2],
      label: 'Won together, 4 of 6 guessed',
      coop: 'won',
    });
    expect((await m.summary(summary))?.note).toBe('4 of 4 points');
  });

  it('has computer players that guess from clues', async () => {
    const found = [...candidates(['trunk', 'tusks', 'peanuts'])].sort((a, b) => b[1] - a[1]);
    expect(found[0][0]).toBe('elephant');
    expect([...candidates(['cat', 'music']).keys()].some((w) => w.startsWith('='))).toBe(false);
    const m = await play(game, { seats: 4 });
    await m.autoplay('hard');
    expect(m.state.rounds).toHaveLength(8);
    expect(scoreOf(m.state.rounds)).toBeGreaterThan(2);
  });
});

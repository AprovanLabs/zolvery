import { describe, expect, it } from 'vitest';
import { gameData, play } from 'zolvery/test';
import { edits, find, nameOf, type Prompt, points, ROUNDS, readPrompts } from './answers';
import { game } from './game';

const P: Prompt = {
  ask: 'Name a country',
  scope: 'Some countries',
  topic: 'Geography',
  answers: ['France', 'Ivory Coast|cote divoire', 'Kazakhstan', 'Iran', 'The Bahamas', 'Peru'],
  also: ['Turkey'],
  others: 'Iraq|Austria',
};
const SET = Array.from({ length: ROUNDS }, (_, i) => ({ ...P, ask: `Prompt ${i}` }));

describe('past the obvious', () => {
  it('keeps a bank of distinct prompts', () => {
    const all = Object.values(gameData<Prompt[]>());
    expect(all.length).toBeGreaterThanOrEqual(80);
    const seen = new Set<string>();
    for (const set of all) for (const p of readPrompts(set)) seen.add(p.ask);
    expect(seen.size).toBe(all.length * ROUNDS);
  });

  it('finds every answer of a sample by its own name', () => {
    const all = Object.values(gameData<Prompt[]>());
    for (const p of all[0])
      p.answers.slice(0, 8).forEach((a, i) => {
        expect(find(p, nameOf(a))).toEqual({ kind: 'hit', rank: i });
      });
  });

  it('forgives spelling without confusing neighbors', () => {
    expect(edits('form', 'from', 2)).toBe(1);
    expect(find(P, '  FRANCE ')).toEqual({ kind: 'hit', rank: 0 });
    expect(find(P, "Côte d'Ivoire")).toEqual({ kind: 'hit', rank: 1 });
    expect(find(P, 'ivorycoast')).toEqual({ kind: 'hit', rank: 1 });
    expect(find(P, 'kazakstan')).toEqual({ kind: 'hit', rank: 2 });
    expect(find(P, 'frnace')).toEqual({ kind: 'hit', rank: 0 });
    expect(find(P, 'bahamas')).toEqual({ kind: 'hit', rank: 4 });
    expect(find(P, 'turkey')).toEqual({ kind: 'hit', rank: 6 });
    expect(find(P, 'iraq')).toEqual({ kind: 'other', name: 'Iraq' });
    expect(find(P, 'pera')).toEqual({ kind: 'hit', rank: 5 });
    expect(find(P, 'banana')).toEqual({ kind: 'miss' });
    const kings = { ...P, answers: ['Henry VIII', 'Henry V', 'Cork', 'Apples'] };
    expect(find(kings, 'henry 8')).toEqual({ kind: 'hit', rank: 0 });
    expect(find(kings, 'henry 5')).toEqual({ kind: 'hit', rank: 1 });
    expect(find(kings, 'apple')).toEqual({ kind: 'hit', rank: 3 });
    expect(find({ ...kings, strip: 'county' }, 'County Cork')).toEqual({ kind: 'hit', rank: 2 });
  });

  it('scores rarer answers higher', () => {
    expect(points(0, 50)).toBe(10);
    expect(points(25, 50)).toBeGreaterThan(50);
    expect(points(49, 50)).toBe(100);
    expect(points(50, 50)).toBe(50);
  });

  it('keeps the better of two answers', async () => {
    const m = await play(game, { daily: true, content: SET as any });
    expect(await m.view(0)).not.toHaveProperty('answers');
    expect(await m.refused(['answer', ' '])).toMatch(/Type/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    await m.move(['answer', 'zzz']);
    expect(m.state.note).toMatch(/isn't on our list/);
    expect(await m.refused(['answer', 'ZZZ'])).toMatch(/already tried/);
    await m.move(['answer', 'france']);
    expect(m.state.safe).toEqual({ name: 'France', points: 10 });
    expect(await m.refused(['answer', 'France'])).toMatch(/safe answer/);
    await m.move(['answer', 'peru']);
    expect(m.state.done[0].points).toBe(100);

    await m.move(['next']);
    await m.move(['answer', 'peru']);
    await m.move(['answer', 'france']);
    expect(m.state.done[1].points).toBe(100);

    await m.move(['next']);
    await m.move(['answer', 'france']);
    await m.move(['answer', 'iraq']);
    expect(m.state.note).toMatch(/doesn't fit/);
    await m.move(['answer', 'qqq']);
    expect(m.state.done[2]).toMatchObject({ points: 10, missed: 'qqq' });

    await m.move(['next']);
    for (const w of ['aaa', 'bbb', 'ccc']) await m.move(['answer', w]);
    expect(m.state.done[3].points).toBe(0);

    await m.move(['next']);
    await m.move(['pass']);
    expect(m.result).toEqual({ winners: [0], label: 'Scored 210 points' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('shares a daily set and lets a bot finish', async () => {
    const a = await play(game, { daily: true, day: '2027-01-01' });
    const b = await play(game, { daily: true, day: '2027-01-01', seed: 'other' });
    expect(a.state.ask).toBe(b.state.ask);
    await a.autoplay();
    expect(a.result?.winners).toEqual([0]);
  });
});

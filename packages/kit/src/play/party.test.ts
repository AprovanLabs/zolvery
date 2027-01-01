import { describe, expect, it } from 'vitest';
import { defineGame } from '../core';
import { chance } from '../runtime/chance';
import { play } from '../test';
import {
  addPoints,
  closeTurn,
  countMarks,
  fixMark,
  hiddenTime,
  partyGame,
  partyResult,
  partyRoster,
  promptBank,
  readMarks,
  readRoster,
  scoreTurn,
  seenPrompts,
  turnPoints,
  turnTaker,
  writePrompts,
} from './party';

const random = chance('cd'.repeat(32));
const list = (name: string, n: number) => Array.from({ length: n }, (_, i) => `${name} ${i}`);
const bank = promptBank([
  { id: 'a', name: 'Animals', figure: 'cat', prompts: list('Animal', 30) },
  { id: 'b', name: 'Food', prompts: [...list('Food', 20), 'Animal 0'] },
  {
    id: 'c',
    name: 'Leveled',
    prompts: [1, 2, 3].flatMap((level) => list(`L${level}`, 8).map((text) => ({ text, level }))),
  },
  { id: 'd', name: 'Apart', apart: true, prompts: list('Odd', 12) },
]);

describe('prompt bank', () => {
  it('reads decks and shares repeated prompts', () => {
    expect(bank.size).toBe(86);
    expect(bank.deck('b')!.ids).toContain(0);
    expect(bank.home(0).id).toBe('a');
    expect(bank.deck('a')!.figure).toBe('cat');
    expect(bank.mix.ids).toHaveLength(74);
    expect(bank.left([0, 1]).a).toBe(28);
    expect(bank.left([0], (p) => p < 5).a).toBe(4);
  });

  it('reads pairs, levels, and loose lines', () => {
    const pairs = promptBank('Kayak|Canoe\n\n  Tea|Coffee \n--- 2\nJam|Jelly|toast\nKayak|Canoe\n');
    expect(pairs.size).toBe(3);
    expect(pairs.text(0)).toBe('Kayak');
    expect(pairs.pair(1)).toEqual(['Tea', 'Coffee']);
    expect(pairs.pair(1, random).sort()).toEqual(['Coffee', 'Tea']);
    expect(pairs.fields(2)).toEqual(['Jam', 'Jelly', 'toast']);
    expect(pairs.level(2)).toBe(2);
    expect(pairs.draw('all', 5, random, { level: 2 })).toEqual([2]);
  });

  it('writes the plain format unchanged', () => {
    const decks = [
      { id: 'x', name: 'X', hint: 'h', prompts: ['Cat', 'Dog'] },
      { id: 'y', name: 'Y', hint: '', prompts: ['The cat'] },
    ];
    expect(writePrompts(decks)).toBe('== x|X|h\nCat\nDog\n== y|Y|\nThe cat=0\n');
  });

  it('draws distinct unseen prompts', () => {
    const seen = bank.draw('a', 25, random);
    const rest = bank.draw('a', 10, random, { seen });
    expect(rest).toHaveLength(5);
    expect(new Set([...seen, ...rest]).size).toBe(30);
    const mixed = bank.draw('mix', 9, random);
    expect(new Set(mixed.map((p) => bank.home(p).id)).size).toBe(3);
    expect(bank.draw('mix', 8, random, { level: 3 })).toHaveLength(8);
    expect(() => bank.draw('nope', 1, random)).toThrow();
  });
});

describe('roster', () => {
  it('checks and fills in names', () => {
    const r = readRoster({ kind: 'players', count: 3, names: [' Sam ', '', 'Sam'] });
    expect(r.names).toEqual(['Sam', 'Player 2', 'Sam 3']);
    expect(() => readRoster({ kind: 'players', count: 9 })).toThrow();
    expect(() => readRoster({ kind: 'teams', count: 2 }, { kinds: ['players'] })).toThrow();
    expect(() => readRoster({ kind: 'players', count: 2, names: ['x'.repeat(30)] })).toThrow();
    expect(() => readRoster(null)).toThrow();
  });

  it('rotates, scores, and names a winner', () => {
    const r = partyRoster({ kind: 'teams', count: 2 });
    expect(turnTaker(r, 3)).toBe(1);
    expect(partyResult(r).label).toBe('Tied at 0 points');
    addPoints(r, 1, 1);
    expect(partyResult(r)).toEqual({ winners: [0], label: 'Orange team wins with 1 point' });
    const all = partyRoster({ kind: 'together', count: 4 });
    addPoints(all, 3, 5);
    expect(partyResult(all, { goal: 8 })).toEqual({
      winners: [],
      label: '5 of 8 points',
      coop: 'lost',
    });
  });
});

describe('timed turns', () => {
  it('records, scores, and corrects', () => {
    const t = closeTurn('a', 0, [4, 5, 6, 7], readMarks('10x', 4, '10x'));
    expect(t.open).toBe(7);
    expect(countMarks(t.marks, '0')).toBe(1);
    expect(turnPoints(t)).toBe(0);
    expect(turnPoints(t, (p) => ({ got: p, foul: 0 }))).toBe(4);
    fixMark(t, 1);
    expect(t.marks).toBe('11x');
    expect(() => fixMark(t, 3)).toThrow();
    fixMark(t, 3, '10', '1');
    expect(t.prompts).toEqual([4, 5, 6, 7]);
    expect(seenPrompts([t]).size).toBe(4);
    expect(() => readMarks('2', 4)).toThrow();
    expect(() => readMarks('111', 2)).toThrow();
    expect(hiddenTime(random, [40, 60])).toBeGreaterThanOrEqual(40);
  });

  it('gives steals to the next side', () => {
    const r = partyRoster({ kind: 'teams', count: 2 });
    const t = closeTurn('a', 1, [4], '');
    fixMark(t, 0, '', 's1');
    scoreTurn(r, t);
    expect(r.scores).toEqual([1, 0]);
    fixMark(t, 0, '', 's1');
    expect(t.marks).toBe('1');
    fixMark(t, 0, '', 's1');
    expect(t).toMatchObject({ marks: '', open: 4 });
  });
});

describe('party game', () => {
  const party = partyGame({
    name: 'Act',
    description: 'Act it out.',
    bank,
    rounds: [1, 2],
    options: { mode: { label: 'Mode', options: ['many', 'one'] } },
    plan: (c) => (c.mode === 'one' ? { limit: 1, passes: 1 } : {}),
  });
  const game = defineGame(party.rules);

  it('plays through its turns', async () => {
    const m = await play(game);
    await m.move(['deal', { deck: 'a', roster: { kind: 'players', count: 2, names: ['Ana'] } }]);
    const dealt = m.state.stack;
    await m.move(['record', '110']);
    expect(m.state.roster.scores).toEqual([2, 0]);
    await m.move(['fix', 2]);
    expect(m.state.roster.scores).toEqual([3, 0]);
    expect(await m.refused(['deal', { deck: 'a', choices: { mode: 'one' } }])).toMatch(/same/);
    expect(await m.refused(['deal', { deck: 'a', choices: { toString: 1 } }])).toMatch(/choices/);
    await m.move(['deal', { deck: 'a' }]);
    expect(m.state.stack.some((p) => dealt.slice(0, 4).includes(p))).toBe(false);
    await m.move(['record', '1']);
    expect(await m.refused(['deal', { deck: 'a' }])).toMatch(/last/);
    await m.move(['finish']);
    expect(m.result?.label).toBe('Ana wins with 3 points');
  });

  it('holds a turn to its plan', async () => {
    const m = await play(game);
    await m.move(['deal', { deck: 'mix', choices: { mode: 'one' } }]);
    await m.refused(['record', '11']);
    await m.refused(['record', '001']);
    await m.move(['record', '01']);
    expect(m.state.turns[0].open).toBe(-1);
  });

  it('offers leveled prompts and steals', async () => {
    const drawn = partyGame({
      name: 'Draw',
      description: 'Draw it.',
      bank,
      plan: { levels: [1, 2, 3], steal: true },
      worth: (p) => ({ got: bank.level(p), steal: 1 }),
    });
    const m = await play(defineGame(drawn.rules));
    await m.move(['deal', { deck: 'c' }]);
    expect(m.state.stack.map(bank.level)).toEqual([1, 2, 3]);
    await m.refused(['record', '1']);
    await m.move(['record', { marks: '1', pick: 2 }]);
    expect(m.state.roster.scores).toEqual([3, 0]);
    await m.move(['fix', 0]);
    expect(m.state.turns[0].marks).toBe('');
    await m.move(['fix', 0]);
    expect(m.state.roster.scores).toEqual([0, 1]);
    await m.autoplay();
    expect(m.result).not.toBeNull();
  });

  it('deals from a pool of levels', async () => {
    const quick = partyGame({ name: 'Q', description: 'Q.', bank, plan: { pool: [2] } });
    const m = await play(defineGame(quick.rules));
    await m.move(['deal', { deck: 'c' }]);
    expect(new Set(m.state.stack.map(bank.level))).toEqual(new Set([2]));
  });

  it('finishes by itself', async () => {
    const m = await play(game);
    await m.autoplay();
    expect(m.result).not.toBeNull();
  });
});

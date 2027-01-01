import { describe, expect, it } from 'vitest';
import { defineGame } from '../core';
import { chance } from '../runtime/chance';
import { checkLimits, describeGroup, type GroupChoice, resolveGroup } from '../runtime/group';
import { play } from '../test';
import {
  addPoints,
  closeTurn,
  countMarks,
  fixMark,
  nameOf,
  partyGame,
  partyResult,
  partyRoster,
  passTurn,
  placeOf,
  promptBank,
  readMarks,
  regroup,
  scoreTurn,
  seenPrompts,
  takerName,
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

const limits = checkLimits(
  describeGroup({ players: [2, 8], scoring: ['players', 'teams', 'together'] }),
  {},
);
const group = (c: GroupChoice) => resolveGroup(limits, c);
const teams = () => partyRoster(group({ scoring: 'teams', players: ['Ana', 'Bo', 'Cy', 'Di'] }));

describe('roster', () => {
  it('keeps scores and turns when players join and leave', () => {
    const g = group({ players: ['Ana', 'Bo', 'Cy'] });
    const r = partyRoster(g);
    addPoints(r, 2, 5);
    passTurn(r);
    expect(r.names[turnTaker(r)]).toBe('Bo');
    regroup(r, resolveGroup(limits, { players: [g.players[0], g.players[2], { name: 'Di' }] }, g));
    expect(r.names).toEqual(['Ana', 'Cy', 'Di']);
    expect(r.scores).toEqual([0, 5, 0]);
    expect(r.names[turnTaker(r)]).toBe('Cy');
    expect(placeOf(r, 1)).toBe(-1);
    expect(nameOf(r, 1)).toBe('Bo');
    addPoints(r, placeOf(r, 1), 3);
    expect(r.scores).toEqual([0, 5, 0]);
    expect(() => partyRoster(undefined)).toThrow(/group/);
  });

  it('rotates, scores, and names a winner', () => {
    const r = teams();
    expect(turnTaker(r, 3)).toBe(1);
    expect(takerName(r)).toBe('Ana for Blue');
    passTurn(r);
    passTurn(r);
    expect(takerName(r)).toBe('Cy for Blue');
    expect(partyResult(r).label).toBe('Tied at 0 points');
    addPoints(r, 1, 1);
    expect(partyResult(r)).toEqual({ winners: [0], label: 'Orange wins with 1 point' });
    const all = partyRoster(group({ scoring: 'together' }));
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
  });

  it('gives steals to the next side', () => {
    const r = teams();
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
    const m = await play(game, { group: { players: ['Ana', ''] } });
    await m.move(['deal', 'a']);
    const dealt = m.state.stack;
    await m.move(['record', '110']);
    expect(m.state.roster.scores).toEqual([2, 0]);
    await m.move(['fix', 2]);
    expect(m.state.roster.scores).toEqual([3, 0]);
    await expect(m.regroup(undefined, { mode: 'one' })).rejects.toThrow(/same/);
    await expect(m.regroup(undefined, { toString: '1' })).rejects.toThrow(/Invalid/);
    await m.move(['deal', 'a']);
    expect(m.state.stack.some((p) => dealt.slice(0, 4).includes(p))).toBe(false);
    await m.move(['record', '1']);
    expect(await m.refused(['deal', 'a'])).toMatch(/last/);
    await m.move(['finish']);
    expect(m.result?.label).toBe('Ana wins with 3 points');
  });

  it('holds a turn to its plan', async () => {
    const m = await play(game, { settings: { mode: 'one' } });
    await m.move(['deal', 'mix']);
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
    const m = await play(defineGame(drawn.rules), { group: { players: 2 } });
    await m.move(['deal', 'c']);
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
    await m.move(['deal', 'c']);
    expect(new Set(m.state.stack.map(bank.level))).toEqual(new Set([2]));
  });

  it('gives a latecomer every turn', async () => {
    const m = await play(game, { group: { players: ['Ana', 'Bo'] } });
    await m.move(['deal', 'a']);
    await expect(m.regroup({ players: 3 })).rejects.toThrow(/Finish/);
    await m.move(['record', '1']);
    await m.regroup({ players: 3 });
    expect(party.length(m.state)).toBe(3);
    await m.move(['deal', 'a']);
    await m.move(['record', '1']);
    expect(party.done(m.state)).toBe(false);
    expect(takerName(m.state.roster)).toBe('Player 3');
    await m.regroup({ players: m.group.players.slice(0, 2) });
    expect(party.done(m.state)).toBe(true);
  });

  it('plays teams without names, keeping turns and scores as names come and go', async () => {
    const m = await play(game, { group: { scoring: 'teams' }, settings: { rounds: '2' } });
    expect(takerName(m.state.roster)).toBe('Blue');
    expect(party.length(m.state)).toBe(4);
    await m.move(['deal', 'a']);
    await m.move(['record', '11']);
    expect(takerName(m.state.roster)).toBe('Orange');
    await m.regroup({ players: ['Ana', 'Bo', 'Cy', 'Di'] });
    expect(takerName(m.state.roster)).toBe('Bo for Orange');
    await m.regroup({ players: [] });
    expect(takerName(m.state.roster)).toBe('Orange');
    expect(m.state.roster.scores).toEqual([2, 0]);
    expect(party.length(m.state)).toBe(4);
    for (let i = 0; i < 3; i++) {
      await m.move(['deal', 'a']);
      await m.move(['record', '']);
    }
    expect(party.done(m.state)).toBe(true);
    await m.move(['finish']);
    expect(m.result?.label).toBe('Blue wins with 2 points');
  });

  it('changes the turn length between turns', async () => {
    const open = partyGame({ name: 'O', description: 'O.', bank });
    const m = await play(defineGame(open.rules), { settings: { seconds: '30' } });
    expect(m.state.choices.seconds).toBe(30);
    await m.regroup(undefined, { seconds: '90' });
    expect(m.state.choices.seconds).toBe(90);
  });

  it('finishes by itself', async () => {
    const m = await play(game);
    await m.autoplay();
    expect(m.result).not.toBeNull();
  });
});

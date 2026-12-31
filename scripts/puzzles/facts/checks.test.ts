import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { find, type Prompt } from '../../../games/past-the-obvious/answers';
import type { Question } from '../../../games/rough-guess/numbers';
import { creditOf, factProblem, readCollection } from './bank';
import { keepPlaces, readDealt } from './dealt';
import { creditFor, readLedger, storedFigures } from './figures';
import { listProblems, readLists } from './lists';
import { agrees } from './working';

const text = readFileSync('scripts/puzzles/past-the-obvious.txt', 'utf8');

describe('answer lists', () => {
  it('are whole and agree with each other', () => {
    expect(listProblems(readLists(text))).toEqual([]);
  });

  it('catch a missing member, a missing capital, and a dropped tag', () => {
    const without = (a: string, b: string) => {
      expect(text).toContain(a);
      return listProblems(readLists(text.replace(a, b))).join('\n');
    };
    expect(without('Estonia #eu #ussr #ru #nato #union', 'Estonia #eu #ussr #ru #nato')).toMatch(
      /26 #union, expected 27[\s\S]*Tallinn and Estonia disagree/,
    );
    expect(without('Dodoma #af\n', '')).toMatch(/192 entries for 193 countries/);
    expect(without(' | Murder in Mesopotamia', '')).toMatch(/agatha: 65 entries, expected 66/);
  });

  it('reach players complete', () => {
    const all = readDealt<Prompt>('past-the-obvious').flat();
    const ask = (a: string) => all.find((p) => p.ask === a)!;
    const hit = (a: string, said: string) => find(ask(a), said).kind === 'hit';
    expect(ask('Name a member of the European Union').answers).toHaveLength(27);
    expect(ask('Name the capital of a European Union country').answers).toHaveLength(27);
    expect(ask('Name a national capital city').answers).toHaveLength(193);
    expect(ask('Name a novel by Agatha Christie').answers).toHaveLength(66);
    for (const c of ['Estonia', 'Latvia', 'Lithuania']) {
      expect(hit('Name a member of the European Union', c)).toBe(true);
      expect(hit('Name a European country outside the European Union', c)).toBe(false);
    }
    for (const c of ['Amsterdam', 'Jakarta', 'Kuala Lumpur', 'Jerusalem', 'Pretoria', 'Colombo'])
      expect(hit('Name a national capital city', c)).toBe(true);
  });
});

describe('working', () => {
  it('leads to every answer', () => {
    const all = readDealt<Question>('rough-guess').flat();
    expect(all.filter((q) => !agrees(q)).map((q) => q.ask)).toEqual([]);
    const saturn = all.find((q) => q.ask.includes('inside Saturn'))!;
    expect(saturn.answer).toBe(764);
  });

  it('catches working that gives another number', () => {
    const q = {
      ask: 'About how many chickens are alive?',
      answer: 26e9,
      steps: ['There are roughly three chickens per person.', 'Multiply by 8 billion people.'],
    };
    expect(agrees(q)).toBe(false);
    expect(agrees({ ...q, answer: 24e9 })).toBe(true);
  });
});

describe('figures', () => {
  const all = readCollection('figures');

  it('are all checked against a named source', () => {
    expect(all.length).toBeGreaterThan(0);
    for (const f of all) {
      expect(factProblem(f), f.id).toBeNull();
      expect(f, f.id).toMatchObject({ review: 'checked', used: 'rough-guess' });
      expect(f.url, f.id).toMatch(/^https:\/\//);
      expect(f.by, f.id).toBeTruthy();
      expect(['measure', 'place']).toContain(f.kind);
    }
    expect(new Set(all.map((f) => f.id)).size).toBe(all.length);
  });

  it('match the ledger', () => {
    const stored = storedFigures();
    const ledger = readLedger();
    expect(stored.size).toBe(ledger.length);
    for (const { fact } of ledger)
      expect(stored.get(fact.id.replace('figure:', '')), fact.id).toEqual({
        ...fact,
        checked: expect.any(String),
      });
  });

  it('credit every question', () => {
    const known = new Set([...all, ...readCollection('countries-2022')].map(creditOf));
    known.add('Arithmetic');
    for (const q of readDealt<Question>('rough-guess').flat())
      for (const c of q.source.split('; ')) expect(known.has(c), `${q.ask}: ${c}`).toBe(true);
    expect(creditFor([all[0], all[0]])).toBe(creditOf(all[0]));
  });
});

it('keeps dealt days in place', () => {
  const before = [
    ['a1', 'b1'],
    ['a2', 'b2'],
  ];
  const now = ['b2', 'a9', 'b9', 'a1'];
  expect(
    keepPlaces(
      before,
      now,
      (s) => s,
      (o, t) => o[0] === t[0],
    ),
  ).toEqual([
    ['a1', 'b9'],
    ['a9', 'b2'],
  ]);
  expect(keepPlaces(before, ['a1'], (s) => s)).toBeNull();
  const old = [['People of Peru in line', 'People of Chile in line']];
  const reworded = ['A line of everyone in Chile', 'A line of everyone in Peru'];
  expect(keepPlaces(old, reworded, (s) => s)).toEqual([[reworded[1], reworded[0]]]);
});

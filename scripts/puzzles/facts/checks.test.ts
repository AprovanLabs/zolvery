import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { find, type Prompt } from '../../../games/past-the-obvious/answers';
import type { Question } from '../../../games/rough-guess/numbers';
import { keepPlaces, readDealt } from './dealt';
import { listProblems, readLists } from './lists';
import { agrees, credit } from './working';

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

  it('labels recalled figures as approximate', () => {
    expect(credit('NASA')).toBe('Approximate figures after NASA');
    expect(credit('Arithmetic')).toBe('Arithmetic');
    const bank = 'World Bank, World Development Indicators 2022';
    expect(credit(bank)).toBe(bank);
    expect(readFileSync('games/rough-guess/rules.md', 'utf8')).not.toMatch(/public sources/);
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
});

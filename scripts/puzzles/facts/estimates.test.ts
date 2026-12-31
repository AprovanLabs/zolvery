import { beforeAll, describe, expect, it } from 'vitest';
import { type Question, ROUNDS, readQuestions } from '../../../games/rough-guess/numbers';
import { draftProblem } from '../../../packages/kit/src/platform/supply';
import { seeded } from '../trivia/wiki';
import { creditOf, factProblem, readCollection } from './bank';
import { readDealt } from './dealt';
import { drafted, estimates, INDICATORS } from './estimates';
import { agrees } from './working';

const measures = readCollection('measures');
const countries = readCollection('countries');
const all = [...measures, ...countries];
const count = (keys: string[]) => {
  const n = new Map<string, number>();
  for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1);
  return n;
};

describe('measured facts', () => {
  it('are valid, sourced, and confirmed', () => {
    expect(all.flatMap((f) => (factProblem(f) ? [`${f.id}: ${factProblem(f)}`] : []))).toEqual([]);
    expect(new Set(all.map((f) => f.id)).size).toBe(all.length);
    for (const f of all) {
      expect(f.kind).toBe('measure');
      expect(creditOf(f), f.id).toMatch(/\b20\d\d$/);
      if (f.source === 'wikidata') expect(f.confirm, f.id).toMatch(/^https:\/\/en\.wikipedia/);
    }
  });

  it('cover many indicators and countries under an open license', () => {
    const sets = new Set(countries.map((f) => f.set));
    expect(sets.size).toBeGreaterThanOrEqual(25);
    expect(new Set(countries.map((f) => f.subject)).size).toBeGreaterThanOrEqual(80);
    const known = new Set(INDICATORS.map((i) => i.set));
    for (const f of countries) {
      expect(known.has(f.set), f.id).toBe(true);
      expect(f).toMatchObject({ source: 'worldbank', license: 'CC BY 4.0' });
      expect(f.year).toBeGreaterThan(2010);
    }
  });
});

describe('estimates', () => {
  let made: ReturnType<typeof drafted>;
  let qs: Question[];
  beforeAll(async () => {
    made = drafted(all, await seeded('test'));
    qs = made.map((m) => m.draft.content as unknown as Question);
  });

  it('give at least 1,500 questions, one per fact', () => {
    expect(made.length).toBeGreaterThanOrEqual(1500);
    expect(new Set(made.map((m) => m.draft.id)).size).toBe(made.length);
    expect(new Set(qs.map((q) => q.ask)).size).toBe(made.length);
  });

  it('pass every check', () => {
    const byId = new Map(all.map((f) => [f.id, f]));
    const bad: string[] = [];
    for (const { draft: d } of made) {
      const q = d.content as unknown as Question;
      const f = byId.get(d.id)!;
      readQuestions(Array(ROUNDS).fill(q));
      const text = [q.ask, q.unit, ...q.steps, q.source].join(' ');
      if (
        draftProblem(d) ||
        !agrees(q) ||
        q.answer < 10 ||
        q.source !== creditOf(f) ||
        d.ask !== q.ask ||
        d.group !== q.topic ||
        d.level !== f.level ||
        !d.answer.endsWith(q.unit) ||
        d.detail !== `${q.steps.join(' ')} Source: ${q.source}` ||
        /https?:|www\.|[\p{C}]|\bthe the\b|\.\.|undefined/iu.test(text)
      )
        bad.push(`${d.id}: ${q.ask}`);
    }
    expect(bad).toEqual([]);
  });

  it('mix families and topics', () => {
    const first = made.slice(0, 500);
    const families = count(first.map((m) => m.family));
    expect(families.size).toBeGreaterThan(80);
    expect(Math.max(...families.values())).toBeLessThanOrEqual(40);
    expect(Math.max(...count(first.map((m) => m.set)).values())).toBeLessThanOrEqual(40);
    expect(new Set(first.map((m) => m.draft.group)).size).toBeGreaterThanOrEqual(9);
  });

  it('repeat no built-in question', () => {
    const old = new Set(
      readDealt<Question>('rough-guess')
        .flat()
        .map((q) => q.ask),
    );
    expect(qs.filter((q) => old.has(q.ask))).toEqual([]);
  });

  it('are the same for the same seed and stop at the limit', async () => {
    const some = estimates(all, await seeded('test'), 50);
    expect(some).toEqual(made.slice(0, 50).map((m) => m.draft));
    expect(estimates(all, await seeded('other'), 50)).not.toEqual(some);
  });

  it('skip facts that are taken, rejected, or unknown', async () => {
    const [a, b, c] = all;
    const out = estimates(
      [
        { ...a, used: 'rough-guess' },
        { ...b, review: 'rejected' },
        { ...c, set: 'nothing' },
      ],
      await seeded('test'),
    );
    expect(out).toEqual([]);
  });
});

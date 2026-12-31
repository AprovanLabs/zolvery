import { describe, expect, it } from 'vitest';
import { unpair } from '../../../games/close-in-meaning/codec';
import {
  away,
  DAYS,
  hintFor,
  indexOf,
  readPuzzle,
  wordAt,
} from '../../../games/close-in-meaning/meaning';
import { draftProblem } from '../../../packages/kit/src/platform/supply';
import { seeded } from '../trivia/wiki';
import { adapted, readBank } from './adapters';
import { type Fact, factProblem, readCollection } from './bank';
import { candidates, wordDrafts, wordLists } from './words';

const problems = (facts: Fact[]) =>
  facts.flatMap((f) => {
    const bad = factProblem(f);
    return bad ? [`${f.id}: ${bad}`] : [];
  });

describe('adapted facts', () => {
  const all = adapted();
  const one = (id: string) => all.find((f) => f.id === id)!;

  it('are valid, unique, and marked as used', () => {
    expect(problems(all)).toEqual([]);
    expect(new Set(all.map((f) => f.id)).size).toBe(all.length);
    expect(new Set(all.map((f) => f.used))).toEqual(
      new Set([
        'past-the-obvious',
        'either-side',
        'close-in-meaning',
        'name-the-flag',
        'crowflight',
      ]),
    );
    expect(all.filter((f) => f.used === 'close-in-meaning')).toHaveLength(DAYS);
  });

  it('tell written facts from fetched ones', () => {
    for (const f of all) expect(f.review).toBe(f.source === 'zolvery' ? 'unchecked' : 'checked');
    expect(one('past-the-obvious:countries:france').source).toBe('zolvery');
    expect(one('past-the-obvious:presidents:abraham-lincoln')).toMatchObject({
      source: 'wikidata',
      value: 1861,
    });
    expect(one('past-the-obvious:scotus:james-iredell').source).toBe('zolvery');
    expect(one('either-side:peaks:mount-everest')).toMatchObject({
      kind: 'measure',
      unit: 'm',
      source: 'zolvery',
    });
    expect(one('name-the-flag:fr')).toMatchObject({ subject: 'France', license: 'MIT', level: 1 });
    expect(one('crowflight:europe:paris')).toMatchObject({ kind: 'place', source: 'naturearth' });
  });

  it('join the stored facts without clashing', () => {
    expect(readBank().length).toBeGreaterThan(all.length);
  });
});

describe('new secret words', () => {
  const words = readCollection('words');

  it('come from the vocabulary and repeat no built-in secret', () => {
    const old = new Set(wordLists().secrets);
    const list = candidates().map(([w]) => w);
    expect(new Set(list).size).toBe(list.length);
    expect(list.filter((w) => indexOf(w) < 0 || old.has(w))).toEqual([]);
    expect(problems(words)).toEqual([]);
    expect(words.length).toBeGreaterThan(0);
    expect(words.every((f) => f.id === `word:${f.subject}` && !old.has(f.subject))).toBe(true);
  });

  it('draft puzzles the game can read', async () => {
    const drafts = wordDrafts([...words, ...adapted()], await seeded('test'));
    expect(drafts).toHaveLength(words.length);
    expect(new Set(drafts.map((d) => d.id)).size).toBe(drafts.length);
    for (const d of drafts) {
      expect(draftProblem(d)).toBeNull();
      const p = readPuzzle(d.content);
      expect(d.answer).toBe(p.word);
      const first = wordAt(unpair(p.near, 0));
      expect(away(p, first)).toBe(1);
      expect(d.detail).toContain(first);
      expect(hintFor(p, 1e9, [], 100)).toBeTruthy();
    }
  });
});

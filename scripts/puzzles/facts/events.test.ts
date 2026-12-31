import { describe, expect, it } from 'vitest';
import { readEvents } from '../../../games/name-the-year/years';
import { draftProblem, pickDay } from '../../../packages/kit/src/platform/supply';
import { seeded } from '../trivia/wiki';
import { collections, factProblem, readCollection, stored, usable } from './bank';
import { itemOf } from './check-events';
import { readDealt } from './dealt';
import { EVENTS, phrase } from './events';
import { confirms, tidy } from './gather-events';
import { repeats, yearDrafts } from './years';

describe('fact bank', () => {
  it('holds only valid facts', () => {
    expect(collections().length).toBeGreaterThan(0);
    const all = stored();
    expect(all.flatMap((f) => (factProblem(f) ? [`${f.id}: ${factProblem(f)}`] : []))).toEqual([]);
    const ids = new Set(all.map((f) => f.id));
    expect(ids.size).toBe(all.length);
  });
});

describe('events', () => {
  const old = readCollection('events-builtin');
  const fresh = readCollection('events');

  it('keep the built-in events', () => {
    const dealt = readDealt<{ event: string }>('name-the-year').flat();
    const known = new Set(old.map((f) => f.text?.event));
    expect(dealt.filter((e) => !known.has(e.event))).toEqual([]);
  });

  it('repeat nothing built in', () => {
    const taken = new Set(old.map(itemOf));
    expect(fresh.filter((f) => taken.has(itemOf(f)) || repeats(f, old)).map((f) => f.id)).toEqual(
      [],
    );
    const sets = new Set(EVENTS.map((e) => e.id));
    expect(sets.size).toBe(EVENTS.length);
    expect(fresh.filter((f) => !sets.has(f.set) || !phrase(f)).map((f) => f.id)).toEqual([]);
  });

  it('draft days that mix eras', async () => {
    const drafts = yearDrafts(fresh.filter(usable), await seeded('test'), 100);
    expect(drafts).toHaveLength(100);
    expect(new Set(drafts.map((d) => d.ask)).size).toBe(100);
    for (const d of drafts) expect(draftProblem(d)).toBeNull();
    const day = pickDay(drafts.slice(0, 60), 5);
    expect(new Set(day.map((d) => d.band)).size).toBe(5);
    expect(readEvents(day.map((d) => d.content))).toHaveLength(5);
  });

  it('read dates carefully', () => {
    expect(tidy('1994 film by Quentin Tarantino')).toBe('film by Quentin Tarantino');
    expect(tidy('English physicist (1643–1727)')).toBe('English physicist');
    expect(tidy('operating system released in 2009')).toBe('operating system');
    expect(tidy('battle of the War of 1812')).toBe('');
    expect(confirms('The bridge opened in 1937.', 1937, /open/)).toBe(true);
    expect(confirms('It cost 1,937 dollars.', 937)).toBe(false);
    expect(confirms('Planned in 1930. It opened later.', 1930, /open/)).toBe(false);
  });
});

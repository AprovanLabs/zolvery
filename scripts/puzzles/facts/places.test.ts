import { describe, expect, it } from 'vitest';
import { type Place, promptOf, REGIONS, readPlaces } from '../../../games/mark-the-map/places';
import { draftProblem } from '../../../packages/kit/src/platform/supply';
import { distanceKm } from '../../../packages/kit/src/play/geo';
import { unzip } from '../sources';
import { seeded } from '../trivia/wiki';
import { factProblem, readCollection, slug, usable } from './bank';
import { readDealt } from './dealt';
import { along, cleanName, core, people, regionOf, tidy } from './gather-places';
import { at, BOUNDS, checkPlaces, placeDrafts, placeOf, whereFor, within } from './places';

const old = readCollection('places-builtin');
const fresh = readCollection('places');
const ZIP =
  'UEsDBBQAAAAIABmjn11zP2iJEgAAAEEAAAAFAAAAYS50eHTLSM3JyVcoyElMTi1WyCCDAwBQSwECFAMUAAAACAAZo59dcz9oiRIAAABBAAAABQAAAAAAAAAAAAAAgAEAAAAAYS50eHRQSwUGAAAAAAEAAQAzAAAANQAAAAAA';

describe('places', () => {
  it('keep the built-in places', () => {
    expect(Object.keys(BOUNDS).sort()).toEqual(Object.keys(REGIONS).sort());
    expect(old.length).toBeGreaterThan(1000);
    expect(old.filter((f) => f.used !== 'mark-the-map' || factProblem(f))).toEqual([]);
    const known = new Set(old.map((f) => `${f.set}:${f.subject}`));
    const dealt = readDealt<Place>('mark-the-map').flat(2);
    expect(dealt.filter((p) => !known.has(`${p.region}:${p.name}`))).toEqual([]);
  });

  it('spread new places over every region', async () => {
    expect(fresh.length).toBeGreaterThanOrEqual(1500);
    expect(fresh.filter((f) => factProblem(f) || !f.confirm || !f.text?.fact)).toEqual([]);
    checkPlaces(fresh.map(placeOf), await seeded('test'));
    for (const r of Object.keys(REGIONS)) {
      const mine = fresh.filter((f) => f.set === r);
      expect(mine.length).toBeGreaterThanOrEqual(100);
      expect(new Set(mine.map((f) => f.level)).size).toBe(3);
    }
    expect(fresh.filter((f) => !within(f.set, at(f), 0.01))).toEqual([]);
    expect(fresh.filter((f) => f.set === 'usa' && f.more?.country !== 'United States')).toEqual([]);
  });

  it('stay clear of each other and of built-in places', () => {
    const all = [...old, ...fresh];
    expect(new Set(all.map((f) => f.id)).size).toBe(all.length);
    const names = new Set(old.map((f) => slug(f.subject)));
    for (const f of fresh) {
      expect(names.has(slug(f.subject))).toBe(false);
      names.add(slug(f.subject));
    }
    const close: string[] = [];
    const sorted = all.map((f) => ({ f, p: at(f) })).sort((a, b) => a.p.lat - b.p.lat);
    sorted.forEach((a, i) => {
      for (let j = i + 1; j < sorted.length && sorted[j].p.lat - a.p.lat < 0.2; j++) {
        const b = sorted[j];
        // Rounding to a hundredth of a degree can shave a little off.
        if (!(a.f.used && b.f.used) && distanceKm(a.p, b.p) < 13)
          close.push(`${a.f.subject} / ${b.f.subject}`);
      }
    });
    expect(close).toEqual([]);
  });

  it('draft questions that mix regions', async () => {
    const random = await seeded('test');
    const pool = fresh.filter(usable);
    const drafts = placeDrafts(pool, random);
    expect(drafts).toHaveLength(pool.length);
    expect(new Set(drafts.map((d) => d.id)).size).toBe(drafts.length);
    for (const d of drafts) expect(draftProblem(d)).toBeNull();
    expect(new Set(drafts.slice(0, 20).map((d) => d.group)).size).toBe(10);
    const day = readPlaces(
      drafts.slice(0, 5).map((d) => d.content),
      random,
      true,
      0,
    );
    expect(day.map(promptOf)).toEqual(drafts.slice(0, 5).map((d) => d.ask));
    expect(placeDrafts(pool, random, 50)).toHaveLength(50);
    expect(() => placeDrafts([{ ...pool[0], set: 'nowhere' }], random)).toThrow();
  });

  it('assign regions by country', () => {
    expect(regionOf('US', { lat: 42.9, lon: -78.9 })).toBe('usa');
    expect(regionOf('CA', { lat: 43.7, lon: -79.4 })).toBeUndefined();
    expect(regionOf('MX', { lat: 31.7, lon: -106.5 })).toBe('latin');
    expect(regionOf('TR', { lat: 41, lon: 29 })).toBe('mideast');
    expect(regionOf('ID', { lat: -4, lon: 137 })).toBe('oceania');
    expect(whereFor('Mexico City', 'Mexico')).toBeUndefined();
    expect(whereFor('Lyon', 'France')).toBe('France');
  });

  it('word facts and names plainly', () => {
    expect(people(1_234_567)).toBe('1.2 million');
    expect(people(48_300)).toBe('48,000');
    expect(along('DE', { lat: 53.5, lon: 10 })).toBe('northern');
    expect(along('DE', { lat: 51, lon: 10 })).toBe('central');
    expect(along('CO', { lat: 5, lon: -74 })).toBeUndefined();
    expect(tidy('medieval fortress in Spain')).toBe('A medieval fortress in Spain.');
    expect(tidy('Wikimedia list article')).toBe('');
    expect(cleanName('Austin, Texas', true)).toBe('Austin');
    expect(cleanName('Mount Hood (Oregon)')).toBe('Mount Hood');
    expect(cleanName('Castle')).toBe('');
    expect(core('Zion National Park')).toBe('zion');
  });

  it('read a zip archive', () => {
    expect(unzip(Buffer.from(ZIP, 'base64'))).toBe('hello places '.repeat(5));
    expect(() => unzip(Buffer.from('nope'))).toThrow();
  });
});

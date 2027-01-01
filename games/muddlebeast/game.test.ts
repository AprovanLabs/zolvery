// Tests that run matches or check scenes are in scripts/puzzles/muddlebeast.test.ts.
import { describe, expect, it } from 'vitest';
import { textProblem, whim } from 'zolvery';
import { assemble, type Build, extra, KINDS, PARTS, part, partsOf } from './beast';
import {
  buildProblem,
  dayFor,
  EXAMPLES,
  invent,
  makeDay,
  met,
  promptAt,
  promptCount,
  readDay,
  sameBuild,
  type Tray,
  wear,
} from './day';
import { bounds } from './outline';
import { poseFor } from './poses';
import { TRAITS, type Trait } from './traits';
import { ANY_WORDS, WORDS } from './words';

const ALL = Object.fromEntries(KINDS.map((k) => [k, PARTS[k].map((p) => p.id)])) as Tray;
const fits = (s: string) => textProblem(s, { longest: 600, words: 120 });

describe('parts', () => {
  it('has many parts with their own ids', () => {
    const all = KINDS.flatMap((k) => PARTS[k]);
    expect(all.length).toBeGreaterThanOrEqual(60);
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const p of all) {
      expect(fits(`It ${p.does}.`)).toBe(null);
      expect(p.cost).toBeGreaterThan(0);
    }
  });

  it('gives every body both wings', () => {
    for (const w of ['wings', 'batwings', 'buzz'])
      for (const b of ALL.body) {
        const bare: Build = { body: b, legs: 'paws', eyes: 'beads', extras: [] };
        const n = extra[w].art.length;
        // Wings are drawn first, the far one and then the near one.
        const art = assemble({ ...bare, extras: [w] });
        const [far, near] = [bounds(art.slice(0, n)), bounds(art.slice(n, 2 * n))];
        const [l, t, r] = bounds(assemble(bare));
        expect(near[0]).toBeLessThan(l - 20);
        expect(far[2]).toBeGreaterThan((l + r) / 2);
        // The far wing shows past the front or above the back.
        expect(far[2] > r + 20 || far[1] < t - 20).toBe(true);
      }
  });

  it('poses a creature for what it does', () => {
    const b: Build = { body: 'puff', legs: 'webbed', eyes: 'beads', extras: [] };
    const pose = (x: string[], needs: Trait[], place: 'sea' | 'swamp' = 'swamp') =>
      poseFor(partsOf({ ...b, extras: x }), needs, place);
    expect(pose(['batwings'], ['fly', 'cool']).lift).toBeGreaterThan(30);
    expect(pose([], ['swim', 'loud'], 'sea').how).toBe('swim');
    expect(pose([], ['swim', 'loud']).how).toBe('wade');
    expect(pose(['snout'], ['dig', 'dry']).how).toBe('dig');
    expect(pose([], ['warm', 'cozy']).how).toBe('stand');
  });

  it('keeps one extra in each spot', () => {
    const b: Build = { body: 'puff', legs: 'paws', eyes: 'beads', extras: ['tophat', 'curl'] };
    expect(wear(b, 'extra', 'crown').extras).toEqual(['curl', 'crown']);
    expect(wear(b, 'extra', 'curl').extras).toEqual(['tophat']);
    expect(wear(b, 'legs', 'skis').legs).toBe('skis');
    expect(buildProblem({ ...b, extras: ['tophat', 'crown'] }, ALL)).toMatch(/each spot/);
    expect(buildProblem({ ...b, extras: ['tophat', 'curl', 'wings', 'beak'] }, ALL)).toMatch(/3/);
    expect(buildProblem({ ...b, extras: ['wings', 'fan', 'horn'] }, ALL)).toMatch(/over/);
  });
});

describe('days', () => {
  it('has clean words for every trait', () => {
    for (const t of Object.keys(TRAITS) as Trait[])
      for (const w of WORDS[t].flat()) expect(textProblem(w, { words: 1, longest: 16 })).toBe(null);
    for (const w of ANY_WORDS.flat()) expect(textProblem(w, { words: 1, longest: 16 })).toBe(null);
  });

  it('gives each prompt a creature that meets its needs', () => {
    const seen = new Set<string>();
    for (let i = 0; i < promptCount; i++) {
      const p = promptAt(i);
      expect(buildProblem(p.star, ALL)).toBe(null);
      expect(met(p.star, p.needs)).toEqual(p.needs);
      seen.add(p.habitat);
    }
    expect(seen.size).toBe(promptCount);
  });

  it('makes playable days', () => {
    for (let i = 0; i < promptCount; i += 6) {
      const d = readDay(makeDay(i, 100 + i));
      expect(d.examples.length).toBe(EXAMPLES);
      d.examples.forEach((e, n) => {
        expect(d.examples.slice(0, n).some((o) => sameBuild(o, e))).toBe(false);
      });
      const offered = KINDS.flatMap((k) => d.tray[k]);
      for (const t of d.needs)
        expect(offered.filter((id) => part[id].traits.includes(t)).length).toBeGreaterThan(1);
      let n = 0;
      expect(
        buildProblem(
          invent(d.tray, d.needs, () => whim(i, ++n)),
          d.tray,
        ),
      ).toBe(null);
    }
  });

  it('rotates from day to day', () => {
    expect(dayFor('2027-01-01').habitat).not.toBe(dayFor('2027-01-02').habitat);
  });

  it('refuses broken content', () => {
    const d = dayFor('2027-01-01');
    expect(() => readDay(null)).toThrow(/Content/);
    expect(() => readDay({ ...d, place: 'mars' })).toThrow(/place/);
    expect(() => readDay({ ...d, tray: { ...d.tray, body: ['paws', 'puff'] } })).toThrow(/tray/);
    expect(() => readDay({ ...d, first: ['two words', 'Ok'] })).toThrow(/Names/);
    expect(() => readDay({ ...d, examples: [] })).toThrow(/examples/);
  });
});

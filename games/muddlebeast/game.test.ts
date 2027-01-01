import { describe, expect, it } from 'vitest';
import { type Entry, textProblem, whim } from 'zolvery';
import { checkEntry, entryTexts } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { type Build, extra, KINDS, PARTS, part, portrait, thumb } from './beast';
import {
  BUDGET,
  buildProblem,
  costOf,
  type Day,
  dayFor,
  entryOf,
  invent,
  makeDay,
  met,
  promptAt,
  promptCount,
  readDay,
  type Tray,
  wear,
} from './day';
import { game } from './game';
import { PLACE_IDS } from './places';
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

  it('draws every part', () => {
    for (const k of KINDS) for (const id of ALL[k]) checkEntry({ scene: thumb(k, id) }, 'pick');
  });

  it('draws every part on some body', () => {
    ALL.extra.forEach((x, i) => {
      const b: Build = {
        body: ALL.body[i % ALL.body.length],
        legs: ALL.legs[i % ALL.legs.length],
        eyes: ALL.eyes[(i * 3) % ALL.eyes.length],
        extras: [x],
      };
      const scene = portrait(b, PLACE_IDS[i % PLACE_IDS.length]);
      checkEntry({ scene }, 'pick');
      expect(JSON.stringify(scene).length).toBeLessThan(6000);
    });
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
      expect(d.examples.length).toBe(4);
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
      for (const t of entryTexts(entryOf(d.examples[0], d) as any)) expect(fits(t)).toBe(null);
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

describe('Muddlebeast', () => {
  it('enters a field-guide card', async () => {
    const m = await play(game, { day: '2027-01-01' });
    const v = await m.view(0);
    expect(v.day.examples).toEqual([]);
    expect(costOf(v.start)).toBeLessThanOrEqual(BUDGET);
    const name = `${v.day.first[1]} ${v.day.second[2]}`;
    await m.move(['submit', { ...v.start, name }]);
    expect(m.result?.winners).toEqual([0]);
    const [e] = (await m.entries()) as any[];
    const entry = e.entry as Entry;
    expect(entry.title).toBe(name);
    expect(entry.caption).toContain(v.day.habitat);
    expect(entry.scene?.shapes.length).toBeGreaterThan(5);
    expect(e.examples.length).toBe(4);
  });

  it('refuses parts and names from elsewhere', async () => {
    const m = await play(game);
    const { start, day } = await m.view(0);
    const name = `${day.first[0]} ${day.second[0]}`;
    const other = ALL.body.find((id) => !day.tray.body.includes(id))!;
    expect(await m.refused(['submit', { ...start, body: other, name }])).toMatch(/tray/);
    expect(await m.refused(['submit', { ...start, name: 'Free Text' }])).toMatch(/name/);
    expect(await m.refused(['submit', null])).toMatch(/creature/);
  });

  it('refuses overspending', async () => {
    const d: Day = dayFor('2027-01-01');
    const costly = ['propeller', 'rocket', 'fan'];
    const tray = { ...d.tray, extra: [...new Set([...d.tray.extra, ...costly])] };
    const m = await play(game, { content: { ...d, tray } as any });
    const { start } = await m.view(0);
    expect(new Set(costly.map((x) => extra[x].spot)).size).toBe(3);
    const name = `${d.first[0]} ${d.second[0]}`;
    expect(await m.refused(['submit', { ...start, extras: costly, name }])).toMatch(/over/);
  });

  it('starts players differently', async () => {
    const starts = new Set<string>();
    for (const player of ['a', 'b', 'c', 'd']) {
      const v = await (await play(game, { player })).view(0);
      starts.add(JSON.stringify([v.start, v.words]));
    }
    expect(starts.size).toBeGreaterThan(1);
  });

  it('lets the bot finish, and shows examples after practice', async () => {
    const m = await play(game);
    await m.autoplay();
    expect((await m.entries()).length).toBe(1);
    const p = await play(game, { daily: false });
    await p.autoplay();
    expect(await p.entries()).toEqual([]);
    expect((await p.view(0)).day.examples.length).toBe(4);
  });
});

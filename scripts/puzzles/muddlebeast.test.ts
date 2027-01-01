// Checks that need the rules engine. They live outside the game because
// compiling them with it in the server's compiler leaves too little memory.
import { describe, expect, it } from 'vitest';
import { type Entry, textProblem } from 'zolvery';
import { checkEntry, entryProblem, entryTexts } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import {
  type Build,
  extra,
  KINDS,
  PARTS,
  part,
  portrait,
  thumb,
} from '../../games/muddlebeast/beast';
import {
  BUDGET,
  costOf,
  type Day,
  dayFor,
  entryOf,
  makeDay,
  promptAt,
  promptCount,
  readDay,
  type Tray,
} from '../../games/muddlebeast/day';
import { game } from '../../games/muddlebeast/game';
import { PLACE_IDS } from '../../games/muddlebeast/places';
import { ANY_WORDS, WORDS } from '../../games/muddlebeast/words';

const ALL = Object.fromEntries(KINDS.map((k) => [k, PARTS[k].map((p) => p.id)])) as Tray;

describe('scenes', () => {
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
      const scene = portrait(b, PLACE_IDS[i % PLACE_IDS.length], part[x].traits);
      checkEntry({ scene }, 'pick');
      expect(JSON.stringify(scene).length).toBeLessThan(6000);
    });
  });

  it('draws crowded creatures on every body', () => {
    ALL.body.forEach((b, i) => {
      const extras = [
        ['pack', 'brush', 'claws'],
        ['umbrella', 'balloon', 'snorkel'],
        ['cape', 'anchor', 'scarf'],
        ['spikes', 'fan', 'antlers'],
      ][i % 4];
      const scene = portrait({ body: b, legs: 'paws', eyes: 'trio', extras }, 'cliff', [
        'glow',
        'quick',
      ]);
      checkEntry({ scene }, 'pick');
    });
  });
});

describe('entries', () => {
  it('passes the screen for entries with any name', () => {
    const lists = [ANY_WORDS, ...Object.values(WORDS)];
    const first = new Set(lists.flatMap((l) => l[0]));
    const second = new Set(lists.flatMap((l) => l[1]));
    for (let i = 0; i < promptCount; i++) {
      const p = promptAt(i);
      expect(entryProblem({ title: p.habitat, text: p.problem })).toBe(null);
      for (const w of p.first) first.add(w);
      for (const w of p.second) second.add(w);
    }
    for (const a of first) {
      const bad = [...second].filter((b) => entryProblem(`${a} ${b}`));
      expect(bad.map((b) => `${a} ${b}`)).toEqual([]);
    }
    const all = KINDS.flatMap((k) => PARTS[k]);
    for (const p of all) {
      expect(entryProblem(`It ${p.does} and ${p.does}.`)).toBe(null);
      expect(entryProblem(`${p.name.toLowerCase()}, ${p.name.toLowerCase()}`)).toBe(null);
    }
  });

  it('makes entries that fit', () => {
    for (let i = 0; i < promptCount; i += 6) {
      const d = readDay(makeDay(i, 100 + i));
      for (const t of entryTexts(entryOf(d.examples[0], d) as any))
        expect(textProblem(t, { longest: 600, words: 120 })).toBe(null);
    }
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
    expect(e.prompt).toEqual({ title: v.day.habitat, text: v.day.problem });
    expect(entry.scene?.shapes.length).toBeGreaterThan(5);
    expect(e.examples.length).toBe(8);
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
    expect((await p.view(0)).day.examples.length).toBe(8);
  });
});

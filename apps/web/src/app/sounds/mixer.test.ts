import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { isSoundName, MATERIALS, SHAPED } from 'zolvery/runtime';
import { gate, HEADROOM, INDEX, keyOf, limitCurve, MIX, packOf, shiftOf, touch } from './mixer';
import index from './packs.json';
import { clips, sources } from './sources.json';

const here = import.meta.dirname;
const kit = readFileSync(join(here, '../../../../../packages/kit/src/ui/sounds.ts'), 'utf8');
const named = (group: string) =>
  [...new RegExp(`type ${group} =([^;]+);`).exec(kit)![1].matchAll(/'(\w+)'/g)].map((m) => m[1]);

it('has a recording for every name in the kit, and a name for every recording', () => {
  const groups = [...kit.matchAll(/type (\w+Sound) =/g)].map((m) => m[1]);
  const names = groups.flatMap(named);
  expect(new Set(names).size).toBe(names.length);
  expect(names.filter((n) => !isSoundName(n))).toEqual([]);
  expect(named('Material')).toEqual(MATERIALS);
  const shaped = MATERIALS.slice(1).flatMap((m) => SHAPED.map((s) => `${s}.${m}`));
  expect([...INDEX.keys()].sort()).toEqual([...names, ...shaped].sort());
  expect(Object.keys(index.loops).sort()).toEqual(named('LoopSound').sort());
});

it('keeps takes apart inside each pack', () => {
  for (const pack of Object.values(index)) {
    let end = 0.2;
    for (const e of Object.values(pack) as { c: number[][] }[])
      for (const [from, length] of e.c) {
        expect(from).toBeGreaterThanOrEqual(end);
        expect(length).toBeGreaterThan(0);
        end = from + length;
      }
  }
});

it('stays small to download', () => {
  const files = readdirSync(here).filter((f) => f.endsWith('.mp3'));
  expect(files.sort()).toEqual(
    Object.keys(index)
      .map((p) => `${p}.mp3`)
      .sort(),
  );
  const size = (f: string) => statSync(join(here, f)).size;
  expect(size('core.mp3')).toBeLessThan(150_000);
  expect(files.reduce((n, f) => n + size(f), 0)).toBeLessThan(1_000_000);
});

it('records a public domain source for every clip', () => {
  expect(Object.keys(clips).sort()).toEqual([...INDEX.keys()].sort());
  const known = sources as Record<string, { license: string; url: string; author: string }>;
  const used = new Set(Object.values(clips).flat());
  for (const list of Object.values(clips)) expect(list.length).toBeGreaterThan(0);
  expect([...used].sort()).toEqual(Object.keys(known).sort());
  for (const s of Object.values(known)) {
    expect(s.license).toBe('CC0-1.0');
    expect(s.url).toMatch(/^https:\/\//);
    expect(s.author).toBeTruthy();
  }
});

it('finds materials and packs', () => {
  expect(keyOf('place', 'glass')).toBe('place.glass');
  expect(keyOf('place', 'wood')).toBe('place');
  expect(keyOf('win', 'glass')).toBe('win');
  expect(packOf('stone')).toBe('stone');
  expect(packOf('wood')).toBe('core');
  expect(packOf('nothing')).toBeUndefined();
});

it('corrects for decoders that pad the start', () => {
  const x = new Float32Array(8000);
  expect(shiftOf(x, 32000)).toBe(0);
  x[Math.round(0.13 * 32000)] = -0.7;
  expect(shiftOf(x, 32000)).toBeCloseTo(0.025, 3);
});

it('plays softer touches quieter and duller', () => {
  expect(touch(0.3).gain).toBeLessThan(touch(0.8).gain);
  expect(touch(0.3).cutoff).toBeLessThan(touch(0.8).cutoff);
  expect(touch(1)).toEqual({ gain: 1, cutoff: 0 });
});

it('limits loud mixes and leaves ordinary levels alone', () => {
  const curve = limitCurve();
  const at = (x: number) => curve[Math.round(((x / HEADROOM + 1) / 2) * (curve.length - 1))];
  expect(at(0)).toBe(0);
  expect(at(0.25)).toBeCloseTo(0.25, 3);
  expect(at(-0.25)).toBeCloseTo(-0.25, 3);
  expect(at(1)).toBeGreaterThan(at(0.6));
  expect(Math.max(...curve)).toBeLessThanOrEqual(0.9);
  expect(Math.min(...curve)).toBeGreaterThanOrEqual(-0.9);
});

it('limits repeats and bursts', () => {
  const admit = gate();
  expect(admit('hit', 0)).toBe(true);
  expect(admit('hit', 0.01)).toBe(false);
  expect(admit('hit', 0.1)).toBe(true);
  let n = 2;
  for (let i = 0; i < 50; i++) if (admit(`s${i}`, 0.5)) n++;
  expect(n).toBe(MIX.perSecond);
  expect(admit('late', 2)).toBe(true);
});

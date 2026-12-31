// Regions of Missing Countries. `regions/<id>` is read by the rules and
// `maps/<id>` by the view.
import type { MapChart } from 'zolvery';

export const GONE = 5;
export const MISSES = 5;

export type Place = {
  id: string;
  /** "Name|alias" */
  name: string;
  /** 0 stays on the map; otherwise 1 (hard) to 3 (easy). */
  level: number;
  near: string[];
};
export type Region = { id: string; title: string; kind: string; places: Place[] };
/** What the rules load: the region, and every other name a player might try. */
export type Content = [Region, string[]];

/** A map whose `land` is the ground around the region. */
export type Chart = MapChart & {
  /** Outline and label point of each place. */
  shapes: Record<string, [path: string, x: number, y: number]>;
};

export const REGIONS: Record<string, string> = {
  'west-europe': 'Western Europe',
  'east-europe': 'Eastern Europe',
  'north-africa': 'North and West Africa',
  'south-africa': 'Central and Southern Africa',
  'middle-east': 'Middle East and Central Asia',
  'east-asia': 'South and East Asia',
  'central-america': 'Central America and Caribbean',
  'south-america': 'South America',
  'us-west': 'Western US',
  'us-east': 'Eastern US',
};

export function readContent(v: unknown): Content {
  const [r, others] = (Array.isArray(v) ? v : []) as Content;
  if (!r || !Object.hasOwn(REGIONS, r.id) || !Array.isArray(r.places) || !Array.isArray(others))
    throw new Error('Expected a region and a list of other names');
  if (r.places.filter((p) => p.level > 0).length < GONE) throw new Error('Too few places');
  return [r, others];
}

/**
 * Picks places to hide: a mix of easy and harder ones, with no two side by
 * side when that can be helped.
 */
export function hide(places: Place[], shuffle: <T>(l: readonly T[]) => T[]): string[] {
  const pool = shuffle(places.filter((p) => p.level > 0));
  const want = [3, 3, 2, 2, 1];
  const out: Place[] = [];
  const apart = (p: Place) => !out.some((o) => o === p || o.near.includes(p.id));
  for (const level of want) {
    const order = [level, level === 1 ? 2 : level - 1, level + 1, 3, 2, 1];
    let got: Place | undefined;
    for (const l of order) {
      got = pool.find((p) => p.level === l && apart(p));
      if (got) break;
    }
    got ??= pool.find((p) => !out.includes(p));
    out.push(got!);
  }
  return out.map((p) => p.id);
}

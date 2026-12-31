// Places for Mark the Map and how a guess scores.
import { distanceKm, isLatLon, type LatLon, type Random } from 'zolvery';

export const ROUNDS = 5;
export const FULL = 100;
/** Days of puzzles in one data file. */
export const PER_FILE = 10;
/** Days before the daily puzzles repeat. */
export const DAYS = 200;

/** `span` is about how far across the map is, in kilometers. */
export const REGIONS: Record<string, { name: string; span: number }> = {
  usa: { name: 'United States', span: 4500 },
  latin: { name: 'Mexico and the Caribbean', span: 5000 },
  south: { name: 'South America', span: 6500 },
  europe: { name: 'Europe', span: 3200 },
  africa: { name: 'Africa', span: 7500 },
  mideast: { name: 'Middle East', span: 3800 },
  india: { name: 'South and Central Asia', span: 4000 },
  eastasia: { name: 'East Asia', span: 4200 },
  seasia: { name: 'Southeast Asia', span: 4000 },
  oceania: { name: 'Australia and Oceania', span: 6000 },
};

export type Place = {
  region: string;
  name: string;
  lat: number;
  lon: number;
  /** 1 is easy and 3 is hard. */
  level: number;
  /** The country or state, shown after the guess. */
  where?: string;
  /** Asked in place of the name. */
  clue?: string;
  /** Shown after the guess. */
  fact?: string;
};

export const promptOf = (p: Place) => p.clue ?? p.name;

/** Full marks this close, as a share of the span. */
const BULLSEYE = 0.015;
/** No marks this far, as a share of the span. */
const MISS = 0.4;

/** 100 for a near hit, falling to 0 two fifths of the map away. */
export function points(km: number, region: string): number {
  const { span } = REGIONS[region];
  const near = span * BULLSEYE;
  if (km <= near) return FULL;
  const t = (km - near) / (span * MISS - near);
  if (t >= 1) return 0;
  return Math.min(FULL - 1, Math.round(FULL * (1 - t) ** 1.6));
}

export const score = (p: Place, at: LatLon) => {
  const km = distanceKm(p, at);
  return { km, points: points(km, p.region) };
};

/** Five places from a pool, easiest first, spread over regions and kept apart. */
export function deal(pool: readonly Place[], random: Random): Place[] {
  const mixed = random.shuffle(pool);
  const out: Place[] = [];
  const want = [1, 2, 2, 3, 3];
  const apart = (p: Place) =>
    out.every((o) => o.name !== p.name && distanceKm(o, p) > REGIONS[p.region].span * 0.06);
  const fresh = (p: Place) => out.every((o) => o.region !== p.region);
  for (const level of want) {
    const p =
      mixed.find((q) => q.level === level && fresh(q) && apart(q)) ??
      mixed.find((q) => q.level === level && apart(q)) ??
      mixed.find((q) => fresh(q) && apart(q)) ??
      mixed.find(apart) ??
      mixed.find((q) => !out.includes(q))!;
    out.push(p);
  }
  return out.sort((a, b) => a.level - b.level);
}

const text = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
const maybe = (v: unknown, max: number) => v === undefined || text(v, max);

const isPlace = (p: any): p is Place =>
  typeof p.region === 'string' &&
  Object.hasOwn(REGIONS, p.region) &&
  text(p.name, 40) &&
  [1, 2, 3].includes(p.level) &&
  maybe(p.where, 60) &&
  maybe(p.clue, 100) &&
  maybe(p.fact, 120) &&
  isLatLon(p);

const isList = (v: any): v is Place[] => Array.isArray(v) && v.length >= ROUNDS && v.every(isPlace);

const copy = (p: Place): Place => {
  const out: Place = { region: p.region, name: p.name, lat: p.lat, lon: p.lon, level: p.level };
  if (p.where) out.where = p.where;
  if (p.clue) out.clue = p.clue;
  if (p.fact) out.fact = p.fact;
  return out;
};

/**
 * Reads content: a list of places, or lists of such lists. Five places are
 * played as given. More are a pool to deal from.
 */
export function readPlaces(v: any, random: Random, daily: boolean, day: number): Place[] {
  const lists: any[] =
    Array.isArray(v) && Array.isArray(v[0]) ? (Array.isArray(v[0][0]) ? v.flat() : v) : [v];
  if (!lists.length || !lists.every(isList))
    throw new Error(
      'Content is a list of five or more places, each with region, name, lat, lon, and level',
    );
  if (daily) {
    const list: Place[] = lists[day % lists.length];
    return (list.length === ROUNDS ? list : deal(list, random)).map(copy);
  }
  const pool: Place[] = lists.flat();
  return (pool.length === ROUNDS ? pool : deal(pool, random)).map(copy);
}

// Trips for Crowflight. A trip runs from one city to another through three of
// six offered stops, and the shortest way scores best.
import type { Random } from 'zolvery';

export const TRIPS = 3;
export const STOPS = 3;
export const OFFERED = 6;

export const REGIONS: Record<string, { name: string; span: number }> = {
  // `span` is roughly how far across the region is, in kilometers.
  usa: { name: 'United States', span: 4000 },
  europe: { name: 'Europe', span: 3000 },
  asia: { name: 'Asia', span: 9000 },
  africa: { name: 'Africa', span: 7000 },
  south: { name: 'South America', span: 6000 },
};

export type City = {
  name: string;
  lat: number;
  lon: number;
};

export type Trip = {
  region: string;
  from: City;
  to: City;
  offer: City[];
};

export type Atlas = Record<string, City[]>;

/** Reads `region|name|latitude|longitude` lines. */
export function atlas(text: string): Atlas {
  const out: Atlas = {};
  for (const line of text.trim().split('\n')) {
    const [region, name, lat, lon] = line.split('|');
    out[region] ??= [];
    out[region].push({ name, lat: Number(lat), lon: Number(lon) });
  }
  return out;
}

const RAD = Math.PI / 180;

/** Great-circle distance in whole kilometers. */
export function km(a: City, b: City): number {
  const s1 = Math.sin(((b.lat - a.lat) * RAD) / 2);
  const s2 = Math.sin(((b.lon - a.lon) * RAD) / 2);
  const h = s1 * s1 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * s2 * s2;
  return Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(h))));
}

export function length(t: Trip, stops: readonly number[], home = true): number {
  let at = t.from;
  let sum = 0;
  for (const i of stops) {
    sum += km(at, t.offer[i]);
    at = t.offer[i];
  }
  return home ? sum + km(at, t.to) : sum;
}

/** The shortest way through `STOPS` of the offered cities, after any already taken. */
export function best(t: Trip, taken: readonly number[] = []): { stops: number[]; km: number } {
  const n = t.offer.length;
  const out = t.offer.map((c) => km(t.from, c));
  const home = t.offer.map((c) => km(c, t.to));
  const mid = t.offer.map((a) => t.offer.map((b) => km(a, b)));
  let top = Number.POSITIVE_INFINITY;
  let stops: number[] = [];
  const fits = (k: number, i: number) => k >= taken.length || taken[k] === i;
  for (let a = 0; a < n; a++) {
    if (!fits(0, a)) continue;
    for (let b = 0; b < n; b++) {
      if (b === a || !fits(1, b)) continue;
      const ab = out[a] + mid[a][b];
      for (let c = 0; c < n; c++) {
        if (c === a || c === b || !fits(2, c)) continue;
        const d = ab + mid[b][c] + home[c];
        if (d < top) {
          top = d;
          stops = [a, b, c];
        }
      }
    }
  }
  return { stops, km: top };
}

/** 100 for the shortest way, losing a point for each percent longer. */
export function points(mine: number, top: number): number {
  if (mine <= top) return 100;
  return Math.max(0, Math.min(99, Math.round(100 - (100 * (mine - top)) / top)));
}

/** How much longer a trip gets by stopping at one city. */
const detour = (from: City, to: City, c: City, direct: number) =>
  (km(from, c) + km(c, to) - direct) / direct;

function attempt(region: string, cities: City[], random: Random, strict: boolean): Trip | null {
  const { span } = REGIONS[region];
  const from = random.pick(cities);
  const to = random.pick(cities);
  const direct = km(from, to);
  if (strict && (direct < span * 0.45 || direct > span * 0.85)) return null;
  if (direct < span * 0.3) return null;
  const gap = span * 0.08;
  const offer: City[] = [];
  const room = (c: City) =>
    km(c, from) >= gap && km(c, to) >= gap && offer.every((o) => km(o, c) >= gap);
  const pool = random.shuffle(cities).map((c) => ({ c, d: detour(from, to, c, direct) }));
  // Three stops near the way, two a little off it, and one well off it.
  const bands: [number, number, number][] = [
    [0, 0.12, 3],
    [0.12, 0.3, 2],
    [0.3, 0.6, 1],
  ];
  for (const [lo, hi, want] of bands) {
    let got = 0;
    for (const { c, d } of pool) {
      if (got === want) break;
      if (d >= lo && d < hi && room(c)) {
        offer.push(c);
        got++;
      }
    }
    if (strict && got < want) return null;
  }
  for (const { c, d } of pool) {
    if (offer.length === OFFERED) break;
    if (d < 1.5 && room(c)) offer.push(c);
  }
  if (offer.length < OFFERED) return null;
  return { region, from, to, offer: random.shuffle(offer) };
}

export function makeTrip(all: Atlas, region: string, random: Random): Trip {
  const cities = all[region];
  for (let k = 0; k < 40; k++) {
    const t = attempt(region, cities, random, k < 20);
    if (t) return t;
  }
  const [from, to, ...offer] = random.shuffle(cities);
  return { region, from, to, offer: offer.slice(0, OFFERED) };
}

/** Three trips in different regions, or all in the one chosen. */
export function makeTrips(all: Atlas, random: Random, only?: string): Trip[] {
  const regions = random.shuffle(Object.keys(REGIONS));
  const out: Trip[] = [];
  for (let k = 0; k < TRIPS; k++)
    out.push(makeTrip(all, only && REGIONS[only] ? only : regions[k], random));
  return out;
}

const isCity = (c: any): c is City =>
  !!c &&
  typeof c.name === 'string' &&
  c.name.length > 0 &&
  c.name.length <= 40 &&
  typeof c.lat === 'number' &&
  Math.abs(c.lat) <= 90 &&
  typeof c.lon === 'number' &&
  Math.abs(c.lon) <= 180;
const copy = ({ name, lat, lon }: City): City => ({ name, lat, lon });

/** Checks trips from daily content. */
export function readTrips(v: any): Trip[] {
  const ok =
    Array.isArray(v) &&
    v.length === TRIPS &&
    v.every(
      (t) =>
        !!t &&
        typeof t.region === 'string' &&
        Object.keys(REGIONS).includes(t.region) &&
        isCity(t.from) &&
        isCity(t.to) &&
        Array.isArray(t.offer) &&
        t.offer.length === OFFERED &&
        t.offer.every(isCity),
    );
  if (!ok) throw new Error('Content is three trips, each with a region, from, to, and six offers');
  return v.map((t: Trip) => ({
    region: t.region,
    from: copy(t.from),
    to: copy(t.to),
    offer: t.offer.map(copy),
  }));
}

/** 12345 as 12,345. */
export const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

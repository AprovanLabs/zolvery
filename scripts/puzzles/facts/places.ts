// Places in the fact bank and how they become Mark the Map questions.
import {
  type Place,
  promptOf,
  REGIONS,
  ROUNDS,
  readPlaces,
} from '../../../games/mark-the-map/places';
import type { Random } from '../../../packages/kit/src/api';
import type { LatLon } from '../../../packages/kit/src/play/geo';
import type { Fact } from './bank';
import { type Draft, sourcesOf } from './draft';

/** West, south, east, north of what each map must show. */
export const BOUNDS: Record<string, [number, number, number, number]> = {
  usa: [-125, 24.5, -66.5, 49.5],
  latin: [-117.5, 7.5, -59.3, 32.7],
  south: [-81.5, -56, -34.5, 12.5],
  europe: [-10.5, 35.2, 31, 61.6],
  africa: [-18, -35, 51.5, 37.5],
  mideast: [26, 12.3, 63, 43.8],
  india: [60.5, 5.8, 92.8, 46.5],
  eastasia: [97.5, 19.5, 145.5, 49],
  seasia: [93, -10.5, 127, 23],
  oceania: [113, -47.3, 179, -3.5],
};

/** Whether a point lies on a region's map, give or take `slack` degrees. */
export function within(region: string, { lat, lon }: LatLon, slack = 0) {
  const [w, s, e, n] = BOUNDS[region];
  return lon >= w - slack && lon <= e + slack && lat >= s - slack && lat <= n + slack;
}

/** Degrees to about a kilometer, as the game keeps them. */
export const round = (v: number) => Math.round(v * 100) / 100;

/** The country or state worth showing beside a name. */
export const whereFor = (name: string, where: string) =>
  where && ![where, `${where} City`, `${where} la Vella`].includes(name) ? where : undefined;

export const at = (f: Fact): LatLon => {
  const [lat, lon] = f.value as [number, number];
  return { lat, lon };
};

/** The place a fact holds, as the game reads it. */
export function placeOf(f: Fact): Place {
  const p: Place = { region: f.set, name: f.subject, ...at(f), level: f.level };
  if (f.more?.where) p.where = String(f.more.where);
  if (f.text?.clue) p.clue = f.text.clue;
  if (f.text?.fact) p.fact = f.text.fact;
  return p;
}

/** Checks places with the game's own reader, which wants five at a time. */
export function checkPlaces(places: Place[], random: Random) {
  for (let i = 0; i < places.length; i += ROUNDS) {
    const five = places.slice(i, i + ROUNDS);
    while (five.length < ROUNDS) five.push(five[0]);
    try {
      readPlaces(five, random, true, 0);
    } catch (e) {
      throw new Error(`${five.map((p) => p.name).join(', ')}: ${(e as Error).message}`);
    }
  }
}

/**
 * Up to `most` questions for reviewers, favoring the better known and taking
 * turns between regions.
 */
export function placeDrafts(facts: Fact[], random: Random, most = Infinity): Draft[] {
  const list = facts.filter((f) => f.kind === 'place').map((f) => ({ f, p: placeOf(f) }));
  checkPlaces(
    list.map((x) => x.p),
    random,
  );
  const rank = ({ f }: { f: Fact }) => Math.log((f.fame ?? 0) + 2) + random.next() * 1.5;
  const piles = Object.keys(REGIONS)
    .map((r) =>
      list
        .filter((x) => x.p.region === r)
        .map((x) => ({ x, k: rank(x) }))
        .sort((a, b) => b.k - a.k)
        .map(({ x }) => x),
    )
    .filter((pile) => pile.length);
  // Spread each region evenly over the whole run, so small ones last to the end.
  const order = random
    .shuffle(piles)
    .flatMap((pile) => pile.map((x, i) => ({ x, key: (i + 0.5) / pile.length })))
    .sort((a, b) => a.key - b.key)
    .slice(0, most);
  return order.map(({ x: { f, p } }) => {
    const group = REGIONS[p.region].name;
    const shown = p.fact ?? '';
    return {
      id: f.id,
      content: p,
      ask: promptOf(p),
      answer: `${p.name}${p.where ? `, ${p.where}` : ''} (${p.lat}, ${p.lon})`,
      detail: shown ? `${shown} Region: ${group}.` : `Region: ${group}.`,
      group,
      level: p.level,
      sources: sourcesOf(f),
    };
  });
}

// Open data the trivia games are built from.
import { chance, deriveSeed } from 'zolvery/runtime';
import { api, emit, naturalEarth } from '../sources';

export { emit };
export const HERE = 'scripts/puzzles/trivia';
export const fetchJson = api;

export async function sparql(query: string): Promise<Record<string, string>[]> {
  const q = `${query.replace(
    'LABELS',
    'SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }',
  )}`;
  const out = await fetchJson(
    `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`,
  );
  return out.results.bindings.map((b: Record<string, { value: string }>) =>
    Object.fromEntries(
      Object.entries(b).map(([k, v]) => [
        k,
        v.value.replace('http://www.wikidata.org/entity/', ''),
      ]),
    ),
  );
}

export type Ring = [number, number][];
export interface Shape {
  id: string;
  props: Record<string, any>;
  /** Polygons, each an outer ring and its holes. */
  polys: Ring[][];
}

const polysOf = (g: any): Ring[][] => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

/** Natural Earth countries at 1:50m. */
export async function worldShapes(): Promise<Shape[]> {
  const shapes: Shape[] = (await naturalEarth('admin_0_countries')).map((f: any) => ({
    id: f.properties.ADM0_A3,
    props: f.properties,
    polys: polysOf(f.geometry),
  }));
  // The default edition draws Crimea with Russia. Follow the UN's recognized borders.
  const rus = shapes.find((s) => s.id === 'RUS')!;
  const ukr = shapes.find((s) => s.id === 'UKR')!;
  const crimea = (p: Ring[]) => p[0].every(([x, y]) => x > 32 && x < 36.8 && y > 44 && y < 46.5);
  ukr.polys.push(...rus.polys.filter(crimea));
  rus.polys = rus.polys.filter((p) => !crimea(p));
  // Parts drawn apart from the country they belong to.
  for (const [part, whole] of [
    ['SOL', 'SOM'],
    ['CYN', 'CYP'],
  ]) {
    const i = shapes.findIndex((s) => s.id === part);
    shapes.find((s) => s.id === whole)!.polys.push(...shapes[i].polys);
    shapes.splice(i, 1);
  }
  return shapes;
}

/** Natural Earth states and provinces at 1:50m. */
export async function stateShapes(country: string): Promise<Shape[]> {
  return (await naturalEarth('admin_1_states_provinces'))
    .filter((f: any) => f.properties.adm0_a3 === country)
    .map((f: any) => ({
      id: f.properties.postal,
      props: f.properties,
      polys: polysOf(f.geometry),
    }));
}

/** Pairs of shapes that share at least two points, with the count shared. */
export function touching(shapes: Shape[]): Map<string, Map<string, number>> {
  const owner = new Map<string, Set<string>>();
  for (const s of shapes)
    for (const p of s.polys)
      for (const r of p)
        for (const [x, y] of r) {
          const k = `${x.toFixed(4)},${y.toFixed(4)}`;
          const o = owner.get(k);
          if (o) o.add(s.id);
          else owner.set(k, new Set([s.id]));
        }
  const out = new Map<string, Map<string, number>>(shapes.map((s) => [s.id, new Map()]));
  for (const o of owner.values())
    if (o.size > 1)
      for (const a of o)
        for (const b of o) if (a !== b) out.get(a)!.set(b, (out.get(a)!.get(b) ?? 0) + 1);
  return out;
}

export const seed = async (...parts: string[]) =>
  chance(await deriveSeed('zolvery-trivia', ...parts));

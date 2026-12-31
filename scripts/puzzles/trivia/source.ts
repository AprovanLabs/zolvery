// Open data the trivia games are built from, fetched once and cached.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chance, deriveSeed } from 'zolvery/runtime';

export const HERE = 'scripts/puzzles/trivia';
const CACHE = process.env.TRIVIA_CACHE ?? 'node_modules/.cache/zolvery/trivia';
const AGENT = {
  'User-Agent': 'ZolveryContentBuilder/1.0 (https://github.com/AprovanLabs/zolvery)',
};
const NATURAL_EARTH =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson';

export async function fetchJson(url: string): Promise<any> {
  const file = join(CACHE, `${createHash('sha1').update(url).digest('hex')}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let tries = 0; ; tries++) {
    const r = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(90_000) });
    if (r.ok) {
      const text = await r.text();
      const value = JSON.parse(text);
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(file, text);
      return value;
    }
    if (tries >= 2 || (r.status !== 429 && r.status < 500))
      throw new Error(`${r.status} from ${url.slice(0, 120)}`);
    await new Promise((go) => setTimeout(go, 5000 * (tries + 1)));
  }
}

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
  const g = await fetchJson(`${NATURAL_EARTH}/ne_50m_admin_0_countries.geojson`);
  const shapes: Shape[] = g.features.map((f: any) => ({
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
  const g = await fetchJson(`${NATURAL_EARTH}/ne_50m_admin_1_states_provinces.geojson`);
  return g.features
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

/** Writes a game's data files, or reports them without `--yes`. */
export function emit(slug: string, files: Record<string, unknown>) {
  const root = join('games', slug, 'data');
  const all = Object.entries(files).map(([k, v]) => [k, `${JSON.stringify(v)}\n`] as const);
  const size = all.reduce((n, [, t]) => n + t.length, 0);
  const most = Math.max(...all.map(([, t]) => t.length));
  console.log(`${slug}: ${all.length} files, ${Math.round(size / 1024)} KB, largest ${most}`);
  if (!process.argv.includes('--yes')) {
    console.log(`Dry run. Add --yes to write ${root}`);
    return;
  }
  rmSync(root, { recursive: true, force: true });
  for (const [k, t] of all) {
    const f = join(root, `${k}.json`);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, t);
  }
  console.log(`Wrote ${root}`);
}

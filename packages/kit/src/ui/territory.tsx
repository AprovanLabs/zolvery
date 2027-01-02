// Lays out and paints the territory maps that `Grid` draws. One unit is the distance between neighbors.
import { memo, useSyncExternalStore } from 'react';
import type { Seat } from '../api';
import { alongPath, corridor, distanceToPath, roundCorners } from '../play/generate';
import { inPolygon, type Point } from '../play/physics';
import { type TerritoryMap, territoryGraph } from '../play/territory';
import { portraitNow, roomNow, watchRoom } from '../view/room';
import { seatColor, vars } from './base';
import type { HexLayout } from './hex';
import { turns } from './stance';

const UNIT = 100;
const f = (n: number) => Math.round(n * 1000) / 1000;
const pt = (p: Point) => `${f(p[0])} ${f(p[1])}`;
const line = (ps: readonly Point[]) => `M${ps.map(pt).join('L')}`;

export interface TerritoryLayout extends HexLayout {
  outlines: Point[][];
  shapes: string[];
  /** Outlines drawn a little inside each territory. */
  insets: string[];
  all: string;
  shore: string;
  inner: string;
  walls: string;
  rivers: string;
  crossings: string;
  peaks: string;
  caps: string;
  passes: string;
  sails: string;
  hulls: string;
  turned: boolean;
}

interface Face {
  tone?: string;
  seat?: Seat;
  color?: string;
  last?: boolean;
  selected?: boolean;
  hidden?: boolean;
  empty?: boolean;
  mark?: string;
}

/** A steady number in [0, 1) for a pair of corners. */
function grain(a: number, b: number, k: number) {
  let h = Math.imul(a * 7919 + b * 104729 + k * 31, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// Maps arrive as fresh copies with every move, so a few recent ones are kept by content.
const kept = new Map<string, TerritoryLayout>();
const seen = new WeakMap<TerritoryMap, string>();

const quiet = () => () => {};
const none = () => null;
const zero = () => 0;

/** Whether a map lies a quarter turn round to suit the screen, and the height the host gives. */
export function useMapRoom(map: TerritoryMap | undefined) {
  const watch = map ? watchRoom : quiet;
  const tall = useSyncExternalStore(watch, map ? portraitNow : none, none);
  const room = useSyncExternalStore(watch, map ? roomNow : zero, zero);
  if (!map) return { turned: false, room: 0 };
  const portrait = tall ?? (typeof innerWidth === 'number' && innerWidth < 560);
  const turned = portrait ? turns(map.width, map.height, true) : turns(map.height, map.width, true);
  return { turned, room };
}

/**
 * Where the territories of a map sit, turned a quarter or around. A symmetric
 * map's `half` lies at the bottom either way.
 */
export function territoryLayout(map: TerritoryMap, turned = false, flip = false): TerritoryLayout {
  let id = seen.get(map);
  if (id === undefined) {
    id = JSON.stringify([
      map.corners,
      map.borders,
      map.territories.map((t) => [t.region, t.terrain, t.pass, t.harbor, t.outline, t.at]),
    ]);
    seen.set(map, id);
  }
  const key = `${+turned}${+flip}${id}`;
  const hit = kept.get(key);
  if (hit) return hit;
  const made = lay(map, turned, flip);
  if (kept.size >= 6) kept.delete(kept.keys().next().value!);
  kept.set(key, made);
  return made;
}

function lay(map: TerritoryMap, turned: boolean, flip: boolean): TerritoryLayout {
  const W = map.width / UNIT;
  const H = map.height / UNIT;
  const width = turned ? H : W;
  const height = turned ? W : H;
  const ts = map.territories;
  const g = territoryGraph(map);
  // A quarter turn keeps a symmetric map's lower half at the bottom, or on the left.
  let around = flip;
  if (turned && g.symmetry) {
    const sym = g.symmetry;
    let tilt = 0;
    for (const i of sym.half) {
      const [a, b] = [ts[i].at, ts[sym.twin(i)].at];
      tilt += a[0] - b[0] + (a[1] - b[1]) * 0.25;
    }
    if (tilt < 0) around = !flip;
  }
  const place = (x: number, y: number): Point => {
    let [u, v] = [x / UNIT, y / UNIT];
    if (around) [u, v] = [W - u, H - v];
    return turned ? [H - v, u] : [u, v];
  };
  const sharp = (k: number) => place(map.corners[2 * k], map.corners[2 * k + 1]);
  const count = map.corners.length / 2;
  const edgeId = (a: number, b: number) => (a < b ? a * count + b : b * count + a);

  // Who lies on either side of each edge.
  const sides = new Map<number, number[]>();
  ts.forEach((t, i) => {
    t.outline.forEach((a, k) => {
      const e = edgeId(a, t.outline[(k + 1) % t.outline.length]);
      const s = sides.get(e);
      if (s) s.push(i);
      else sides.set(e, [i]);
    });
  });

  // Corners on the coast ease toward their neighbors, which rounds off spikes.
  const coastOf = new Map<number, number[]>();
  for (const [e, s] of sides) {
    if (s.length > 1) continue;
    const [a, b] = [Math.floor(e / count), e % count];
    coastOf.set(a, [...(coastOf.get(a) ?? []), b]);
    coastOf.set(b, [...(coastOf.get(b) ?? []), a]);
  }
  const eased: Point[] = [];
  for (let k = 0; k < count; k++) {
    const p = sharp(k);
    const n = coastOf.get(k);
    if (n?.length !== 2) eased.push(p);
    else {
      const [a, b] = [sharp(n[0]), sharp(n[1])];
      eased.push([p[0] * 0.6 + (a[0] + b[0]) * 0.2, p[1] * 0.6 + (a[1] + b[1]) * 0.2]);
    }
  }
  const corner = (k: number) => eased[k];

  // Each edge wanders the same way for both of its sides.
  const edges = new Map<number, Point[]>();
  const edge = (a: number, b: number): Point[] => {
    const e = edgeId(a, b);
    let ps = edges.get(e);
    if (!ps) {
      const [lo, hi] = a < b ? [a, b] : [b, a];
      const p = corner(lo);
      const q = corner(hi);
      const s = sides.get(e)!;
      const open = s.length < 2;
      const wet = !open && g.border(s[0], s[1]) === 'river';
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const amp = Math.min(len, 0.6) * (open ? 0.13 : wet ? 0.16 : 0.1);
      const sign = grain(lo, hi, 0) < 0.5 ? -1 : 1;
      const bend = (grain(lo, hi, 9) < 0.5 ? 0.8 : -0.5) * sign;
      const raw: Point[] = [p];
      const parts = 3;
      for (let k = 1; k < parts; k++) {
        const u = k / parts + (grain(lo, hi, k) - 0.5) * 0.1;
        const side = (k % 2 ? sign : bend) * amp;
        raw.push(alongPath([p, q], u, side * (0.5 + grain(lo, hi, k + 4) * 0.6)));
      }
      raw.push(q);
      ps = roundCorners(raw, len * 0.3, { closed: false, steps: 4 });
      edges.set(e, ps);
    }
    return a < b ? ps : ps.slice().reverse();
  };

  const outlines = ts.map((t) =>
    t.outline.flatMap((a, k) => edge(a, t.outline[(k + 1) % t.outline.length]).slice(0, -1)),
  );
  const shapes = outlines.map((o) => `${line(o)}z`);
  const mids = ts.map((t) => place(t.at[0], t.at[1]));
  const insets = outlines.map((o, i) => {
    const [x, y] = mids[i];
    return `${line(
      o.map(([u, v]): Point => {
        const l = Math.hypot(u - x, v - y) || 1;
        const k = Math.max(0.5, (l - 0.07) / l);
        return [x + (u - x) * k, y + (v - y) * k];
      }),
    )}z`;
  });

  let shore = '';
  let inner = '';
  let walls = '';
  const streams: [number, number][] = [];
  const done = new Set<number>();
  for (const t of ts)
    t.outline.forEach((a, k) => {
      const b = t.outline[(k + 1) % t.outline.length];
      const e = edgeId(a, b);
      if (done.has(e)) return;
      done.add(e);
      const s = sides.get(e)!;
      const d = line(edge(a, b));
      if (s.length < 2) shore += d;
      else if (g.border(s[0], s[1]) === 'river') {
        streams.push([a, b]);
        if (ts[s[0]].region !== ts[s[1]].region) walls += d;
      } else if (ts[s[0]].region !== ts[s[1]].region) walls += d;
      else inner += d;
    });

  // Rivers widen toward the sea.
  const wetCorner = new Set<number>();
  for (const [e, s] of sides)
    if (s.length < 2) {
      wetCorner.add(Math.floor(e / count));
      wetCorner.add(e % count);
    }
  let rivers = '';
  const left = streams.slice();
  const degree = (c: number) => left.filter(([a, b]) => a === c || b === c).length;
  while (left.length) {
    const ends = left.flat().filter((c) => degree(c) === 1);
    let c = ends.find((x) => !wetCorner.has(x)) ?? ends[0] ?? left[0][0];
    const run: Point[] = [corner(c)];
    for (;;) {
      const k = left.findIndex(([a, b]) => a === c || b === c);
      if (k < 0) break;
      const [a, b] = left.splice(k, 1)[0];
      const next = a === c ? b : a;
      run.push(...edge(c, next).slice(1));
      c = next;
      if (wetCorner.has(c)) break;
    }
    const both = wetCorner.has(c);
    const n = run.length - 1;
    const widths = run.map((_, k) => 0.04 + 0.09 * (both ? k / n : 1 - Math.abs((2 * k) / n - 1)));
    rivers += `${line(corridor(run, widths))}z`;
  }

  let crossings = '';
  for (const { a, b, kind } of map.borders) {
    if (kind !== 'sea') continue;
    const [p, q] = [mids[a], mids[b]];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const bend = alongPath([p, q], 0.5, len * 0.16);
    crossings += `M${pt(p)}Q${pt(bend)} ${pt(q)}`;
  }

  // Terrain sits behind the piece in the middle.
  let peaks = '';
  let caps = '';
  let passes = '';
  let sails = '';
  let hulls = '';
  const peak = (x: number, y: number, s: number) => {
    const P = (u: number, v: number) => pt([x + u * s, y + v * s]);
    peaks += `M${P(-0.5, 0)}L${P(0, -0.8)}L${P(0.5, 0)}z`;
    caps += `M${P(0, -0.8)}L${P(0.19, -0.5)}L${P(0.06, -0.42)}L${P(-0.05, -0.52)}L${P(-0.19, -0.5)}z`;
  };
  ts.forEach((t, i) => {
    const [x, y] = mids[i];
    const room = distanceToPath(mids[i], outlines[i]);
    const s = Math.max(0.65, Math.min(0.95, room / 0.45));
    if (t.terrain === 'mountain') {
      peak(x - 0.19 * s, y - 0.1, 0.32 * s);
      peak(x + 0.19 * s, y - 0.12, 0.3 * s);
      peak(x, y - 0.18, 0.38 * s);
    }
    if (t.harbor) {
      // A boat waits off the shore clear of other land.
      let spot: Point = [x, y - 0.25];
      let top = -Infinity;
      t.outline.forEach((a, k) => {
        const b = t.outline[(k + 1) % t.outline.length];
        if (sides.get(edgeId(a, b))!.length > 1) return;
        const e = alongPath(edge(a, b), 0.5);
        const l = Math.hypot(e[0] - x, e[1] - y) || 1;
        const [ux, uy] = [(e[0] - x) / l, (e[1] - y) / l];
        const off = 0.23 + Math.max(0, uy) * 0.08;
        const c: Point = [e[0] + ux * off, e[1] + uy * off];
        let room = Math.min(0.3, Math.min(c[0], c[1], width - c[0], height - c[1]) - 0.17);
        outlines.forEach((o, j) => {
          if (j !== i) room = Math.min(room, distanceToPath(c, o) - 0.17);
        });
        for (const { a: u, b: v, kind } of map.borders)
          if (kind === 'sea')
            room = Math.min(room, distanceToPath(c, [mids[u], mids[v]], false) - 0.2);
        room -= l * 0.1;
        if (room > top) {
          top = room;
          spot = c;
        }
      });
      const [bx, by] = spot;
      const P = (u: number, v: number) => pt([bx + u * 1.1, by + v * 1.1]);
      sails += `M${P(0.01, -0.16)}L${P(0.12, 0.03)}L${P(0.01, 0.03)}zM${P(-0.03, -0.1)}L${P(-0.03, 0.03)}L${P(-0.1, 0.03)}z`;
      hulls += `M${P(-0.14, 0.07)}L${P(0.14, 0.07)}L${P(0.09, 0.14)}L${P(-0.09, 0.14)}z`;
    }
    if (t.pass) {
      // A gate stands over the way through.
      const P = (u: number, v: number) => pt([x + u * s, y + v * s]);
      passes += `M${P(-0.2, -0.1)}L${P(-0.2, -0.3)}Q${P(0, -0.56)} ${P(0.2, -0.3)}L${P(0.2, -0.1)}L${P(0.11, -0.1)}L${P(0.11, -0.27)}Q${P(0, -0.4)} ${P(-0.11, -0.27)}L${P(-0.11, -0.1)}z`;
    }
  });

  const x = mids.map((p) => p[0]);
  const y = mids.map((p) => p[1]);
  return {
    width,
    height,
    x,
    y,
    order: x.map((_, i) => i).sort((a, b) => y[a] - y[b] || x[a] - x[b]),
    edges: [],
    faces: [],
    outlines,
    shapes,
    insets,
    all: shapes.join(''),
    shore,
    inner,
    walls,
    rivers,
    crossings,
    peaks,
    caps,
    passes,
    sails,
    hulls,
    turned,
  };
}

/** The territory under a point of the layout, or -1. */
export const territoryAt = (l: TerritoryLayout, x: number, y: number) =>
  l.outlines.findIndex((o) => inPolygon(o, x, y));

const Under = memo(function Under({ l }: { l: TerritoryLayout }) {
  return (
    <>
      <path className="z-terr-shoal" d={l.all} />
      <path className="z-terr-cross" d={l.crossings} />
      <path className="z-terr-shelf" d={l.all} transform="translate(0 0.07)" />
    </>
  );
});

const Over = memo(function Over({ l }: { l: TerritoryLayout }) {
  return (
    <>
      <path className="z-terr-peak" d={l.peaks} />
      <path className="z-terr-cap" d={l.caps} />
      <path className="z-terr-pass" d={l.passes} />
      <path className="z-terr-inner" d={l.inner} />
      <path className="z-terr-wall" d={l.walls} />
      <path className="z-terr-river" d={l.rivers} />
      <path className="z-terr-shore" d={l.shore} />
      <path className="z-terr-sail" d={l.sails} />
      <path className="z-terr-hull" d={l.hulls} />
    </>
  );
});

/** Everything painted beneath the cells of a territory map. */
export function TerritoryGround({ l, cells }: { l: TerritoryLayout; cells: readonly Face[] }) {
  const marked: number[] = [];
  cells.forEach((c, i) => {
    if (!c.hidden && (c.selected || c.mark === 'ring' || c.mark === 'dot')) marked.push(i);
  });
  marked.sort((a, b) => +!!cells[a].selected - +!!cells[b].selected);
  return (
    <svg
      className="z-hex-back z-terr"
      viewBox={`0 0 ${f(l.width)} ${f(l.height)}`}
      aria-hidden="true"
    >
      <Under l={l} />
      {cells.map((c, i) =>
        c.hidden ? null : (
          <path
            key={i}
            className="z-terr-face"
            d={l.shapes[i]}
            data-tone={c.tone}
            data-own={c.seat === undefined ? undefined : true}
            data-color={c.color === undefined ? undefined : true}
            data-last={c.last || undefined}
            data-selected={c.selected || undefined}
            data-empty={c.empty || undefined}
            style={
              c.seat === undefined && c.color === undefined
                ? undefined
                : vars({
                    '--z-c-own': c.seat === undefined ? undefined : seatColor(c.seat),
                    '--z-c-fill': c.color,
                  })
            }
          />
        ),
      )}
      <Over l={l} />
      {marked.map((i) => (
        <path
          key={i}
          className="z-terr-mark"
          d={l.insets[i]}
          data-mark={cells[i].mark}
          data-selected={cells[i].selected || undefined}
        />
      ))}
    </svg>
  );
}

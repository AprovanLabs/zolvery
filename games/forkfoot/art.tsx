import type { Places, Point, Trail } from 'zolvery';
import { type CourseMap, courseMap } from './forks';
import { INN, MUD, START, type Valley } from './valley';

/** The drawn valley: its stops, then one camp for each seat. */
export interface Scene {
  map: CourseMap;
  places: Places;
  /** The roads, to draw beneath every other trail. */
  roads: Trail[];
  /** The hills between the two ways of each fork. */
  hills: { d: string; trees: Point[] }[];
  camp: (seat: number) => number;
  /** The cells and bends a walk from `from` along `path` passes. */
  trace: (from: number, path: readonly number[]) => number[];
}

const CAMP = 0.9;
const STEP = 1.02;

const line = (pts: readonly Point[]) => `M${pts.map((p) => `${p[0]} ${p[1]}`).join('L')}`;

function inside([x, y]: Point, ring: readonly Point[]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i];
    const [c, d] = ring[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
}

/** A few trees well inside a hill. */
function treesIn(ring: readonly Point[], stops: readonly Point[]): Point[] {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const found: { p: Point; room: number }[] = [];
  for (let x = x0 + 0.5; x < x1; x += 0.25)
    for (let y = y0 + 0.4; y < y1; y += 0.2) {
      const p: Point = [x, y];
      if (!inside(p, ring)) continue;
      let room = 9;
      for (const q of stops) room = Math.min(room, Math.hypot(q[0] - x, q[1] - y));
      for (const q of ring) room = Math.min(room, Math.hypot(q[0] - x, q[1] - y) + 0.15);
      if (room > 0.72) found.push({ p, room });
    }
  found.sort((a, b) => b.room - a.room);
  const out: Point[] = [];
  for (const { p } of found) {
    if (out.length === 3) break;
    if (out.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.95)) out.push(p);
  }
  return out;
}

export function sceneOf(v: Valley, seats: number): Scene {
  const map = courseMap(v.forks, CAMP);
  const y = map.height - 0.58;
  const camps = Array.from({ length: seats }, (_, s): Point => {
    const x = 0.62 + s * STEP;
    return [map.startsLeft ? x : map.width - x, y];
  });
  const at = [...map.at, ...camps];
  const bends: Point[] = [];
  const legs = new Map<number, number[]>();
  for (const w of map.ways)
    w.legs.forEach((leg, i) => {
      legs.set(
        w.stops[i] * 1000 + w.stops[i + 1],
        leg.map((p) => at.length + bends.push(p) - 1),
      );
    });
  const trace = (from: number, path: readonly number[]) => {
    const out = [from];
    let prev = from;
    for (const s of path) {
      out.push(...(legs.get(prev * 1000 + s) ?? []), s);
      prev = s;
    }
    return out;
  };
  const lines = map.ways.map((w) => [
    map.at[w.stops[0]],
    ...w.legs.flatMap((leg, i) => [...leg, map.at[w.stops[i + 1]]]),
  ]);
  const ways = map.ways.map((w) => ({
    cells: trace(w.stops[0], w.stops.slice(1)),
    short: w.short,
  }));
  return {
    map,
    places: { width: map.width, height: map.height, at, bends },
    roads: [
      ...ways.map((w) => ({
        cells: w.cells,
        color: 'var(--ff-edge)',
        width: w.short ? 0.22 : 0.38,
      })),
      ...ways.map((w) => ({
        cells: w.cells,
        color: w.short ? 'var(--ff-track)' : 'var(--ff-road)',
        width: w.short ? 0.14 : 0.3,
      })),
    ],
    hills: v.forks.map((_, k) => {
      const ring = [...lines[k * 2], ...lines[k * 2 + 1].slice().reverse()];
      return { d: `${line(ring)}Z`, trees: treesIn(ring, map.at) };
    }),
    camp: (seat) => v.end + 1 + seat,
    trace,
  };
}

const HOUSE = 'M-0.3 0.3V-0.06L0-0.34 0.3-0.06V0.3Z';
const DOOR = 'M-0.08 0.3V0.1H0.08V0.3Z';
const PUDDLE =
  'M-0.37 0.03C-0.41-0.14-0.22-0.27-0.06-0.22 0.1-0.32 0.33-0.22 0.31-0.06 0.45 0.04 0.35 0.25 0.15 0.23 0.03 0.33-0.15 0.29-0.2 0.22-0.34 0.22-0.39 0.13-0.37 0.03Z';
const RIPPLE = 'M-0.18 0q0.09-0.09 0.18 0t0.18 0M-0.09 0.12q0.045-0.05 0.09 0t0.09 0';
const POLE = 'M-0.13 0.25V-0.25';
const FLAG = 'M-0.13-0.23H0.22L0.11-0.1 0.22 0.03H-0.13Z';
const TREE = 'M0-0.3 0.2 0.1H-0.2Z';

function Inn() {
  return (
    <>
      <path className="ff-house" d={HOUSE} />
      <path className="ff-door" d={DOOR} />
    </>
  );
}

function Mud() {
  return (
    <>
      <path className="ff-mud" d={PUDDLE} />
      <path className="ff-ripple" d={RIPPLE} />
    </>
  );
}

/** Hills, trees, and a small key beside the camps. */
export function Ground({ scene, seats }: { scene: Scene; seats: number }) {
  const { map } = scene;
  const [sx, sy] = map.at[START];
  const [cx, cy] = scene.places.at[scene.camp(seats - 1)];
  const key = map.startsLeft ? map.width - 2.7 : 0.5;
  return (
    <g>
      {scene.hills.map((h, k) => (
        <g key={k}>
          <path className="ff-hill" d={h.d} />
          {h.trees.map(([x, y]) => (
            <g key={`${x} ${y}`} transform={`translate(${x} ${y})`}>
              <path className="ff-trunk" d="M0 0.1V0.24" />
              <path className="ff-tree" d={TREE} />
            </g>
          ))}
        </g>
      ))}
      <path className="ff-camp" d={`M${sx} ${sy}V${cy}H${cx}`} />
      <g transform={`translate(${key} ${cy - 0.22})`}>
        <g transform="scale(0.6)">
          <Inn />
        </g>
        <text className="ff-key" x={0.36} y={0.11}>
          Roll again
        </text>
      </g>
      <g transform={`translate(${key} ${cy + 0.23})`}>
        <g transform="scale(0.6)">
          <Mud />
        </g>
        <text className="ff-key" x={0.36} y={0.11}>
          No move
        </text>
      </g>
    </g>
  );
}

/** A stop, drawn inside its cell so that trails pass beneath. */
export function Stop({ v, at }: { v: Valley; at: number }) {
  const kind = v.kind[at];
  return (
    <svg className="ff-stop" viewBox="-0.5 -0.5 1 1" aria-hidden="true">
      {at === v.end ? (
        <>
          <circle className="ff-top" r={0.42} />
          <path className="ff-flag" d={FLAG} />
          <path className="ff-pole" d={POLE} />
        </>
      ) : kind === INN ? (
        <Inn />
      ) : kind === MUD ? (
        <Mud />
      ) : v.way[at] === 0 ? (
        <>
          <circle className="ff-fork" r={0.33} />
          <circle className="ff-fork-in" r={0.17} />
        </>
      ) : (
        <circle className="ff-plain" r={v.way[at] === 1 ? 0.22 : 0.2} />
      )}
    </svg>
  );
}

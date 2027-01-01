// How a hole looks. Nothing here affects play.
import type { ReactNode } from 'react';
import { type Ball, distanceToPath, inPolygon, type Point, seatColor } from 'zolvery';
import { type Course, CUP, H, type Patch, perCourse, R, W } from './course';

/** Space drawn around the 900 by 540 ground. */
export const MARGIN = 12;

const INK = 'var(--z-ink)';
const PAPER = 'var(--z-paper)';
const C = {
  lawn: '#d9eac4',
  lawnDark: '#c8dfae',
  tuft: '#9fc283',
  tree: '#8cc77a',
  treeDark: '#6fb068',
  treeLight: '#b4dc9c',
  treeInk: '#3f7a48',
  felt: '#49b068',
  stripe: '#53b871',
  shade: '#35945a',
  green: '#8ad892',
  greenEdge: '#6fca80',
  mat: '#2c8653',
  matDark: '#236f45',
  rail: '#e2aa6b',
  railDark: '#b87a43',
  railLight: '#f6d3a3',
  water: '#62b4f2',
  waterDeep: '#479de8',
  waterDark: '#3483cf',
  waterLight: '#d4ecfd',
  sand: '#f8e0a2',
  sandDark: '#e2b968',
  sandLine: '#e8c57c',
  ice: '#c9ecfa',
  iceDark: '#9fd6f0',
  slope: '#3c9f5f',
  slopeLine: '#a9e3ae',
  rock: '#c5c9d3',
  rockDark: '#989eac',
  rockLight: '#e8eaf0',
  bumper: '#ff7b72',
  bumperDark: '#dc534b',
};

const n1 = (v: number) => Math.round(v * 10) / 10;
const xy = (p: Point) => `${n1(p[0])} ${n1(p[1])}`;
const poly = (o: Point[]) => `M${o.map(xy).join('L')}Z`;

/** A smooth curve through every point of a loop. */
function curve(o: Point[]) {
  const n = o.length;
  const at = (i: number) => o[(i + n) % n];
  let d = `M${xy(o[0])}`;
  for (let i = 0; i < n; i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const p: Point = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
    const q: Point = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    d += `C${xy(p)} ${xy(q)} ${xy(c)}`;
  }
  return `${d}Z`;
}

function bounds(o: Point[]) {
  const xs = o.map((p) => p[0]);
  const ys = o.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const middle = (o: Point[]): Point => {
  const [x0, y0, x1, y1] = bounds(o);
  return [(x0 + x1) / 2, (y0 + y1) / 2];
};

/** A loop shrunk toward its middle. */
function shrink(o: Point[], k: number, [dx, dy]: Point = [0, 0]): Point[] {
  const [cx, cy] = middle(o);
  return o.map(([x, y]) => [cx + (x - cx) * k + dx, cy + (y - cy) * k + dy]);
}

/** Repeatable numbers for decoration. */
function dice(c: Course) {
  let s = 7 + c.cup[0] * 131 + c.cup[1] * 17;
  for (const ch of c.name) s = (s * 31 + ch.charCodeAt(0)) % 2147483647;
  s ||= 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const within = (o: Point[], q: Point, room: number) =>
  inPolygon(o, q[0], q[1]) && distanceToPath(q, o) >= room;

/** Spots on a staggered grid that lie `room` inside a patch and the course. */
function spots(p: Patch, c: Course, gap: number, room: number, jitter = 0): Point[] {
  const [x0, y0, x1, y1] = bounds(p.outline);
  const all = c.patches ?? [];
  const over = all.slice(all.indexOf(p) + 1);
  const out: Point[] = [];
  let k = 0;
  for (let y = y0 + gap * 0.4, row = 0; y < y1; y += gap * 0.8, row++)
    for (let x = x0 + gap * 0.4 + (row % 2) * (gap / 2); x < x1; x += gap) {
      k++;
      const q: Point = [
        x + (((k * 7) % 13) / 13 - 0.5) * jitter,
        y + (((k * 5) % 11) / 11 - 0.5) * jitter,
      ];
      if (!within(p.outline, q, room) || !within(c.outline, q, room)) continue;
      const hidden = [...over.map((o) => o.outline), ...(c.blocks ?? [])];
      if (hidden.some((o) => inPolygon(o, q[0], q[1]) || distanceToPath(q, o) < room)) continue;
      out.push(q);
    }
  return out;
}

/** A sunken shape: its upper edge casts a hard shade inside. */
function Sunk({
  id,
  d,
  fill,
  dark,
  children,
}: {
  id: string;
  d: string;
  fill: string;
  dark: string;
  children?: ReactNode;
}) {
  return (
    <g>
      <clipPath id={id}>
        <path d={d} />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <path d={d} fill={dark} />
        <path d={d} fill={fill} className="golf-down" />
        {children}
      </g>
    </g>
  );
}

function Hazard({ p, c, id }: { p: Patch; c: Course; id: string }) {
  if (p.kind === 'slope') {
    const [px, py] = p.push ?? [0, 1];
    const turn = n1((Math.atan2(py, px) * 180) / Math.PI);
    const d = poly(p.outline);
    return (
      <g>
        <path d={d} fill={C.slope} stroke={C.shade} strokeWidth={4} />
        <g fill="none" stroke={C.slopeLine} strokeWidth={6} strokeLinecap="round">
          {spots(p, c, 70, 22).map(([x, y]) => (
            <path
              key={`${x},${y}`}
              transform={`translate(${n1(x)} ${n1(y)}) rotate(${turn})`}
              d="M-7 -13L7 0L-7 13"
            />
          ))}
        </g>
      </g>
    );
  }
  if (p.kind === 'ice') {
    const d = poly(p.outline);
    const [x0, y0, x1, y1] = bounds(p.outline);
    let sheen = '';
    for (let x = x0 - (y1 - y0); x < x1; x += 110) sheen += `M${x} ${y1}l${y1 - y0} ${y0 - y1}`;
    return (
      <g>
        <Sunk id={id} d={d} fill={C.ice} dark={C.iceDark}>
          <path d={sheen} stroke="#fff" strokeOpacity={0.35} strokeWidth={26} />
          <g stroke="#fff" strokeWidth={5} fill="none" strokeLinecap="round">
            {spots(p, c, 64, 22, 20).map(([x, y]) => (
              <path
                key={`${x},${y}`}
                transform={`translate(${n1(x)} ${n1(y)})`}
                d="M-14 8L8 -14M-2 14L14 -2"
              />
            ))}
          </g>
        </Sunk>
        <path d={d} fill="none" stroke={INK} strokeWidth={3} />
      </g>
    );
  }
  const d = curve(p.outline);
  if (p.kind === 'sand') {
    const [x0, y0, x1, y1] = bounds(p.outline);
    const [cx, cy] = middle(p.outline);
    const long = x1 - x0 >= y1 - y0;
    return (
      <g>
        <path d={d} fill="none" stroke={C.shade} strokeWidth={14} />
        <Sunk id={id} d={d} fill={C.sand} dark={C.sandDark}>
          <path
            d={curve(shrink(p.outline, 0.62))}
            fill="none"
            stroke={C.sandLine}
            strokeWidth={3.5}
          />
          <path
            d={curve(shrink(p.outline, 0.3))}
            fill="none"
            stroke={C.sandLine}
            strokeWidth={3.5}
          />
          <path
            transform={`translate(${cx} ${cy}) rotate(${long ? 0 : 90})`}
            d="M-30 -22h.1M26 18h.1M-8 30h.1M40 -14h.1M-44 10h.1"
            stroke={C.sandDark}
            strokeWidth={6}
            strokeLinecap="round"
          />
        </Sunk>
        <path d={d} fill="none" stroke={INK} strokeWidth={3} />
      </g>
    );
  }
  const marks = spots(p, c, 76, 26, 24);
  const pad = marks.length > 1 ? marks[marks.length - 1] : null;
  return (
    <g>
      <path d={d} fill="none" stroke={C.shade} strokeWidth={14} />
      <Sunk id={id} d={d} fill={C.water} dark={C.waterDark}>
        <path d={curve(shrink(p.outline, 0.66))} fill={C.waterDeep} />
        <g fill="none" stroke={C.waterLight} strokeWidth={4} strokeLinecap="round">
          {marks.map((m, i) =>
            m === pad ? null : (
              <path
                key={`${m[0]},${m[1]}`}
                transform={`translate(${n1(m[0])} ${n1(m[1])})`}
                d={i % 2 ? 'M-10 0q5 -6 10 0t10 0' : 'M-16 -3q8 -7 16 0t16 0M-4 9q5 -4 10 0'}
              />
            ),
          )}
        </g>
        {pad && (
          <g transform={`translate(${n1(pad[0])} ${n1(pad[1])}) rotate(-30)`}>
            <path d="M2 0L14 -4A15 15 0 1 0 14 4Z" fill={C.green} stroke={INK} strokeWidth={3} />
            <circle cx={-6} cy={1} r={5} fill="#ff9ec4" stroke={INK} strokeWidth={2.5} />
          </g>
        )}
      </Sunk>
      <path d={d} fill="none" stroke={INK} strokeWidth={3} />
    </g>
  );
}

/** Joints across the rail on long straight edges. */
function joints(o: Point[]) {
  let area = 0;
  o.forEach(([x, y], i) => {
    const [u, v] = o[(i + 1) % o.length];
    area += x * v - u * y;
  });
  const out = area > 0 ? -1 : 1;
  let d = '';
  o.forEach(([x, y], i) => {
    const [u, v] = o[(i + 1) % o.length];
    const l = Math.hypot(u - x, v - y);
    if (l < 90) return;
    const nx = (-(v - y) / l) * out;
    const ny = ((u - x) / l) * out;
    const count = Math.max(1, Math.round(l / 130));
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const px = x + (u - x) * t;
      const py = y + (v - y) * t;
      d += `M${xy([px, py])}L${xy([px + nx * 14, py + ny * 14])}`;
    }
  });
  return d;
}

function Tree({ x, y, r }: { x: number; y: number; r: number }) {
  const lobes: [number, number, number][] = [
    [0, -0.35, 0.62],
    [-0.42, 0.12, 0.55],
    [0.42, 0.12, 0.55],
    [0, 0.35, 0.55],
  ];
  return (
    <g transform={`translate(${n1(x)} ${n1(y)})`}>
      <g className="golf-up">
        <ellipse cx={0} cy={r * 0.75} rx={r * 0.85} ry={r * 0.35} fill={C.lawnDark} />
        <rect
          x={-r * 0.14}
          y={r * 0.3}
          width={r * 0.28}
          height={r * 0.5}
          fill={C.railDark}
          stroke={C.treeInk}
          strokeWidth={3}
        />
        <g fill={C.treeInk} stroke={C.treeInk} strokeWidth={6}>
          {lobes.map(([a, b, k]) => (
            <circle key={`${a},${b}`} cx={a * r} cy={b * r - r * 0.15} r={k * r} />
          ))}
        </g>
        <g fill={C.treeDark}>
          {lobes.map(([a, b, k]) => (
            <circle key={`${a},${b}`} cx={a * r} cy={b * r - r * 0.15} r={k * r} />
          ))}
        </g>
        <g fill={C.tree}>
          <circle cx={-r * 0.06} cy={-r * 0.56} r={r * 0.52} />
          <circle cx={-r * 0.46} cy={-r * 0.1} r={r * 0.44} />
          <circle cx={r * 0.36} cy={-r * 0.12} r={r * 0.4} />
          <circle cx={-r * 0.05} cy={r * 0.02} r={r * 0.45} />
        </g>
        <circle cx={-r * 0.2} cy={-r * 0.7} r={r * 0.18} fill={C.treeLight} />
      </g>
    </g>
  );
}

function Flowers({ x, y }: { x: number; y: number }) {
  const at: [number, number, string][] = [
    [-10, 4, '#fff'],
    [8, -6, '#ffd84d'],
    [10, 10, '#ff9ec4'],
  ];
  return (
    <g transform={`translate(${n1(x)} ${n1(y)})`}>
      {at.map(([a, b, f]) => (
        <g key={f} transform={`translate(${a} ${b})`}>
          <path d="M0 -5V5M-5 0H5" stroke={f} strokeWidth={7} strokeLinecap="round" />
          <circle r={2.4} fill={f === '#ffd84d' ? C.railDark : '#e9a93a'} />
        </g>
      ))}
    </g>
  );
}

function Lawn({ c }: { c: Course }) {
  const roll = dice(c);
  const taken: [number, number, number][] = [];
  const free = (q: Point, r: number) =>
    q[0] > r + 8 &&
    q[1] > r + 8 &&
    q[0] < W - r - 8 &&
    q[1] < H - r - 8 &&
    !inPolygon(c.outline, q[0], q[1]) &&
    distanceToPath(q, c.outline) > r + 30 &&
    taken.every(([x, y, s]) => Math.hypot(x - q[0], y - q[1]) > r + s + 14);
  const plant = (most: number, lo: number, hi: number, tries: number) => {
    const out: [number, number, number][] = [];
    for (let i = 0; i < tries && out.length < most; i++) {
      const q: Point = [roll() * W, roll() * H];
      const r = lo + roll() * (hi - lo);
      if (!free(q, r)) continue;
      taken.push([q[0], q[1], r]);
      out.push([q[0], q[1], r]);
    }
    return out;
  };
  const trees = plant(4, 28, 40, 200);
  // Smaller trees gather beside the first ones.
  for (const [x, y, r] of trees.slice()) {
    for (let i = 0; i < 12; i++) {
      const s = 18 + roll() * 8;
      const a = roll() * Math.PI * 2;
      const q: Point = [x + Math.cos(a) * (r + s + 16), y + Math.sin(a) * (r + s + 16)];
      if (!free(q, s)) continue;
      taken.push([q[0], q[1], s]);
      trees.push([q[0], q[1], s]);
      break;
    }
  }
  trees.sort((a, b) => a[1] - b[1]);
  const flowers = plant(5, 16, 16, 80);
  const tufts = plant(12, 10, 10, 80);
  return (
    <g>
      <g fill="none" stroke={C.tuft} strokeWidth={3.5} strokeLinecap="round">
        {tufts.map(([x, y]) => (
          <g key={`${x},${y}`} transform={`translate(${n1(x)} ${n1(y)})`}>
            <path className="golf-up" d="M-8 -6l4 10 4-14 4 14 4-10" />
          </g>
        ))}
      </g>
      {flowers.map(([x, y]) => (
        <Flowers key={`${x},${y}`} x={x} y={y} />
      ))}
      {trees.map(([x, y, r]) => (
        <Tree key={`${x},${y}`} x={x} y={y} r={r} />
      ))}
    </g>
  );
}

function Block({ o, id }: { o: Point[]; id: string }) {
  const d = poly(o);
  const [x0, y0, x1, y1] = bounds(o);
  const [cx, cy] = middle(o);
  const room = distanceToPath([cx, cy], o);
  let leaves = '';
  for (let y = y0 + 14, row = 0; y < y1; y += 22, row++)
    for (let x = x0 + 10 + (row % 2) * 13; x < x1; x += 26) leaves += `M${x - 7} ${y}q7 -9 14 0`;
  return (
    <g>
      <path d={d} className="golf-down" fill={INK} stroke={INK} strokeWidth={4} />
      <clipPath id={id}>
        <path d={d} />
      </clipPath>
      <path d={d} fill="#2f7d4c" />
      <g clipPath={`url(#${id})`}>
        <path d={leaves} stroke="#4aa866" strokeWidth={5} fill="none" strokeLinecap="round" />
        <path d={d} fill="none" stroke={INK} strokeWidth={room > 20 ? 26 : 0} />
        <path d={d} fill="none" stroke={C.rail} strokeWidth={20} />
        <path d={d} fill="none" stroke={C.railLight} strokeWidth={9} />
      </g>
      <path d={d} fill="none" stroke={INK} strokeWidth={4} />
    </g>
  );
}

function Rock({ at, r }: { at: Point; r: number }) {
  const k = r / 40;
  return (
    <g transform={`translate(${at[0]} ${at[1]}) scale(${k})`}>
      <g className="golf-up">
        <circle cy={6} r={40} fill={INK} />
        <circle r={40} fill={C.rockDark} />
        <path d="M-38 8A39 39 0 0 1 36 -14L18 14L-10 24Z" fill={C.rock} />
        <path d="M-28 -14Q-18 -32 4 -32L-6 -14L-24 -2Z" fill={C.rockLight} />
        <path
          d="M-6 -14L18 14M-10 24L-6 4L-24 -2"
          fill="none"
          stroke={C.rockDark}
          strokeWidth={3.5}
          strokeLinecap="round"
        />
        <circle r={40} fill="none" stroke={INK} strokeWidth={4 / k} />
      </g>
    </g>
  );
}

function Bumper({ at, r }: { at: Point; r: number }) {
  const k = r / 30;
  return (
    <g transform={`translate(${at[0]} ${at[1]}) scale(${k})`}>
      <g className="golf-up">
        <circle cy={6} r={30} fill={INK} />
        <circle r={30} fill={PAPER} stroke={INK} strokeWidth={4 / k} />
        <circle r={21} fill={C.bumperDark} />
        <circle cx={-2} cy={-3} r={17.5} fill={C.bumper} />
        <circle r={21} fill="none" stroke={INK} strokeWidth={3 / k} />
        <path
          d="M0 -11L3.2 -4.4L10.5 -3.4L5.2 1.7L6.5 9L0 5.5L-6.5 9L-5.2 1.7L-10.5 -3.4L-3.2 -4.4Z"
          fill={PAPER}
          stroke={INK}
          strokeWidth={2.2}
        />
      </g>
    </g>
  );
}

let drawn = 0;

function draw(c: Course): ReactNode {
  const id = `golf${drawn++}`;
  const d = poly(c.outline);
  let stripes = '';
  for (let x = -H; x < W; x += 120) stripes += `M${x} ${H}l${H} ${-H}h60l${-H} ${H}Z`;
  const [tx, ty] = c.tee;
  const [cx, cy] = c.cup;
  const room = Math.min(58, distanceToPath(c.cup, c.outline) - 12);
  const M = MARGIN;
  return (
    <g strokeLinejoin="round">
      <rect x={-M} y={-M} width={W + 2 * M} height={H + 2 * M} fill={C.lawn} />
      <Lawn c={c} />
      <path d={d} className="golf-drop" fill={INK} stroke={INK} strokeWidth={36} />
      <path d={d} fill={INK} stroke={INK} strokeWidth={36} />
      <path d={d} fill="none" stroke={C.railDark} strokeWidth={28} />
      <path d={d} fill="none" stroke={C.rail} strokeWidth={20} />
      <path d={d} fill="none" stroke={C.railLight} strokeWidth={10} />
      <path d={joints(c.outline)} fill="none" stroke={C.railDark} strokeWidth={3} />
      <Sunk id={id} d={d} fill={C.felt} dark={C.shade}>
        <clipPath id={`${id}f`}>
          <path d={d} className="golf-down" />
        </clipPath>
        <g clipPath={`url(#${id}f)`}>
          <path d={stripes} fill={C.stripe} />
          <circle cx={cx} cy={cy} r={room} fill={C.green} stroke={C.greenEdge} strokeWidth={10} />
        </g>
        {c.patches?.map((p, i) => (
          <Hazard key={i} p={p} c={c} id={`${id}-${i}`} />
        ))}
      </Sunk>
      <path d={d} fill="none" stroke={INK} strokeWidth={4} />
      <g transform={`translate(${tx} ${ty})`}>
        <rect
          x={-28}
          y={-36}
          width={56}
          height={72}
          rx={12}
          fill={C.mat}
          stroke={C.matDark}
          strokeWidth={4}
        />
      </g>
      {c.blocks?.map((b, i) => (
        <Block key={i} o={b} id={`${id}b${i}`} />
      ))}
      {c.posts?.map((p, i) => (
        <Rock key={i} at={p.at} r={p.r} />
      ))}
      {c.bumpers?.map((p, i) => (
        <Bumper key={i} at={p.at} r={p.r} />
      ))}
      <rect
        x={-M + 2}
        y={-M + 2}
        width={W + 2 * M - 4}
        height={H + 2 * M - 4}
        rx={22}
        fill="none"
        stroke={INK}
        strokeWidth={4}
      />
    </g>
  );
}

let kept: ((c: Course) => ReactNode) | undefined;

/** The ground, walls, and hazards of a hole, in table units. */
export const scenery = (c: Course) => {
  kept ??= perCourse(draw);
  return kept(c);
};

/** The cup, kept upright beneath the balls. */
export const cupArt = () => (
  <g>
    <circle r={CUP + 6} fill={C.shade} />
    <circle r={CUP + 1} fill="#e9e9ee" />
    <circle cy={4.5} r={CUP - 3.5} fill={INK} />
    <circle r={CUP + 1} fill="none" stroke={INK} strokeWidth={3.5} />
  </g>
);

/** The flag in the cup, carrying the hole's number. */
export function flag(n: number, cup: Point) {
  // Flies left near the right edge, whether the table lies flat or upright.
  const left = cup[0] > W - 60 || cup[1] > H - 60;
  return (
    <g transform={left ? 'scale(-1 1)' : undefined} strokeLinejoin="round" strokeLinecap="round">
      <path d="M0 3V-80" stroke={INK} strokeWidth={8} />
      <path d="M0 2V-80" stroke={PAPER} strokeWidth={3} />
      <path
        d="M3 -80Q16 -86 28 -80T52 -80V-50Q40 -44 28 -50T3 -50Z"
        fill={C.bumper}
        stroke={INK}
        strokeWidth={3.5}
      />
      <circle cy={-82} r={5} fill={PAPER} stroke={INK} strokeWidth={3} />
      <text
        transform={`translate(27 -64)${left ? ' scale(-1 1)' : ''}`}
        className="golf-flag"
        textAnchor="middle"
        dominantBaseline="central"
      >
        {n}
      </text>
    </g>
  );
}

const MARKS = ['dot', 'ring', 'bar', 'diamond'] as const;

function ballArt(seat?: number): ReactNode {
  const r = R + 3;
  const fill = seat === undefined ? '#fff' : seatColor(seat);
  const mark = seat === undefined ? undefined : MARKS[seat % 4];
  return (
    <g>
      <circle cy={4} r={r + 1} fill={INK} fillOpacity={0.35} />
      <circle r={r} fill={fill} />
      <path
        d={`M${r * 0.95} ${-r * 0.3}A${r} ${r} 0 0 1 ${-r * 0.8} ${r * 0.6}A${r * 1.05} ${r * 1.05} 0 0 0 ${r * 0.95} ${-r * 0.3}Z`}
        fill={seat === undefined ? '#c9ced8' : INK}
        fillOpacity={seat === undefined ? 1 : 0.2}
      />
      {mark === undefined && (
        <path
          d="M1 -4h.1M5 0h.1M0 2h.1M-4 5h.1"
          stroke="#c9ced8"
          strokeWidth={2.6}
          strokeLinecap="round"
        />
      )}
      {mark !== undefined && <circle cx={-6} cy={-6.5} r={2.8} fill="#fff" fillOpacity={0.85} />}
      {mark === 'dot' && <circle r={3.8} fill={INK} />}
      {mark === 'ring' && <circle r={5.5} fill="none" stroke={INK} strokeWidth={2.6} />}
      {mark === 'bar' && (
        <path d="M-5.5 0H5.5" stroke={INK} strokeWidth={3.4} strokeLinecap="round" />
      )}
      {mark === 'diamond' && <path d="M0 -6L6 0L0 6L-6 0Z" fill={INK} />}
      <circle r={r} fill="none" stroke={INK} strokeWidth={3} />
    </g>
  );
}

const balls: ReactNode[] = [];

export const ballOf = (name: string, seat?: number): Ball => {
  const k = seat === undefined ? 4 : seat % 4;
  balls[k] ??= ballArt(seat === undefined ? undefined : k);
  return { name, seat, art: balls[k] };
};

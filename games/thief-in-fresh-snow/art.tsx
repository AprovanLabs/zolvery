import type { CSSProperties } from 'react';
import { Figure, type FigureLayers, seatColor } from 'zolvery';
import { g, ROCK } from './terrain';

const HEAD = [
  // Tall ears and wide cheeks.
  'bM8 20L9 3.5l12 9.5h6L39 3.5 40 20l5 9c-8 3-14 8-21 15C17 37 11 32 3 29z',
  'pM3.5 29.5c8-2.5 15 0 20.5 6 5.5-6 12.5-8.5 20.5-6-7.5 3-13.5 8-20.5 14.5-7-6.5-13-11.5-20.5-14.5z',
  'kM14 25.5a2.5 2.5 0 1 0 .01 0zM34 25.5a2.5 2.5 0 1 0 .01 0z',
  'kM21.5 40h5L24 43z',
];
// Each fox wears its seat's mark on the forehead.
const FOX: FigureLayers[] = [
  [...HEAD, 'pM24 17a4 4 0 1 0 .01 0z'],
  [...HEAD, 'pM24 16.5l4.8 8h-9.6z'],
];

const EGG: FigureLayers = [
  'gM24 5c8 0 14 13 14 22a14 14 0 0 1-28 0c0-9 6-22 14-22z',
  'sM17 25c0-4 1.5-8 4-11',
  'wM6 31c10 5 26 5 36 0-1 8-8 13-18 13S7 39 6 31z',
];
const SHELL: FigureLayers = ['gM24 5c8 0 14 13 14 22a14 14 0 0 1-28 0c0-9 6-22 14-22z'];

/** A fox's head. `ghost` previews where a planned route ends. */
export const Fox = ({ seat, ghost }: { seat: number; ghost?: boolean }) => (
  <Figure layers={FOX[seat % 2]} seat={seat} className={ghost ? 'tf-fox tf-ghost' : 'tf-fox'} />
);

export const Egg = () => <Figure layers={EGG} className="tf-egg" />;

export const EggCount = ({ n }: { n: number }) => (
  <span className="tf-count" role="img" aria-label={`${n} ${n === 1 ? 'egg' : 'eggs'}`}>
    <Figure layers={SHELL} />
    {n}
  </span>
);

/** A paw print pointing up before it turns. Seat 1's has three toes. */
export function Print({
  seat,
  dir,
  kind,
}: {
  seat: number;
  dir: number;
  kind: 'fresh' | 'old' | 'own' | 'plan';
}) {
  return (
    <svg
      className={kind === 'fresh' || kind === 'own' ? 'tf-print z-appear' : 'tf-print'}
      data-kind={kind}
      viewBox="0 0 48 48"
      style={{ '--seat': seatColor(seat) } as CSSProperties}
      aria-hidden="true"
    >
      <g transform={`rotate(${dir * 90} 24 24)`}>
        {seat % 2 ? (
          <>
            <path d="M24 24l10 14H14z" />
            <path d="M10 12l5.5 10h-11zM24 4l5.5 10h-11zM38 12l5.5 10h-11z" />
          </>
        ) : (
          <>
            <path d="M24 23c7 0 11 6 11 11 0 5-6 5-11 4-5 1-11 1-11-4 0-5 4-11 11-11z" />
            <circle cx="11" cy="22" r="4" />
            <circle cx="19" cy="13" r="4.2" />
            <circle cx="29" cy="13" r="4.2" />
            <circle cx="37" cy="22" r="4" />
          </>
        )}
      </g>
    </svg>
  );
}

const U = 10;
const STONES = [
  'M2.6 6.4l1.4-2.6 2 .6 1.3 2zM4 3.8l.6 2.6',
  'M3 4.6l1.6-1.6 2.5 1.2-.8 2.6H3.4zM4.6 3l.4 2 2.1-.8',
  'M2.8 7l1.2-1.8h2L7.2 7zM5.8 3.6l.8-.8.8.8',
];
type Point = [number, number];

/** The whole field in one drawing, so rock and water run on without seams. */
export function Field({
  ground,
  stream,
  flip,
}: {
  ground: readonly number[];
  stream: readonly number[];
  flip: boolean;
}) {
  const pos = (i: number) => (flip ? g.size - 1 - i : i);
  const x = (i: number) => g.col(pos(i)) * U;
  const y = (i: number) => g.row(pos(i)) * U;
  const mid = (i: number): Point => [x(i) + U / 2, y(i) + U / 2];

  let lines = '';
  for (let c = 1; c < g.cols; c++) lines += `M${c * U} 0V${g.rows * U}`;
  for (let r = 1; r < g.rows; r++) lines += `M0 ${r * U}H${g.cols * U}`;

  const rocks = g.cells.filter((i) => ground[i] === ROCK);
  let rock = '';
  for (const i of rocks) {
    rock += `M${mid(i)}h0`;
    for (const j of g.neighbors(i)) if (j > i && ground[j] === ROCK) rock += `M${mid(i)}L${mid(j)}`;
    const across = g.step(i, [1, 1]);
    if ([across, i + 1, i + g.cols].every((j) => j >= 0 && ground[j] === ROCK))
      rock += `M${mid(i)}L${mid(across)}`;
  }

  // Both ends of the stream run off the edge.
  const pts = stream.map(mid);
  const off = (a: Point, b: Point): Point => [2 * a[0] - b[0], 2 * a[1] - b[1]];
  const n = pts.length;
  const run = n > 1 ? [off(pts[0], pts[1]), ...pts, off(pts[n - 1], pts[n - 2])] : [];
  // Filled pieces, since a thick stroke folds over itself on tight bends.
  const river = (h: number) => {
    let d = '';
    for (let k = 1; k < run.length - 1; k++) {
      const [o, p, q] = [run[k - 1], run[k], run[k + 1]];
      const a: Point = [(o[0] + p[0]) / 2, (o[1] + p[1]) / 2];
      const b: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      if (o[0] === q[0] || o[1] === q[1]) {
        const [x0, y0] = o[0] === q[0] ? [p[0] - h, p[1] - 5.1] : [p[0] - 5.1, p[1] - h];
        const [w, t] = o[0] === q[0] ? [2 * h, 10.2] : [10.2, 2 * h];
        d += `M${x0},${y0}h${w}v${t}h${-w}z`;
        continue;
      }
      // The bend turns about the corner of the cell between its two ends.
      const c: Point = [a[0] + b[0] - p[0], a[1] + b[1] - p[1]];
      const at = (e: Point, r: number) =>
        `${c[0] + ((e[0] - c[0]) * r) / 5},${c[1] + ((e[1] - c[1]) * r) / 5}`;
      const turn = (a[0] - c[0]) * (b[1] - c[1]) - (a[1] - c[1]) * (b[0] - c[0]) > 0 ? 1 : 0;
      const [R, r] = [5 + h, 5 - h];
      d += `M${at(a, R)}A${R},${R} 0 0 ${turn} ${at(b, R)}L${at(b, r)}A${r},${r} 0 0 ${1 - turn} ${at(a, r)}z`;
    }
    return d;
  };
  const straight = stream.filter((_, k) => {
    const [o, q] = [run[k], run[k + 2]];
    return o && q && (o[0] === q[0] || o[1] === q[1]);
  });

  return (
    <svg
      className="tf-field"
      viewBox={`0 0 ${g.cols * U} ${g.rows * U}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path className="tf-lines" d={lines} />
      <path className="tf-bank" d={river(4.4)} />
      <path className="tf-water" d={river(3.9)} />
      {straight.map((i, k) =>
        k % 2 ? null : (
          <path
            key={i}
            className="tf-ripple"
            d="M3 4.3q1-1 2 0t2 0M3.8 6.2q.6-.6 1.2 0t1.2 0"
            transform={`translate(${x(i)} ${y(i)})`}
          />
        ),
      )}
      <path className="tf-rock" d={rock} />
      {rocks.map((i) => (
        <path
          key={i}
          className="tf-stone"
          d={STONES[(i * 7 + (i >> 3)) % 3]}
          transform={`translate(${x(i)} ${y(i)})`}
        />
      ))}
    </svg>
  );
}

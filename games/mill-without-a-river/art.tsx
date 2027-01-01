// The valley as one drawing: terraces, the sea, the river, and the village.
import { type Point, roundCorners } from 'zolvery';
import { shapeOf, type Valley } from './valley';

/** Drawing units per square. */
const U = 100;
/** How much of the sea shows, in squares. */
export const SEA = 0.7;

export const MARKS = ['circle', 'triangle', 'square', 'diamond'] as const;
const MARK_PATHS = [
  'M0 -11a11 11 0 1 0 .01 0z',
  'M0 -13L13 10H-13z',
  'M-10 -10h20v20h-20z',
  'M0 -14L12 0L0 14L-12 0z',
];

export type Look = 'open' | 'met' | 'missed';

const f = (n: number) => Math.round(n * 10) / 10;
const line = (pts: readonly Point[], close = false) =>
  pts.length ? `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}${close ? 'Z' : ''}` : '';

/** Outlines of the land at least `level` high, running past the edges of the map. */
function contour(v: Valley, level: number): string {
  const { rows, cols, heights } = v;
  const inside = (r: number, c: number) =>
    r >= 0 && c >= 0 && r < rows && c < cols && heights[r * cols + c] >= level;
  const W = cols + 1;
  const next = new Map<number, number[]>();
  const edge = (r0: number, c0: number, r1: number, c1: number) => {
    const a = r0 * W + c0;
    const list = next.get(a) ?? [];
    list.push(r1 * W + c1);
    next.set(a, list);
  };
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (!inside(r, c)) continue;
      if (!inside(r - 1, c)) edge(r, c, r, c + 1);
      if (!inside(r, c + 1)) edge(r, c + 1, r + 1, c + 1);
      if (!inside(r + 1, c)) edge(r + 1, c + 1, r + 1, c);
      if (!inside(r, c - 1)) edge(r + 1, c, r, c);
    }
  const at = (k: number): [number, number] => [k % W, Math.floor(k / W)];
  const out = (n: number, most: number) => (n === 0 ? -U : n === most ? (n + 1) * U : n * U);
  let d = '';
  for (const first of next.keys()) {
    const loop: [number, number][] = [];
    let k = first;
    let was = -1;
    while (next.get(k)?.length) {
      const outs = next.get(k)!;
      let pick = 0;
      if (outs.length > 1 && was >= 0) {
        // Where two squares meet at a corner, keep to the one being traced.
        const [x0, y0] = at(was);
        const [x1, y1] = at(k);
        pick = Math.max(
          0,
          outs.findIndex((o) => {
            const [x2, y2] = at(o);
            return (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1) > 0;
          }),
        );
      }
      loop.push(at(k));
      was = k;
      k = outs.splice(pick, 1)[0];
    }
    const n = loop.length;
    const corners = loop.filter(([x, y], i) => {
      const [ax, ay] = loop[(i + n - 1) % n];
      const [bx, by] = loop[(i + 1) % n];
      return (x - ax) * (by - y) !== (y - ay) * (bx - x);
    });
    if (corners.length)
      d += line(
        roundCorners(
          corners.map(([x, y]): Point => [out(x, cols), out(y, rows)]),
          26,
        ),
        true,
      );
  }
  return d;
}

const middle = (v: Valley, i: number): Point => [
  (i % v.cols) * U + U / 2,
  Math.floor(i / v.cols) * U + U / 2,
];

function shoreOf(v: Valley) {
  let d = `M-20 ${v.rows * U + 6}`;
  for (let x = -20; x < v.cols * U + 20; x += 50) d += 'q12.5 -9 25 0t25 0';
  return d;
}

function Land({ v }: { v: Valley }) {
  const { g } = shapeOf(v);
  const top = Math.max(...v.heights);
  const low = Math.min(...v.heights);
  const layers: { d: string; k: number }[] = [];
  for (let h = low + 1; h <= top; h++) layers.push({ d: contour(v, h), k: h - low });
  const shade = (k: number) => `var(--mw-land-${Math.min(4, k)})`;
  let dots = '';
  for (const i of g.cells) {
    const [x, y] = middle(v, i);
    dots += `M${x} ${y}h0`;
  }
  const W = v.cols * U;
  const H = v.rows * U;
  const shore = shoreOf(v);
  let waves = '';
  for (let c = 0; c < v.cols; c++) {
    const x = c * U + (c % 2 ? 22 : 44);
    const y = H + (c % 2 ? 48 : 34);
    waves += `M${x} ${y}q8 -8 16 0t16 0`;
  }
  return (
    <g>
      <rect x={0} y={0} width={W} height={H + 20} fill={shade(0)} />
      {layers.map(({ d, k }) => (
        <g key={k}>
          <path d={d} className="mw-ledge" transform="translate(0 9)" />
          <path d={d} className="mw-terrace" fill={shade(k)} />
        </g>
      ))}
      <path d={dots} className="mw-dots" />
      <path d={`${shore}V${H + SEA * U + 20}H-20Z`} className="mw-sea" />
      <path d={shore} className="mw-shore" />
      <path d={waves} className="mw-waves" />
    </g>
  );
}

/** The course as points, running on into the sea. */
function course(v: Valley, path: readonly number[]): Point[] {
  const pts = path.map((i) => middle(v, i));
  const last = path[path.length - 1];
  if (last >= v.rows * v.cols) pts[pts.length - 1] = [pts[pts.length - 1][0], v.rows * U + 24];
  return roundCorners(pts, 42, { closed: false, steps: 8 });
}

/** The first share of a line. */
function upTo(pts: readonly Point[], share: number): Point[] {
  if (share >= 1) return pts.slice();
  if (share <= 0) return [];
  const lens = pts.slice(1).map((p, k) => Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]));
  let left = lens.reduce((a, b) => a + b, 0) * share;
  const out: Point[] = [pts[0]];
  for (let k = 0; k < lens.length; k++) {
    const [a, b] = [pts[k], pts[k + 1]];
    if (left >= lens[k]) {
      out.push(b);
      left -= lens[k];
      continue;
    }
    const t = left / lens[k];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    break;
  }
  return out;
}

function Bridge({ down, look }: { down: boolean; look: Look }) {
  return (
    <g className="mw-thing" data-look={look} transform={down ? undefined : 'rotate(90)'}>
      <path
        className="mw-body mw-deck"
        d="M-44 -28Q-34 -20 -24 -20H24Q34 -20 44 -28V28Q34 20 24 20H-24Q-34 20 -44 28Z"
      />
      <path className="mw-thin" d="M-24 -20V20M-8 -20V20M8 -20V20M24 -20V20" />
      <path
        className="mw-rail"
        d="M-44 -28Q-34 -20 -24 -20H24Q34 -20 44 -28M-44 28Q-34 20 -24 20H24Q34 20 44 28"
      />
    </g>
  );
}

const SPOKES = 'M-23 0H23M-11.5 -20L11.5 20M-11.5 20L11.5 -20';
const REACH: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function Mill({ side, look, spin }: { side: number; look: Look; spin: number }) {
  const [dx, dy] = REACH[side];
  // The wheel dips into the river, and the house leans away from it.
  const wx = dx * 52;
  const wy = dy * (dy < 0 ? 50 : 54) + (dx ? 8 : 0);
  const hx = -dx * 14;
  const hy = -dy * (dy < 0 ? 10 : 12);
  const wheel = (
    <g transform={`translate(${wx} ${wy}) rotate(${spin})`}>
      <circle r={23} className="mw-wheel" />
      <path d={SPOKES} className="mw-spokes" />
      <circle r={6} className="mw-ink" />
    </g>
  );
  return (
    <g className="mw-thing" data-look={look}>
      {dx !== 0 && <path className="mw-axle" d={`M${hx} ${wy}H${wx}`} />}
      {dy < 0 && wheel}
      <g transform={`translate(${hx} ${hy}) scale(${dx ? 0.95 : 0.9})`}>
        <path className="mw-body" d="M-25 -6H25V34H-25Z" />
        <path className="mw-roof" d="M-32 -4L0 -38L32 -4Z" />
        <path className="mw-ink" d="M-8 34V16a8 8 0 0 1 16 0V34Z" />
      </g>
      {dy >= 0 && wheel}
    </g>
  );
}

function Cottage({ mark, look }: { mark: number; look: Look }) {
  return (
    <g className="mw-thing" data-look={look}>
      <path className="mw-body" d="M-28 34V-6L0 -34L28 -6V34Z" />
      <path className="mw-roof" d="M-34 -2L0 -38L34 -2L28 3L0 -26L-28 3Z" />
      <path className="mw-mark" d={MARK_PATHS[mark % 4]} transform="translate(0 11) scale(1.15)" />
    </g>
  );
}

export function Scene({
  v,
  path,
  looks,
  ahead,
  lit,
  flow,
  spin,
}: {
  v: Valley;
  path: readonly number[];
  /** Bridges, then mills, then pairs. */
  looks: readonly Look[];
  ahead: readonly number[];
  /** Squares the player is asking about. */
  lit: readonly number[];
  /** How far the water has come back, from 0 to 1. */
  flow: number;
  spin: number;
}) {
  const pts = course(v, path);
  const d = line(pts);
  const wet = upTo(pts, flow);
  const water = line(wet);
  const H = v.rows * U;
  // The banks stop at the shore, so the river opens into the sea.
  const bank = line(wet.map(([x, y]): Point => [x, Math.min(y, H - 4)]));
  const glint = line(wet.map(([x, y]): Point => [x, Math.min(y, H - 10)]));
  const [sx, sy] = middle(v, v.spring);
  const [hx, hy] = pts[pts.length - 1];
  const atSea = path[path.length - 1] >= v.rows * v.cols;
  const place = (i: number) => {
    const [x, y] = middle(v, i);
    return `translate(${x} ${y})`;
  };
  const nb = v.bridges.length;
  const nm = nb + v.mills.length;
  return (
    <g className="mw-scene" transform={`scale(${1 / U})`}>
      <clipPath id="mw-clip">
        <rect width={v.cols * U} height={(v.rows + SEA) * U} rx={22} />
      </clipPath>
      <g clipPath="url(#mw-clip)">
        <Land v={v} />
        {lit.map((i) => (
          <circle key={i} r={46} transform={place(i)} className="mw-lit" />
        ))}
        {ahead.map((i) => {
          const [x, y] = middle(v, i);
          return (
            <circle
              key={i}
              cx={x}
              cy={Math.min(y, H + 38)}
              r={9}
              className="mw-ahead"
              data-sea={i >= v.rows * v.cols || undefined}
            />
          );
        })}
        {path.length > 1 && flow < 1 && (
          <>
            <path d={d} className="mw-bed" />
            <path d={d} className="mw-sketch" />
          </>
        )}
        {water && (
          <>
            <path d={bank} className="mw-bank" />
            <path d={water} className="mw-water" />
            <path d={glint} className="mw-glint" />
          </>
        )}
        <circle cx={sx} cy={sy} r={27} className="mw-spring" />
        <path
          className="mw-drop"
          transform={`translate(${sx} ${sy})`}
          d="M0 -16C6 -7 11 -1 11 5a11 11 0 0 1 -22 0C-11 -1 -6 -7 0 -16Z"
        />
        {path.length > 1 && !atSea && <circle cx={hx} cy={hy} r={13} className="mw-head" />}
        {v.bridges.map((b, k) => (
          <g key={b.at} transform={place(b.at)}>
            <Bridge down={b.down} look={looks[k]} />
            {ahead.includes(b.at) && <circle r={9} className="mw-ahead" />}
          </g>
        ))}
        {v.pairs.map((p, k) =>
          p.map((i) => (
            <g key={i} transform={place(i)}>
              <Cottage mark={k} look={looks[nm + k]} />
            </g>
          )),
        )}
        {v.mills.map((m, k) => (
          <g key={m.at} transform={place(m.at)}>
            <Mill side={m.side} look={looks[nb + k]} spin={spin} />
          </g>
        ))}
      </g>
    </g>
  );
}

// Draws the sheet, flat or partway through a fold.
import { cellOutline, Figure } from 'zolvery';
import {
  along,
  creaseOf,
  FLOWER,
  type Folded,
  onFlap,
  type Paper,
  type Seen,
  seen,
  THORN,
  type Turn,
  WINDOW,
} from './paper';

/** Drawing units per square. */
export const U = 100;

const r2 = (n: number) => Math.round(n * 100) / 100;

function hole(x: number, y: number) {
  const a = 11;
  const b = U - 11;
  const r = 14;
  return `M${x + a + r} ${y + a}H${x + b - r}Q${x + b} ${y + a} ${x + b} ${y + a + r}V${y + b - r}Q${x + b} ${y + b} ${x + b - r} ${y + b}H${x + a + r}Q${x + a} ${y + b} ${x + a} ${y + b - r}V${y + a + r}Q${x + a} ${y + a} ${x + a + r} ${y + a}Z`;
}

function Square({ v, x, y, won }: { v: Seen; x: number; y: number; won?: boolean }) {
  const framed = v.mark === WINDOW || v.through;
  const size = framed ? 64 : 76;
  const off = (U - size) / 2;
  return (
    <g>
      {v.buried > 0 && <rect className="ht-buried" x={x + 3} y={y + 3} width={94} height={94} />}
      {v.mark === WINDOW && (
        <>
          <path className="ht-hole" d={hole(x, y)} />
          <path
            className="ht-lip"
            d={`M${x + 13} ${y + 70}V${y + 27}Q${x + 13} ${y + 13} ${x + 27} ${y + 13}H${x + 70}`}
          />
          <path className="ht-rim" d={hole(x, y)} />
        </>
      )}
      {v.through && <path className="ht-rim ht-through" d={hole(x, y)} />}
      {(v.mark === FLOWER || v.mark === THORN) && (
        <g className={won && v.mark === FLOWER ? 'ht-bloom' : undefined}>
          <Figure art={v.mark === FLOWER ? 'bloom' : 'thorn'} at={[x + off, y + off, size]} still />
        </g>
      )}
      {v.buried > 0 && (
        <g transform={`translate(${x + 76} ${y + 24})`}>
          <circle className="ht-badge" r={17} />
          <path className="ht-cross" d="M-6 -6L6 6M6 -6L-6 6" />
        </g>
      )}
    </g>
  );
}

/** The squares of `s` inside a rectangle of its own grid. */
export function Sheet({
  paper,
  s,
  box = [0, 0, s.cols, s.rows],
  won,
  lifted,
}: {
  paper: Paper;
  s: Folded;
  box?: readonly [x: number, y: number, w: number, h: number];
  won?: boolean;
  lifted?: boolean;
}) {
  const [bx, by, bw, bh] = box;
  const views: Seen[] = [];
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) views.push(seen(paper, s.stacks[(by + y) * s.cols + bx + x]));
  const X = bx * U;
  const Y = by * U;
  const W = bw * U;
  const H = bh * U;
  let creases = '';
  for (let x = 1; x < bw; x++) creases += `M${X + x * U} ${Y}V${Y + H}`;
  for (let y = 1; y < bh; y++) creases += `M${X} ${Y + y * U}H${X + W}`;
  const deep = views.some((v) => v.layers > 1) && views.some((v) => v.layers === 1);
  const thick = deep
    ? cellOutline(bh, bw, (i) => views[i].layers > 1, { round: 0.08, inset: 0.03 })
    : '';
  const most = Math.max(...views.map((v) => v.layers));
  return (
    <g className="ht-sheet" data-lifted={lifted || undefined}>
      {most > 1 && !lifted && (
        <rect className="ht-under" x={X + 7} y={Y + 8} width={W} height={H} rx={12} />
      )}
      <rect className="ht-paper" x={X} y={Y} width={W} height={H} rx={12} />
      {thick && (
        <path className="ht-thick" d={thick} transform={`translate(${X} ${Y}) scale(${U})`} />
      )}
      {creases && <path className="ht-creases" d={creases} />}
      {views.map((v, i) => (
        <Square key={i} v={v} x={X + (i % bw) * U} y={Y + Math.floor(i / bw) * U} won={won} />
      ))}
      <rect className="ht-edge" x={X} y={Y} width={W} height={H} rx={12} />
    </g>
  );
}

type Box = [number, number, number, number];
const span = (s: Folded, t: Turn, from: number, to: number): Box =>
  t.way % 2 ? [0, from, s.cols, to - from] : [from, 0, to - from, s.rows];

/** Where the flap starts, where the rest stays, and where the flap lands, in squares of `s`. */
export function parts(s: Folded, t: Turn) {
  const len = along(s, t.way);
  const c = creaseOf(s, t);
  const fwd = t.way < 2;
  return {
    c,
    flap: fwd ? span(s, t, 0, c) : span(s, t, c, len),
    rest: fwd ? span(s, t, c, len) : span(s, t, 0, c),
    land: fwd ? span(s, t, c, c + t.size) : span(s, t, c - t.size, c),
    /** Where square 0 of the folded sheet lies. */
    shift: fwd ? c : Math.min(0, c - t.size),
  };
}

/** The flap turned over, in the squares it lands on. */
function turned(s: Folded, t: Turn): Folded {
  const c = creaseOf(s, t);
  const lo = t.way < 2 ? c : c - t.size;
  const cols = t.way % 2 ? s.cols : t.size;
  const rows = t.way % 2 ? t.size : s.rows;
  const out: Folded = { cols, rows, stacks: new Array(cols * rows) };
  s.stacks.forEach((st, i) => {
    if (!onFlap(s, t, i)) return;
    const x = i % s.cols;
    const y = Math.floor(i / s.cols);
    const at = 2 * c - 1 - (t.way % 2 ? y : x) - lo;
    out.stacks[t.way % 2 ? at * out.cols + x : y * out.cols + at] = st.slice().reverse();
  });
  return out;
}

/** A sheet `k` of the way through a fold, from 0 to 1. */
export function Folding({ paper, s, t, k }: { paper: Paper; s: Folded; t: Turn; k: number }) {
  const { c, flap, rest, land } = parts(s, t);
  const scale = Math.cos(Math.PI * Math.min(1, Math.max(0, k)));
  const m = r2(Math.max(0.02, Math.abs(scale)));
  const pivot = c * U;
  const tf =
    t.way % 2
      ? `translate(0 ${pivot}) scale(1 ${m}) translate(0 ${-pivot})`
      : `translate(${pivot} 0) scale(${m} 1) translate(${-pivot} 0)`;
  return (
    <g>
      <Sheet paper={paper} s={s} box={rest} />
      <g transform={tf}>
        {scale >= 0 ? (
          <Sheet paper={paper} s={s} box={flap} lifted />
        ) : (
          <g transform={`translate(${land[0] * U} ${land[1] * U})`}>
            <Sheet paper={paper} s={turned(s, t)} lifted />
          </g>
        )}
      </g>
    </g>
  );
}

/** An arrow that hops over a crease. `both` points either way. */
export function Hop({ way, both }: { way: number; both?: boolean }) {
  // The hop always arches upward or to the left.
  const tf = ['', 'matrix(0 1 1 0 0 0)', 'matrix(-1 0 0 1 24 0)', 'matrix(0 -1 1 0 0 24)'][way];
  return (
    <svg className="ht-hop" viewBox="0 0 24 24" aria-hidden="true">
      <g transform={tf || undefined}>
        {both ? (
          <>
            <path d="M4 17V12a8 8 0 0 1 16 0v5" />
            <path d="M0.5 14 4 18l3.5-4M16.5 14 20 18l3.5-4" />
            <path d="M12 12v1.5M12 18v1.5" strokeWidth="2.2" />
          </>
        ) : (
          <>
            <path d="M3 18C3.5 5 19 4.5 20.5 16" />
            <path d="M15.5 13.5l5.2 3.8 2.8-6" />
          </>
        )}
      </g>
    </svg>
  );
}

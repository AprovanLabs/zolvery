// The river, the raft, and the current cards.
import { useMemo, useRef } from 'react';
import {
  alongPath,
  distanceToPath,
  Figure,
  type FigureLayers,
  flood,
  type Point,
  pathLength,
  roundCorners,
  scatter,
  useBoardMotion,
  whim,
} from 'zolvery';
import { type Current, type Leg, mouthAt, type River, type Role, sideOf } from './rules';

export const RAFT: FigureLayers = [
  'sM24 30V5',
  'bM24 7c8 3 12 10 12 18H24z',
  'wM7 30h34a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3z',
  'sM14 30v12M24 30v12M34 30v12',
];

const COVE: FigureLayers = [
  'bM4 41C4 20 12 8 24 8s20 12 20 33z',
  'kM14 41c0-11 4-17 10-17s10 6 10 17z',
  'sM24 8V3',
  'pM24 3h9l-3 3 3 3h-9z',
];

export const MASK: FigureLayers = [
  'bM4 16c6-3 13-2 20 2 7-4 14-5 20-2 1 11-4 18-11 18-4 0-6-3-9-6-3 3-5 6-9 6-7 0-12-7-11-18z',
  'kM10 22c3-2 7-1 9 2-2 3-7 3-9-2zM38 22c-3-2-7-1-9 2 2 3 7 3 9-2z',
];

export const Haven = ({ side, size }: { side: Role; size?: number }) =>
  side === 'rafter' ? (
    <Figure name="house" size={size} color="var(--z-paper)" />
  ) : (
    <Figure layers={COVE} size={size} color="var(--z-bad)" />
  );

export const NAME: Record<Current, string> = { left: 'Left', right: 'Right', drift: 'Drift' };

/** The mark of a current card. */
export function Mark({ card }: { card: Current }) {
  return (
    <svg className="ra-mark" viewBox="0 0 40 40" aria-hidden="true">
      {card === 'drift' ? (
        <>
          <path d="M6 13c5-5 9-5 14 0s9 5 14 0" />
          <path d="M6 24c5-5 9-5 14 0s9 5 14 0" />
          <path d="M15 32l5 5 5-5" />
        </>
      ) : (
        <g transform={card === 'right' ? 'matrix(-1 0 0 1 40 0)' : undefined}>
          <path d="M28 5v7c0 6-3 9-8 13l-9 7" />
          <path d="M10 20v13h13" />
        </g>
      )}
    </svg>
  );
}

// Geometry of the map, in units of its drawing.

const W = 400;
const TOP = 34;
const FALL = 296;
const FOOT = 80;

interface Channel {
  from: number;
  side: number;
  to: number;
  path: Point[];
  d: string;
  strong: boolean;
}

const line = (p: readonly Point[]) =>
  p.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

/** A smooth channel down through its stops, leaving and reaching each one heading down. */
function bend(stops: readonly Point[]): Point[] {
  const out: Point[] = [stops[0]];
  const n = stops.length;
  // Lean through the bends between, so that a long channel runs in one sweep.
  const lean = stops.map((_, i) =>
    i === 0 || i === n - 1
      ? 0
      : ((stops[i + 1][0] - stops[i - 1][0]) / (stops[i + 1][1] - stops[i - 1][1])) * 0.8,
  );
  for (let k = 1; k < n; k++) {
    const a = stops[k - 1];
    const b = stops[k];
    const h = (b[1] - a[1]) * 0.45;
    const ax = a[0] + lean[k - 1] * h;
    const bx = b[0] - lean[k] * h;
    for (let j = 1; j <= 12; j++) {
      const t = j / 12;
      const u = 1 - t;
      const c0 = u * u * u;
      const c1 = 3 * u * u * t;
      const c2 = 3 * u * t * t;
      const c3 = t * t * t;
      out.push([
        c0 * a[0] + c1 * ax + c2 * bx + c3 * b[0],
        c0 * a[1] + c1 * (a[1] + h) + c2 * (b[1] - h) + c3 * b[1],
      ]);
    }
  }
  return out;
}

function chart(r: River) {
  const H = TOP + FALL + FOOT;
  // The last row is longer, so that channels can sweep into the harbors.
  const rows = r.length + 0.5;
  const at = (x: number, row: number): Point => [
    34 + x * 3.32,
    TOP + ((row === r.length ? rows : row) * FALL) / rows,
  ];
  const spots = r.forks.map((f) => at(f.x, f.row));
  const channels: Channel[] = [];
  r.forks.forEach((f, from) => {
    f.down.forEach((to, side) => {
      const path = bend([
        spots[from],
        ...(f.via?.[side] ?? []).map(([x, y]) => at(x, y)),
        spots[to],
      ]);
      channels.push({ from, side, to, path, d: line(path), strong: r.flow[from] === side });
    });
  });

  // Trees and rocks on dry land, the same for everyone at the table.
  const seed = r.forks.reduce((h, f) => (h * 31 + f.x) % 100003, r.home);
  const grid: Point[] = [];
  for (let y = 24; y < H - FOOT - 10; y += 20)
    for (let x = 20; x < W - 10; x += 22)
      grid.push([x + (whim(seed, x, y) - 0.5) * 12, y + (whim(seed, y, x) - 0.5) * 12]);
  let n = 0;
  const random = {
    next: () => whim(seed, n++),
    int: (a: number, b: number) => a + Math.floor(whim(seed, n++) * (b - a + 1)),
    die: () => 1,
    pick: <T,>(l: readonly T[]) => l[0],
    shuffle: <T,>(l: readonly T[]) => l.slice(),
  };
  const land = scatter(random, 9, {
    from: grid,
    gap: 46,
    fits: (p) =>
      !(p[1] < TOP + 10 && Math.abs(p[0] - spots[0][0]) < 30) &&
      channels.every((c) => distanceToPath(p, c.path, false) > 27),
  }).map((p, i) => ({ p, rock: whim(seed, i, 9) < 0.3 }));
  return { H, spots, channels, land };
}

const TREE = `${line(
  roundCorners(
    [
      [0, -14],
      [11, 6],
      [-11, 6],
    ],
    3,
    { steps: 3 },
  ),
)}z`;

export type Lean = { side: Role; sure: boolean } | null;

export function RiverMap({
  river,
  at,
  legs,
  aim,
  leans,
  done,
  label,
}: {
  river: River;
  at: number;
  legs: readonly Leg[];
  /** The channel being considered, or null. */
  aim: number | null;
  /** Where each channel ahead leans. */
  leans: readonly Lean[];
  done: boolean;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(river.forks.map((f) => f.x)) + river.home;
  const { H, spots, channels, land } = useMemo(() => chart(river), [key]);

  const last = legs[legs.length - 1];
  const taken = new Set(legs.map((l) => l.from * 2 + sideOf(river, l.from, l.card)));
  const ahead = new Set([
    at,
    ...flood({ size: river.forks.length, neighbors: (i) => river.forks[i].down }, at, () => true),
  ]);
  const lastWay = last && channels.find((c) => c.from === last.from && c.to === last.to);
  // Waypoints along the latest channel let the raft glide down it.
  const base = river.forks.length;
  const mids = [0.25, 0.5, 0.75].map((s) => (lastWay ? alongPath(lastWay.path, s) : spots[0]));
  useBoardMotion(ref, last ? [[last.from, base, base + 1, base + 2, last.to]] : undefined, {
    together: true,
  });

  const place = ([x, y]: Point) => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });
  const live = (c: Channel) => ahead.has(c.from);
  const width = (c: Channel) => (c.strong ? 12 : 6);
  const layer = (c: Channel) => (taken.has(c.from * 2 + c.side) ? 2 : +live(c));
  const order = channels.slice().sort((a, b) => layer(a) - layer(b) || +a.strong - +b.strong);
  const [sx] = spots[0];
  const spring = `M${sx} -10L${sx} ${TOP}${spots
    .slice(-2)
    .map(([x, y]) => `M${x} ${y}v40`)
    .join('')}`;
  const aimed = channels.find((c) => c.from === at && c.side === aim);

  return (
    <div className="ra-map z-grow" ref={ref} role="img" aria-label={label}>
      <div className="ra-sheet">
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          {land.map(({ p, rock }, i) => (
            <g key={i} transform={`translate(${p[0].toFixed(1)} ${p[1].toFixed(1)})`}>
              {rock ? (
                <path className="ra-rock" d="M-11 7l3-9 8-5 8 4 3 10z" />
              ) : (
                <>
                  <path className="ra-trunk" d="M0 5v7" />
                  <path className="ra-tree" d={TREE} />
                </>
              )}
            </g>
          ))}
          <g className="ra-bank">
            <path d={spring} strokeWidth={18} />
            {order.map((c) => (
              <path
                key={c.from * 2 + c.side}
                d={c.d}
                strokeWidth={width(c) + 5}
                data-past={(!live(c) && !taken.has(c.from * 2 + c.side)) || undefined}
              />
            ))}
          </g>
          <g className="ra-water">
            <path d={spring} strokeWidth={13} />
            {order.map((c) => (
              <path
                key={c.from * 2 + c.side}
                d={c.d}
                strokeWidth={width(c)}
                data-past={(!live(c) && !taken.has(c.from * 2 + c.side)) || undefined}
              />
            ))}
          </g>
          <g className="ra-flow">
            {order
              .filter((c) => c.strong && live(c))
              .map((c) => (
                <path key={c.from} d={c.d} />
              ))}
          </g>
          <g className="ra-wake">
            {channels
              .filter((c) => taken.has(c.from * 2 + c.side))
              .map((c) => (
                <path key={c.from} d={c.d} />
              ))}
          </g>
          {aimed && (
            <g className="ra-aim">
              <path d={aimed.d} strokeWidth={15} />
              <path d={aimed.d} strokeWidth={10} />
            </g>
          )}
          {river.forks.map((f, i) =>
            f.down.length && i !== at ? (
              <circle
                key={i}
                className="ra-fork"
                data-past={!ahead.has(i) || undefined}
                cx={spots[i][0]}
                cy={spots[i][1]}
                r={5}
              />
            ) : null,
          )}
        </svg>
        {[0, 1].map((side) => {
          const who: Role = side === river.home ? 'rafter' : 'smuggler';
          const here = mouthAt(river, side) === at;
          return (
            <div
              key={side}
              className="ra-haven"
              data-side={who}
              data-won={(done && here) || undefined}
              style={place(spots[mouthAt(river, side)])}
            >
              <Haven side={who} />
              <span>
                <b>{who === 'rafter' ? 'Home' : 'Cove'}</b>
                <small>{who === 'rafter' ? 'Rafters win' : 'Smugglers win'}</small>
              </span>
            </div>
          );
        })}
        {!done &&
          channels
            .filter((c) => c.from === at)
            .map((c) => {
              const lean = leans[c.side];
              if (!lean) return null;
              const [x, y] = alongPath(c.path, Math.min(0.7, 34 / pathLength(c.path)));
              const p: Point = [x + (c.side === 0 ? -22 : 22), y];
              return (
                <span
                  key={`${at}:${c.side}`}
                  className="ra-lean z-appear"
                  data-side={lean.side}
                  data-sure={lean.sure || undefined}
                  data-aim={aim === c.side || undefined}
                  style={place([Math.max(16, Math.min(W - 16, p[0])), p[1]])}
                >
                  <Haven side={lean.side} />
                </span>
              );
            })}
        {spots.map((p, i) => (
          <span
            key={i}
            className="ra-spot"
            data-place={i}
            data-won={(done && i === at) || undefined}
            style={place(p)}
          >
            {i === at && (
              <span className="ra-raft" data-piece="raft">
                <Figure layers={RAFT} color="var(--z-paper)" />
              </span>
            )}
          </span>
        ))}
        {mids.map((p, i) => (
          <span key={i} className="ra-spot" data-place={base + i} style={place(p)} />
        ))}
      </div>
    </div>
  );
}

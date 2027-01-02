// How the lawn, hoops, and aim look. Nothing here affects play.
import type { ReactNode } from 'react';
import { type Point, type Shot, type Spots, seatColor } from 'zolvery';
import { type Course, H, HALF, type Hoop, type Kind, LEG, R, type Ready, STAKE_R, W } from './lawn';

export const MARGIN = 22;
const INK = 'var(--z-ink)';
const PAPER = 'var(--z-paper)';
const C = {
  edge: '#3f9a5c',
  grass: '#58b571',
  stripe: '#62bd7a',
  wood: '#e2aa6b',
  woodDark: '#b87a43',
};

export function Lawn() {
  const bands = 8;
  return (
    <g>
      <rect
        x={-MARGIN + 2}
        y={-MARGIN + 2}
        width={W + 2 * MARGIN - 4}
        height={H + 2 * MARGIN - 4}
        rx={26}
        fill={C.edge}
        stroke={INK}
        strokeWidth={4}
      />
      <rect width={W} height={H} fill={C.grass} />
      {Array.from({ length: bands / 2 }, (_, i) => (
        <rect key={i} x={(i * 2 * W) / bands} width={W / bands} height={H} fill={C.stripe} />
      ))}
      <rect width={W} height={H} fill="none" stroke={PAPER} strokeWidth={4} />
      {[
        [0, 0],
        [W, 0],
        [0, H],
        [W, H],
      ].map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x} cy={y} r={7} fill={PAPER} stroke={INK} strokeWidth={3} />
      ))}
    </g>
  );
}

/** An arrow painted on the grass through a hoop. */
export function Arrow({ h, strong }: { h: Hoop; strong?: boolean }) {
  const k = h.way;
  const chevron = (d: number, w: number) =>
    `M${h.x + k * (d - w * 0.7)} ${h.y - w}L${h.x + k * d} ${h.y}L${h.x + k * (d - w * 0.7)} ${h.y + w}`;
  if (!strong)
    return (
      <path
        d={chevron(34, 11)}
        fill="none"
        stroke={PAPER}
        strokeOpacity={0.55}
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  const x0 = h.x - k * 70;
  return (
    <g data-next="hoop">
      <rect
        x={Math.min(x0, h.x + k * 50)}
        y={h.y - HALF + LEG}
        width={120}
        height={2 * (HALF - LEG)}
        rx={10}
        fill="var(--z-hold)"
        fillOpacity={0.35}
      />
      {[-34, 40].map((d) => (
        <g key={d} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={chevron(d, 14)} stroke={INK} strokeWidth={13} />
          <path d={chevron(d, 14)} stroke="var(--z-hold)" strokeWidth={7} />
        </g>
      ))}
    </g>
  );
}

/** A hoop seen from above, drawn over the balls that pass under it. */
export function HoopBar({ h, lit, clips }: { h: Hoop; lit: boolean; clips: number[] }) {
  return (
    <g strokeLinecap="round">
      <line x1={h.x} y1={h.y - HALF} x2={h.x} y2={h.y + HALF} stroke={INK} strokeWidth={15} />
      <line
        x1={h.x}
        y1={h.y - HALF}
        x2={h.x}
        y2={h.y + HALF}
        stroke={lit ? 'var(--z-hold)' : PAPER}
        strokeWidth={8}
      />
      {[-1, 1].map((k) => (
        <circle key={k} cx={h.x} cy={h.y + k * HALF} r={LEG + 3} fill={INK} />
      ))}
      {clips.map((seat, i) => (
        <circle
          key={seat}
          cx={h.x}
          cy={h.y + (i - (clips.length - 1) / 2) * 18}
          r={9}
          fill={seatColor(seat)}
          stroke={INK}
          strokeWidth={3}
        />
      ))}
    </g>
  );
}

export function Stake({ at, lit }: { at: Point; lit: boolean }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]})`} data-next={lit ? 'stake' : undefined}>
      <circle
        r={lit ? 30 : 22}
        fill={lit ? 'var(--z-hold)' : PAPER}
        fillOpacity={lit ? 0.6 : 0.25}
        stroke={lit ? INK : PAPER}
        strokeOpacity={lit ? 1 : 0.6}
        strokeWidth={3}
        strokeDasharray={lit ? undefined : '6 7'}
      />
      <circle r={STAKE_R + 3} fill={C.wood} stroke={INK} strokeWidth={4} />
      <circle r={5} fill={INK} />
    </g>
  );
}

/** The number of a hoop, kept upright. */
export function Tag({ n, lit, done }: { n: number; lit: boolean; done: boolean }) {
  return (
    <g opacity={done && !lit ? 0.5 : 1}>
      <circle
        r={lit ? 21 : 18}
        fill={lit ? 'var(--z-hold)' : PAPER}
        fillOpacity={lit ? 1 : 0.85}
        stroke={INK}
        strokeWidth={lit ? 4 : 0}
      />
      <text className="croq-tag" y={1} textAnchor="middle" dominantBaseline="central">
        {n}
      </text>
    </g>
  );
}

/** Where a hoop's number sits: outside it, toward the nearer edge or beside the middle. */
export function tagAt(h: Hoop): Point {
  const side = h.y > H / 2 ? 1 : -1;
  return [h.x, h.y + side * (HALF + 36)];
}

const MARKS = ['dot', 'ring', 'bar', 'diamond'];

/** A ball drawn on the lawn itself, matching the kit's. */
export function Face({ at, seat }: { at: Point; seat: number }) {
  const line = R * 0.16;
  const mark = MARKS[seat % 4];
  return (
    <g transform={`translate(${at[0]} ${at[1]})`} data-swung={seat}>
      <g className="croq-up">
        <circle r={R} fill={seatColor(seat)} />
        {mark === 'dot' && <circle r={R * 0.3} fill={INK} />}
        {mark === 'ring' && <circle r={R * 0.5} fill="none" stroke={INK} strokeWidth={line} />}
        {mark === 'bar' && (
          <path
            d={`M${-R * 0.45} 0H${R * 0.45}`}
            stroke={INK}
            strokeWidth={line * 1.4}
            strokeLinecap="round"
          />
        )}
        {mark === 'diamond' && (
          <path d={`M0 ${-R * 0.45}L${R * 0.45} 0L0 ${R * 0.45}L${-R * 0.45} 0Z`} fill={INK} />
        )}
        <circle r={R - line / 2} fill="none" stroke={INK} strokeWidth={line} />
      </g>
    </g>
  );
}

const along = (p: Point, d: Point, k: number): Point => [p[0] + d[0] * k, p[1] + d[1] * k];
const unitOf = (s: Shot): Point => {
  const l = Math.hypot(s.x, s.y) || 1;
  return [s.x / l, s.y / l];
};

/** A mallet head behind the ball, drawn back as power grows. */
export function Mallet({
  at,
  shot,
  back,
  seat,
}: {
  at: Point;
  shot: Shot;
  back: number;
  seat: number;
}) {
  const d = unitOf(shot);
  // Near an edge the mallet stays on the grass.
  const room = (v: number, u: number, hi: number) =>
    u > 1e-6 ? (hi - v) / u : u < -1e-6 ? -v / u : Infinity;
  const most = Math.min(room(at[0], -d[0], W), room(at[1], -d[1], H));
  const p = along(at, d, -Math.max(R + 20, Math.min(most, R + 32 + back * 40)));
  const deg = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
  return (
    <g transform={`translate(${p[0]} ${p[1]}) rotate(${deg})`} className="croq-mallet">
      <rect
        x={-24}
        y={-12}
        width={48}
        height={24}
        rx={7}
        fill={C.wood}
        stroke={INK}
        strokeWidth={4}
      />
      <rect x={-17} y={-10} width={7} height={20} fill={seatColor(seat)} />
      <rect x={10} y={-10} width={7} height={20} fill={seatColor(seat)} />
      <circle r={6} fill={C.woodDark} stroke={INK} strokeWidth={3} />
    </g>
  );
}

function Guide({
  a,
  b,
  faint,
  tone = PAPER,
}: {
  a: Point;
  b: Point;
  faint?: boolean;
  tone?: string;
}) {
  if (faint)
    return (
      <line
        x1={a[0]}
        y1={a[1]}
        x2={b[0]}
        y2={b[1]}
        stroke={PAPER}
        strokeOpacity={0.75}
        strokeWidth={4}
        strokeLinecap="round"
        strokeDasharray="1 12"
      />
    );
  return (
    <g strokeLinecap="round">
      <line
        x1={a[0]}
        y1={a[1]}
        x2={b[0]}
        y2={b[1]}
        stroke={INK}
        strokeOpacity={0.5}
        strokeWidth={9}
      />
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={tone} strokeWidth={5} />
    </g>
  );
}

/** Share of an open roll each ball covers after a stroke from beside another. */
const SHARE: Record<Kind, [number, number]> = { roll: [0.45, 0.85], knock: [0, 1], slip: [1, 0] };

/**
 * The aim. The solid stretch is half the way the ball would roll, and dots
 * carry the line on.
 */
export function Aim({
  c,
  r,
  beside,
  power,
  held,
}: {
  c: Course;
  r: Ready;
  beside: number;
  power: number;
  held: boolean;
}) {
  const spots: Spots = r.from;
  const o = spots[r.ball]!;
  const d = unitOf(r.shot);
  const far = r.ground.distanceFor(r.shot.power);
  const reach = (
    from: Point,
    body: number,
    dir: Point,
    len: number,
    list: Spots = spots,
    tone?: string,
  ) => {
    const hit = c.lawn.cast(list, body, dir[0], dir[1], from);
    const half = Math.min(len / 2, hit.distance);
    const end = along(from, dir, half);
    const side: Point = [-dir[1], dir[0]];
    const tail = Math.min(hit.distance, Math.max(half, 420));
    return (
      <g key={body}>
        {tail > half + 4 && <Guide a={end} b={along(from, dir, tail)} faint />}
        <g className="croq-reach">
          <Guide a={from} b={end} tone={tone} />
        </g>
        {held && half < hit.distance && (
          <Guide a={along(end, side, -12)} b={along(end, side, 12)} tone={tone} />
        )}
      </g>
    );
  };

  let lines: ReactNode;
  if (r.kind && beside >= 0) {
    const [mine, theirs] = SHARE[r.kind];
    const q = spots[beside]!;
    const alone = spots.map((p, i) => (i === r.ball || i === beside ? null : p));
    lines = (
      <>
        {theirs > 0 && reach(q, beside, d, far * theirs, alone, seatColor(beside))}
        {mine > 0 && reach(o, r.ball, d, far * mine, alone)}
      </>
    );
  } else {
    const hit = c.lawn.cast(spots, r.ball, d[0], d[1]);
    if (hit.body >= 0 && hit.distance < Math.max(far, 420)) {
      const q = spots[hit.body]!;
      const s: Point = [-hit.normal[0], -hit.normal[1]];
      const share = d[0] * s[0] + d[1] * s[1];
      const reached = hit.distance < far;
      lines = (
        <>
          {reached ? (
            <g className="croq-reach">
              <Guide a={o} b={hit.at} />
            </g>
          ) : (
            reach(o, r.ball, d, far)
          )}
          <circle cx={hit.at[0]} cy={hit.at[1]} r={R} fill="none" stroke={PAPER} strokeWidth={4} />
          {reached && <Guide a={q} b={along(q, s, R + 40 + 90 * share)} />}
        </>
      );
    } else lines = reach(o, r.ball, d, far);
  }
  return (
    <g className="croq-aim">
      {lines}
      <Mallet at={o} shot={r.shot} back={held ? power : 0.1} seat={r.ball} />
      {r.kind && <Face at={o} seat={r.ball} />}
    </g>
  );
}

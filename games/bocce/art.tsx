// The court, the balls, and the aim, seen from above.
import { type Point, type Shot, SideMark, type Spots, seatColor } from 'zolvery';
import { carryOf, GROUND, H, heading, JACK, R, SMALL, START, TOUCH, W } from './ground';

const INK = 'var(--z-ink)';
const PAPER = 'var(--z-paper)';
const C = {
  sand: '#ecdcc0',
  deep: '#e3cfae',
  grit: '#c9ad84',
  wood: '#a8744c',
  grain: '#7d5233',
};
export const EDGE = 26;

const n1 = (v: number) => Math.round(v * 10) / 10;
const xy = (p: Point) => `${n1(p[0])} ${n1(p[1])}`;
const along = (p: Point, d: Point, k: number): Point => [p[0] + d[0] * k, p[1] + d[1] * k];

/** Specks of grit, the same every time. */
const GRIT = (() => {
  let s = 7;
  const next = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  let d = '';
  for (let i = 0; i < 150; i++)
    d += `M${Math.round(10 + next() * (W - 20))} ${Math.round(10 + next() * (H - 20))}h0.1`;
  return d;
})();

export function Court({ live }: { live: boolean }) {
  return (
    <g>
      <rect
        x={-EDGE + 2}
        y={-EDGE + 2}
        width={W + 2 * EDGE - 4}
        height={H + 2 * EDGE - 4}
        rx={14}
        fill={C.wood}
        stroke={INK}
        strokeWidth={4}
      />
      <path
        d={`M${-EDGE + 4} ${-EDGE + 4}L0 0M${W + EDGE - 4} ${-EDGE + 4}L${W} 0M${-EDGE + 4} ${H + EDGE - 4}L0 ${H}M${W + EDGE - 4} ${H + EDGE - 4}L${W} ${H}`}
        stroke={C.grain}
        strokeWidth={3}
      />
      <rect x={0} y={0} width={W} height={H} fill={C.sand} />
      <rect x={0} y={0} width={START + R + 12} height={H} fill={C.deep} />
      <path d={GRIT} stroke={C.grit} strokeWidth={5} strokeLinecap="round" opacity={0.7} />
      <path d={`M${START + R + 12} 0V${H}`} stroke={PAPER} strokeWidth={5} />
      {live && (
        <path
          d={`M${START} ${R}V${H - R}`}
          stroke={C.grain}
          strokeOpacity={0.55}
          strokeWidth={4}
          strokeDasharray="2 14"
          strokeLinecap="round"
        />
      )}
      <rect x={0} y={0} width={W} height={H} fill="none" stroke={INK} strokeWidth={4} />
    </g>
  );
}

/** A bocce ball centered on the origin. */
export function BallFace({
  side,
  r = R,
  turn = 0,
  label,
}: {
  side: number;
  r?: number;
  turn?: number;
  label?: string;
}) {
  const line = r * 0.16;
  const a = n1(r * 0.52);
  const b = n1(r * 0.74);
  const c = n1(r * 0.68);
  return (
    <g>
      <circle r={r - line / 2} fill={seatColor(side)} stroke={INK} strokeWidth={line} />
      {r > 12 && (
        <g
          transform={`rotate(${n1(turn)})`}
          fill="none"
          stroke={INK}
          strokeOpacity={0.32}
          strokeWidth={r * 0.1}
        >
          <path
            d={`M${-a} ${-b}Q${-c} 0 ${-a} ${b}M${a} ${-b}Q${c} 0 ${a} ${b}M${-b} ${-a}Q0 ${-c} ${b} ${-a}M${-b} ${a}Q0 ${c} ${b} ${a}`}
          />
        </g>
      )}
      {label ? (
        <>
          <circle r={r * 0.62} fill={PAPER} />
          <text className="bocce-one" y={1} textAnchor="middle" dominantBaseline="central">
            {label}
          </text>
        </>
      ) : (
        <SideMark side={side} x={0} y={0} r={r * 0.3} />
      )}
    </g>
  );
}

export function JackFace({ r = SMALL }: { r?: number }) {
  return (
    <g>
      <circle r={r - 1.5} fill={PAPER} stroke={INK} strokeWidth={3.5} />
      <circle r={r * 0.42} fill="none" stroke={INK} strokeWidth={2.5} />
    </g>
  );
}

/** The ring a ball must get inside to score. */
export function Ring({ at, r, side }: { at: Point; r: number; side: number }) {
  return (
    <g className="bocce-ring">
      <defs>
        <clipPath id="bocce-court">
          <rect x={0} y={0} width={W} height={H} />
        </clipPath>
      </defs>
      <g clipPath="url(#bocce-court)">
        <circle cx={at[0]} cy={at[1]} r={r} fill={seatColor(side)} fillOpacity={0.12} />
        <circle
          cx={at[0]}
          cy={at[1]}
          r={r}
          fill="none"
          stroke={INK}
          strokeOpacity={0.5}
          strokeWidth={3}
          strokeDasharray="10 9"
        />
      </g>
    </g>
  );
}

function Stroke({ d, dash, faint }: { d: string; dash?: string; faint?: boolean }) {
  if (faint)
    return <path d={d} stroke={INK} strokeOpacity={0.5} strokeWidth={4} strokeDasharray="1 12" />;
  return (
    <>
      <path d={d} stroke={INK} strokeOpacity={0.55} strokeWidth={10} strokeDasharray={dash} />
      <path d={d} stroke={PAPER} strokeWidth={5} strokeDasharray={dash} />
    </>
  );
}

const seg = (a: Point, b: Point) => `M${xy(a)}L${xy(b)}`;

/** The first thing a roll meets, the pallino included. */
function meet(spots: Spots, body: number, from: Point, d: Point) {
  const balls = spots.map((p, i) => (i === JACK ? null : p));
  const c = GROUND.cast(balls, body, d[0], d[1], from);
  const j = spots[JACK];
  if (j) {
    const ox = j[0] - from[0];
    const oy = j[1] - from[1];
    const ahead = ox * d[0] + oy * d[1];
    const side = ox * ox + oy * oy - ahead * ahead;
    if (ahead > 0 && side < TOUCH * TOUCH) {
      const far = ahead - Math.sqrt(TOUCH * TOUCH - side);
      if (far < c.distance) {
        const at = along(from, d, far);
        return {
          at,
          distance: far,
          body: JACK,
          normal: [(at[0] - j[0]) / TOUCH, (at[1] - j[1]) / TOUCH] as Point,
        };
      }
    }
  }
  return c;
}

/** The aim, marked halfway along the throw. */
export function Guide({
  shot,
  from,
  spots,
  body,
  lob,
  held,
}: {
  shot: Shot;
  from: Point;
  spots: Spots;
  body: number;
  lob: boolean;
  held: boolean;
}) {
  const d = heading(shot);
  const carry = carryOf(shot.power);
  const half = carry / 2;
  const c = meet(lob ? [] : spots, body, from, d);
  const blocked = c.distance < half;
  const end = along(from, d, blocked ? c.distance : half);
  const side: Point = [-d[1], d[0]];
  const target = c.body >= 0 ? spots[c.body] : null;
  let away: Point | null = null;
  if (target)
    away = along(target, [-c.normal[0], -c.normal[1]], (c.body === JACK ? SMALL : R) + 46);
  return (
    <g className="bocce-guide" fill="none" strokeLinecap="round" opacity={held ? 1 : 0.85}>
      {!blocked && <Stroke d={seg(end, c.at)} faint />}
      <g className="bocce-reach">
        <Stroke d={seg(from, end)} dash={lob ? '1 16' : undefined} />
      </g>
      {!blocked && (
        <g className="bocce-half">
          <Stroke d={seg(along(end, side, -18), along(end, side, 18))} />
        </g>
      )}
      {target && away && (
        <>
          <circle
            cx={c.at[0]}
            cy={c.at[1]}
            r={R - 2}
            stroke={INK}
            strokeOpacity={0.55}
            strokeWidth={3.5}
          />
          <Stroke d={seg(target, away)} />
        </>
      )}
    </g>
  );
}

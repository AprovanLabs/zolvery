// How the lane looks from behind the thrower. Nothing here affects play.
import { type Point, SideMark, seatColor } from 'zolvery';
import { HAND, HOLE, L, MOUTH, R, W } from './board';

export const VW = 600;
export const VH = 770;

const INK = 'var(--z-ink)';
const PAPER = 'var(--z-paper)';
const C = {
  grass: '#cfe6b4',
  stripe: '#c3dea5',
  tuft: '#9cc47f',
  hedge: '#8cc77a',
  hedgeDark: '#6fb068',
  hedgeLight: '#b4dc9c',
  hedgeInk: '#3f7a48',
  sky: '#eef5e6',
  wood: '#f6dcae',
  grain: '#dcb27a',
  side: '#b87a43',
  sideDark: '#8f5a30',
  paint: '#c98f55',
};

/** How far the hand stands from the board in the picture. The rules use a longer lane. */
const GAP = 250;
const LANE = HAND[1] - L;

/** Depth in the picture of a place on the lane. */
function depth(y: number) {
  if (y <= L) return GAP + (L - y);
  return GAP * (1 - (y - L) / LANE);
}
const scaleAt = (y: number) => 1.5 / (1 + Math.max(-200, depth(y)) / 1800);
const groundY = (d: number) => 738 - 0.86 * d * (1 - d / 4200);

/** Height of the board's top at `y`. */
export const topAt = (y: number) => 22 + 78 * (1 - Math.max(0, Math.min(L, y)) / L);
const onBoard = (x: number, y: number) => x >= 0 && x <= W && y >= 0 && y <= L;
/** Height of whatever lies under (x, y). */
export const floorAt = (x: number, y: number) => (onBoard(x, y) ? topAt(y) : 0);

/** Where a place in the world shows in the picture. */
export function see(x: number, y: number, z = 0): Point {
  const k = scaleAt(y);
  return [VW / 2 + (x - W / 2) * k, groundY(depth(y)) - z * k * 0.72];
}
const deck = (x: number, y: number) => see(x, y, topAt(y));

/** The place on the board's plane under a point in the picture. */
export function unsee(p: Point, z: (y: number) => number): Point {
  let lo = -300;
  let hi = L + 300;
  for (let i = 0; i < 20; i++) {
    const y = (lo + hi) / 2;
    if (see(0, y, z(y))[1] < p[1]) lo = y;
    else hi = y;
  }
  return [W / 2 + (p[0] - VW / 2) / scaleAt(lo), lo];
}

const n1 = (v: number) => Math.round(v * 10) / 10;
const xy = (p: Point) => `${n1(p[0])} ${n1(p[1])}`;
const poly = (o: Point[]) => `M${o.map(xy).join('L')}Z`;
const quad = (x0: number, y0: number, x1: number, y1: number) =>
  poly([deck(x0, y0), deck(x1, y0), deck(x1, y1), deck(x0, y1)]);

/** A circle lying flat at height `z`. */
export function ring(x: number, y: number, r: number, z: (y: number) => number = topAt) {
  const o: Point[] = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const py = y + Math.sin(a) * r;
    o.push(see(x + Math.cos(a) * r, py, z(py)));
  }
  return poly(o);
}

const FLAT = (y: number) => (y <= L ? 0.62 : 0.9);

function Tuft({ x, y }: { x: number; y: number }) {
  return (
    <path
      d={`M${x - 9} ${y}l-3 -11M${x} ${y}v-15M${x + 9} ${y}l3 -11`}
      stroke={C.tuft}
      strokeWidth={4}
      strokeLinecap="round"
      fill="none"
    />
  );
}

const EDGE = 112;

function Hedge() {
  const bumps = 7;
  const w = (VW + 40) / bumps;
  let top = `M-20 ${EDGE}V70`;
  for (let i = 0; i < bumps; i++) top += `a${w / 2} ${i % 2 ? 40 : 50} 0 0 1 ${w} 0`;
  return (
    <g>
      <rect width={VW} height={EDGE} fill={C.sky} />
      <path d={`${top}V${EDGE}Z`} fill={C.hedge} stroke={C.hedgeInk} strokeWidth={4} />
      <rect x={-5} y={EDGE - 18} width={VW + 10} height={18} fill={C.hedgeDark} />
      {Array.from({ length: bumps }, (_, i) => (
        <path
          key={i}
          d={`M${-20 + w * i + 22} ${i % 2 ? 60 : 56}q10 -14 26 -14`}
          stroke={C.hedgeLight}
          strokeWidth={7}
          strokeLinecap="round"
          fill="none"
        />
      ))}
      <path d={`M0 ${EDGE}H${VW}`} stroke={C.hedgeInk} strokeWidth={4} />
    </g>
  );
}

/** The lawn. */
export const Lawn = function Lawn() {
  const stripes: string[] = [];
  for (let i = 0; i < 9; i += 2) {
    const a = -120 + i * 130;
    const y0 = i === 0 ? EDGE : groundY(depth(a));
    const y1 = groundY(depth(a + 130));
    stripes.push(`M0 ${n1(Math.max(EDGE, y0))}H${VW}V${n1(Math.min(VH, y1))}H0Z`);
  }
  return (
    <g>
      <rect width={VW} height={VH} fill={C.grass} />
      <path d={stripes.join('')} fill={C.stripe} />
      <Hedge />
      {[
        [60, 230],
        [540, 300],
        [70, 420],
        [530, 500],
        [450, 660],
        [520, 730],
        [210, 575],
        [400, 590],
      ].map(([x, y]) => (
        <Tuft key={x} x={x} y={y} />
      ))}
      {/* The line throwers stand behind. */}
      <path
        d={`M70 ${groundY(depth(HAND[1] - 90))}H${VW - 70}`}
        stroke={PAPER}
        strokeOpacity={0.8}
        strokeWidth={7}
        strokeLinecap="round"
        strokeDasharray="26 18"
      />
    </g>
  );
};

/** The board itself. */
export const Plank = function Plank() {
  const bl = deck(0, 0);
  const br = deck(W, 0);
  const fl = deck(0, L);
  const fr = deck(W, L);
  const leg = (x: number) => {
    const a = deck(x, 40);
    const b = see(x, 40, 0);
    return <path d={`M${xy(a)}L${xy(b)}`} stroke={INK} strokeWidth={20} strokeLinecap="round" />;
  };
  const legIn = (x: number) => (
    <path
      d={`M${xy(deck(x, 40))}L${xy(see(x, 40, 0))}`}
      stroke={C.sideDark}
      strokeWidth={12}
      strokeLinecap="round"
    />
  );
  const lip = 16;
  const [hx, hy] = HOLE;
  const chevron = (y: number, t: number) =>
    poly([
      deck(0, y + 70),
      deck(W / 2, y),
      deck(W, y + 70),
      deck(W, y + 70 + t),
      deck(W / 2, y + t),
      deck(0, y + 70 + t),
    ]);
  return (
    <g strokeLinejoin="round">
      <path
        d={poly([see(-6, 20), see(W + 16, 20), see(W + 12, L + 8), see(-4, L + 8)])}
        fill={INK}
        opacity={0.16}
      />
      {leg(22)}
      {leg(W - 22)}
      {legIn(22)}
      {legIn(W - 22)}
      <path
        d={poly([bl, br, fr, [fr[0], fr[1] + lip], [fl[0], fl[1] + lip], fl])}
        fill={C.side}
        stroke={INK}
        strokeWidth={5}
      />
      <path d={quad(0, 0, W, L)} fill={C.wood} />
      <path
        d={[52, 104, 156, 208].map((x) => `M${xy(deck(x, 0))}L${xy(deck(x, L))}`).join('')}
        stroke={C.grain}
        strokeWidth={2.5}
      />
      <path d={chevron(250, 46)} fill={C.paint} opacity={0.85} />
      <path d={chevron(320, 16)} fill={C.paint} opacity={0.85} />
      <path
        d={ring(hx, hy, MOUTH + 22)}
        fill="none"
        stroke={C.paint}
        strokeWidth={9}
        opacity={0.85}
      />
      <path d={ring(hx, hy, MOUTH)} fill={C.sideDark} stroke={INK} strokeWidth={5} />
      <path d={ring(hx, hy + 7, MOUTH - 5)} fill={INK} />
      <path d={quad(0, 0, W, L)} fill="none" stroke={INK} strokeWidth={5} />
    </g>
  );
};

/** The outline of a plump square bag. */
function face(r: number) {
  const a = r * 0.9;
  const c = r * 0.5;
  const o = r * 1.04;
  return `M${-c} ${-a}Q0 ${-o} ${c} ${-a}Q${a} ${-a} ${a} ${-c}Q${o} 0 ${a} ${c}Q${a} ${a} ${c} ${a}Q0 ${o} ${-c} ${a}Q${-a} ${a} ${-a} ${c}Q${-o} 0 ${-a} ${-c}Q${-a} ${-a} ${-c} ${-a}Z`;
}

/** A plump square bag centered on the origin, `r` from middle to side. */
export function BagFace({ seat, r = R, turn = 0 }: { seat: number; r?: number; turn?: number }) {
  const d = face(r);
  const s = r * 0.6;
  return (
    <g transform={`rotate(${n1(turn)})`} strokeLinejoin="round">
      <path d={d} fill={seatColor(seat)} stroke={INK} strokeWidth={r * 0.15} />
      <rect
        x={-s}
        y={-s}
        width={s * 2}
        height={s * 2}
        rx={r * 0.3}
        fill="none"
        stroke={INK}
        strokeOpacity={0.3}
        strokeWidth={r * 0.07}
        strokeDasharray={`${r * 0.14} ${r * 0.14}`}
      />
      <SideMark side={seat ? 1 : 0} x={0} y={0} r={r * 0.27} />
    </g>
  );
}

/** Each bag rests at its own angle. */
export const tilt = (i: number) => [-10, 16, 6, -18, 12, -6, 20, -14][i % 8];

/** A bag in the world. `z` is its height above the grass. */
export function Bag({
  i,
  seat,
  x,
  y,
  z,
  air = 0,
  turn = tilt(i),
  size = 1,
  squash = 0,
  fade = 1,
  label,
}: {
  i: number;
  seat: number;
  x: number;
  y: number;
  z: number;
  /** Height above what lies beneath. */
  air?: number;
  turn?: number;
  size?: number;
  squash?: number;
  fade?: number;
  label?: string;
}) {
  const k = scaleAt(y) * size;
  const [sx, sy] = see(x, y, z);
  const lift = Math.min(1, air / 160);
  const flat = FLAT(y) + (0.92 - FLAT(y)) * lift;
  const grow = 1 + lift * 0.25;
  const kx = k * grow * (1 + squash * 0.18);
  const ky = k * grow * flat * (1 - squash * 0.25);
  const thick = 7 * k;
  return (
    <g data-bag={i} opacity={fade} transform={`translate(${n1(sx)} ${n1(sy)})`}>
      {air <= 0 && (
        <ellipse cy={thick} rx={R * 1.05 * k} ry={R * 0.8 * k * flat} fill={INK} opacity={0.18} />
      )}
      <g transform={`translate(0 ${n1(thick * 0.6)}) scale(${kx} ${ky}) rotate(${n1(turn)})`}>
        <path d={face(R)} fill={INK} stroke={INK} strokeWidth={R * 0.15} />
      </g>
      <g transform={`translate(0 ${n1(-thick * 0.3)}) scale(${kx} ${ky})`}>
        <BagFace seat={seat} turn={turn} />
      </g>
      {label && (
        <text className="corn-worth" y={-2} textAnchor="middle" dominantBaseline="central">
          {label}
        </text>
      )}
    </g>
  );
}

/** The shadow under a flying bag. */
export function Shadow({ x, y, air }: { x: number; y: number; air: number }) {
  const [sx, sy] = see(x, y, floorAt(x, y));
  const k = scaleAt(y) * Math.max(0.6, 1 - air / 600);
  return (
    <ellipse
      cx={sx}
      cy={sy}
      rx={R * k}
      ry={R * 0.6 * k}
      fill={INK}
      opacity={Math.max(0.1, 0.28 - air / 1500)}
    />
  );
}

/** Dots along a path in the picture. */
export function Dots({ pts, faint }: { pts: Point[]; faint?: boolean }) {
  if (!pts.length) return null;
  const d = pts.map((p) => `M${xy(p)}h0.01`).join('');
  return (
    <g fill="none" strokeLinecap="round" opacity={faint ? 0.4 : 1}>
      <path d={d} stroke={INK} strokeWidth={faint ? 10 : 13} />
      <path d={d} stroke={PAPER} strokeWidth={faint ? 6 : 8} />
    </g>
  );
}

import { BEAM, BEAM_LEFT, below, type Pt, type Round, scatter, type Task } from './tasks';

export const ASK: Record<Task, { name: string; ask: string; how: string }> = {
  hinge: {
    name: 'Hinge',
    ask: 'Open your hinge just as wide',
    how: 'Drag the lower hinge until it matches the upper one.',
  },
  pour: {
    name: 'Half full',
    ask: 'Fill the jug exactly halfway',
    how: 'Drag the waterline. Half means half of what the jug holds.',
  },
  flock: {
    name: 'Flock',
    ask: 'Match the size of the flock',
    how: 'Slide until the lower box holds as many dots as the upper.',
  },
  rope: {
    name: 'Rope',
    ask: 'How long is this rope pulled straight?',
    how: 'Drag the end of the straight rope to match.',
  },
  size: {
    name: 'Same size',
    ask: 'Make the circle cover the same area',
    how: 'Drag the edge of the circle to resize it.',
  },
  balance: {
    name: 'Balance',
    ask: 'Where would this beam balance?',
    how: 'Each block weighs the same. The beam weighs nothing.',
  },
};

const rad = (d: number) => (d * Math.PI) / 180;
const poly = (pts: Pt[]) => pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
const along = (c: Pt, deg: number, len: number): Pt => [
  c[0] + Math.cos(rad(deg)) * len,
  c[1] + Math.sin(rad(deg)) * len,
];

const ARM = 80;

/** Where to put a hinge's pivot so the wedge sits in the middle of a box. */
function pivot(base: number, way: number, open: number, mid: Pt, len: number): Pt {
  let [x0, y0, x1, y1] = [0, 0, 0, 0];
  for (let i = 0; i <= 12; i++) {
    const [x, y] = along([0, 0], base + (way * open * i) / 12, len);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return [mid[0] - (x0 + x1) / 2, mid[1] - (y0 + y1) / 2];
}

// The copy's pivot stays put while it is dragged, centered for a wide opening.
const copyPivot = (r: Round) => pivot(r.more[1], r.more[3], 175, [160, 230], ARM);

const CIRCLE: Pt = [160, 240];
const ROPE_Y = 262;
const BEAM_Y = 170;

export const FLOCK_TOP = { x: 20, y: 18, w: 280, h: 130 };
export const FLOCK_LOW = { x: 20, y: 172, w: 280, h: 130 };

/** The guess a pointer at (x, y) on the canvas means, or null when the canvas takes no input. */
export function guessAt(r: Round, x: number, y: number): number | null {
  switch (r.task) {
    case 'hinge': {
      const [cx, cy] = copyPivot(r);
      const deg = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
      let open = ((((deg - r.more[1]) * r.more[3]) % 360) + 360) % 360;
      if (open > 270) open = 0;
      return open;
    }
    case 'pour':
      return y;
    case 'rope':
      return x - 20;
    case 'size':
      return Math.hypot(x - CIRCLE[0], y - CIRCLE[1]);
    case 'balance':
      return x;
    case 'flock':
      return null;
  }
}

function Wedge({
  c,
  base,
  way,
  open,
  len,
  kind,
}: {
  c: Pt;
  base: number;
  way: number;
  open: number;
  len: number;
  kind: 'given' | 'mine' | 'true';
}) {
  const a = along(c, base, len);
  const b = along(c, base + way * open, len);
  if (kind === 'true') return <line className="j-true" x1={c[0]} y1={c[1]} x2={b[0]} y2={b[1]} />;
  const p = along(c, base, len * 0.42);
  const q = along(c, base + way * open, len * 0.42);
  return (
    <g className={`j-${kind}`}>
      <path
        className="j-fill"
        d={`M${c[0]} ${c[1]}L${p[0]} ${p[1]}A${len * 0.42} ${len * 0.42} 0 0 ${way > 0 ? 1 : 0} ${q[0]} ${q[1]}z`}
      />
      <polyline className="j-arm" points={poly([a, c, b])} />
      <circle className="j-pin" cx={c[0]} cy={c[1]} r="5" />
      {kind === 'mine' && <circle className="j-knob" cx={b[0]} cy={b[1]} r="10" />}
    </g>
  );
}

export function Drawing({ r, guess, shown }: { r: Round; guess: number; shown: boolean }) {
  switch (r.task) {
    case 'hinge': {
      const [base, turn, way, way2] = r.more;
      const c = copyPivot(r);
      return (
        <>
          <Wedge
            c={pivot(base, way, r.answer, [160, 72], 80)}
            base={base}
            way={way}
            open={r.answer}
            len={80}
            kind="given"
          />
          <line className="j-rule" x1="20" y1="140" x2="300" y2="140" />
          <Wedge c={c} base={turn} way={way2} open={guess} len={ARM} kind="mine" />
          {shown && <Wedge c={c} base={turn} way={way2} open={r.answer} len={ARM} kind="true" />}
        </>
      );
    }
    case 'pour': {
      const water = below(r.pts, guess);
      return (
        <>
          <polygon className="j-jug" points={poly(r.pts)} />
          {water.length > 2 && <polygon className="j-water" points={poly(water)} />}
          <polygon className="j-outline" points={poly(r.pts)} />
          <line className="j-level" x1="14" y1={guess} x2="306" y2={guess} />
          <circle className="j-knob" cx="300" cy={guess} r="10" />
          {shown && <line className="j-true" x1="14" y1={r.answer} x2="306" y2={r.answer} />}
        </>
      );
    }
    case 'flock': {
      const box = (b: typeof FLOCK_TOP, n: number, seed: number, kind: string) => (
        <g className={kind}>
          <rect
            className="j-box"
            x={b.x - 8}
            y={b.y - 6}
            width={b.w + 16}
            height={b.h + 12}
            rx="14"
          />
          {scatter(n, seed, b.w, b.h, 14).map(([x, y], i) => (
            <circle key={i} className="j-dot" cx={b.x + x} cy={b.y + y} r="4.6" />
          ))}
        </g>
      );
      return (
        <>
          {box(FLOCK_TOP, r.more[2], r.more[0], 'j-given')}
          {box(FLOCK_LOW, guess, r.more[1], 'j-mine')}
        </>
      );
    }
    case 'rope':
      return (
        <>
          <polyline className="j-rope" points={poly(r.pts)} />
          <polyline className="j-rope-in" points={poly(r.pts)} />
          <line className="j-rule" x1="20" y1="222" x2="300" y2="222" />
          <line className="j-rope" x1="20" y1={ROPE_Y} x2={20 + guess} y2={ROPE_Y} />
          <line className="j-rope-in j-own" x1="20" y1={ROPE_Y} x2={20 + guess} y2={ROPE_Y} />
          <circle className="j-knob" cx={20 + guess} cy={ROPE_Y} r="10" />
          {shown && (
            <>
              <line
                className="j-true"
                x1="20"
                y1={ROPE_Y + 30}
                x2={20 + r.answer}
                y2={ROPE_Y + 30}
              />
              <line
                className="j-true"
                x1={20 + r.answer}
                y1={ROPE_Y - 16}
                x2={20 + r.answer}
                y2={ROPE_Y + 36}
              />
            </>
          )}
        </>
      );
    case 'size':
      return (
        <>
          <polygon className="j-shape" points={poly(r.pts)} />
          <circle className="j-water j-edge" cx={CIRCLE[0]} cy={CIRCLE[1]} r={guess} />
          <circle className="j-knob" cx={CIRCLE[0] + guess} cy={CIRCLE[1]} r="9" />
          {shown && <circle className="j-true" cx={CIRCLE[0]} cy={CIRCLE[1]} r={r.answer} />}
        </>
      );
    case 'balance': {
      const off = guess - r.answer;
      const tilt = shown && Math.abs(off) > 4 ? Math.max(-9, Math.min(9, -off / 4)) : 0;
      return (
        <>
          <g transform={`rotate(${tilt} ${guess} ${BEAM_Y})`}>
            {r.pts.map(([x, w]) =>
              Array.from({ length: w }, (_, k) => (
                <rect
                  key={`${x}-${k}`}
                  className="j-shape"
                  x={x - 13}
                  y={BEAM_Y - 34 - k * 24}
                  width="26"
                  height="24"
                  rx="4"
                />
              )),
            )}
            <rect
              className="j-beam"
              x={BEAM_LEFT}
              y={BEAM_Y - 10}
              width={BEAM}
              height="10"
              rx="3"
            />
          </g>
          <path className="j-water j-edge" d={`M${guess} ${BEAM_Y}l18 40h-36z`} />
          <circle className="j-knob" cx={guess} cy={BEAM_Y + 62} r="10" />
          {shown && (
            <line
              className="j-true"
              x1={r.answer}
              y1={BEAM_Y - 20}
              x2={r.answer}
              y2={BEAM_Y + 110}
            />
          )}
        </>
      );
    }
  }
}

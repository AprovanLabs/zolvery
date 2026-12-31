import {
  area,
  below,
  FLOOR,
  guessFor,
  levelFor,
  margin,
  measure,
  type Pt,
  type Round,
  scatter,
  stretch,
  sum,
  type Task,
} from './tasks';

export interface Ask {
  name: string;
  /** The goal of the round. */
  ask: string;
  /** What the given pieces do and what the player adds. `[g]` and `[m]` mark their colors. */
  detail: (r: Round) => string;
  /** How to answer. */
  how: string;
  /** What the slider changes. */
  slider: string;
  /** The button that checks the answer. */
  go: string;
  /** Words for too little and too much. */
  miss: [string, string];
  /** What a percentage margin is a share of. */
  of?: string;
}

export const ASK: Record<Task, Ask> = {
  pie: {
    name: 'Pie',
    ask: 'Fill the rest of the pie',
    detail: () =>
      'The two [g]loose slices will go into the tin. Size [m]your slice to fill the space they leave.',
    how: 'Drag around the tin to size your slice',
    slider: 'Size of your slice',
    go: 'Put the slices in',
    miss: ['Too small', 'Too big'],
  },
  tank: {
    name: 'Tank',
    ask: 'Fill the tank to the target',
    detail: (r) =>
      `The [g]${r.parts.length > 1 ? 'jugs' : 'jug'} will be emptied into the tank. Set [m]your water so it all ends at the target line.`,
    how: 'Drag up or down in the tank to set your water',
    slider: 'Height of your water',
    go: 'Pour it all in',
    miss: ['Too low', 'Too high'],
    of: 'what the tank holds up to the target',
  },
  flock: {
    name: 'Dots',
    ask: 'Match the number of dots',
    detail: () =>
      'Add [m]your dots until both bottom groups together have as many dots as the top group.',
    how: 'Use the slider to add your dots',
    slider: 'Number of your dots',
    go: 'Combine the dots',
    miss: ['Too few', 'Too many'],
  },
  bridge: {
    name: 'Bridge',
    ask: 'Close the gap',
    detail: (r) =>
      `The ${r.parts.length === 3 ? 'three' : 'two'} [g]loose planks will go across the gap. Size [m]your plank to fill the space they leave.`,
    how: 'Drag the end of your plank to size it',
    slider: 'Length of your plank',
    go: 'Lay the planks',
    miss: ['Too short', 'Too long'],
    of: 'the gap',
  },
  trail: {
    name: 'Trail',
    ask: 'Cover the trail to the flag',
    detail: () =>
      'The [g]first rope covers part of the trail. Size [m]your rope to cover the rest up to the flag.',
    how: 'Drag the end of your rope to size it',
    slider: 'Length of your rope',
    go: 'Lay the ropes',
    miss: ['Too short', 'Too long'],
    of: 'the whole trail',
  },
};

/** The detail of a round without its color marks. */
export const plain = (r: Round) => ASK[r.task].detail(r).replace(/\[[gm]\]/g, '');

/** The detail of a round with a swatch before each piece it names. */
export const Detail = ({ r }: { r: Round }) =>
  ASK[r.task]
    .detail(r)
    .split(/(\[[gm]\]\S+)/)
    .map((bit, i) =>
      bit.startsWith('[') ? (
        <span key={i} className="j-named">
          <i className={bit[1] === 'm' ? 'j-swatch j-s-mine' : 'j-swatch'} />
          {bit.slice(3)}
        </span>
      ) : (
        bit
      ),
    );

/** The margin in words. */
export function room(r: Round, leeway: number): string {
  const m = margin(r, leeway);
  if (r.task === 'pie') return `${m}°`;
  if (r.task === 'flock') return `${m} dots`;
  return `${Math.round((m / r.whole) * 100)}%`;
}

const rad = (d: number) => (d * Math.PI) / 180;
const f = (n: number) => n.toFixed(1);
const poly = (pts: Pt[]) => pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' ');
const at = (c: Pt, deg: number, len: number): Pt => [
  c[0] + Math.cos(rad(deg)) * len,
  c[1] + Math.sin(rad(deg)) * len,
];

function wedge(c: Pt, from: number, sweep: number, r: number, inner = 0): string {
  const s = Math.max(0.01, Math.min(359.9, sweep));
  const big = s > 180 ? 1 : 0;
  const a = at(c, from, r);
  const b = at(c, from + s, r);
  const outer = `M${f(a[0])} ${f(a[1])}A${r} ${r} 0 ${big} 1 ${f(b[0])} ${f(b[1])}`;
  if (!inner) return `${outer}L${f(c[0])} ${f(c[1])}z`;
  const d = at(c, from + s, inner);
  const e = at(c, from, inner);
  return `${outer}L${f(d[0])} ${f(d[1])}A${inner} ${inner} 0 ${big} 0 ${f(e[0])} ${f(e[1])}z`;
}

/** The tip of a loose slice whose outline is centered on `mid`, kept inside the canvas. */
function tipFor(mid: Pt, from: number, sweep: number, r: number, ceiling: number): Pt {
  const pts: Pt[] = [[0, 0]];
  for (let i = 0; i <= 16; i++) pts.push(at([0, 0], from + (sweep * i) / 16, r));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const x = Math.max(14 - x0, Math.min(306 - x1, mid[0] - (x0 + x1) / 2));
  return [x, Math.max(ceiling - y0, mid[1] - (y0 + y1) / 2)];
}

const PIE_R = 64;
const TIN: Pt = [160, 232];
const TIN_DONE: Pt = [160, 160];
// The player's slice ends where the seated slice begins.
const pieEnd = (r: Round) => r.more[0] + 360;

const DECK = 226;
const gapLeft = (r: Round) => 160 - r.whole / 2;

const FIRST = 222;
const RIBBON = 274;
const ribbon = (cls: string, pts: Pt[]) =>
  pts.length > 1 && (
    <>
      <polyline className="j-ribbon-edge" points={poly(pts)} />
      <polyline className={`j-ribbon ${cls}`} points={poly(pts)} />
    </>
  );

const tankSpan = (r: Round) => {
  const xs = r.shapes[0].map((q) => q[0]);
  return [Math.min(...xs), Math.max(...xs)];
};

/** Whether a press at (x, y) lands where the player's piece is sized. */
export function grabbable(r: Round, x: number, y: number): boolean {
  switch (r.task) {
    case 'pie':
      return Math.hypot(x - TIN[0], y - TIN[1]) <= PIE_R + 34;
    case 'tank':
      return x >= tankSpan(r)[0] - 16 && y >= r.shapes[0][0][1] - 16;
    case 'bridge':
      return y >= DECK - 40;
    case 'trail':
      return y >= RIBBON - 34;
    case 'flock':
      return false;
  }
}

/** The guess a pointer at (x, y) on the canvas means, or null when the canvas takes no input. */
export function guessAt(r: Round, x: number, y: number): number | null {
  switch (r.task) {
    case 'pie': {
      const deg = (Math.atan2(y - TIN[1], x - TIN[0]) * 180) / Math.PI;
      const open = (((pieEnd(r) - deg) % 360) + 360) % 360;
      return open > (r.max + 360) / 2 ? 0 : open;
    }
    case 'tank':
      return FLOOR - y;
    case 'bridge':
      return x - gapLeft(r);
    case 'trail':
      return x - 20;
    case 'flock':
      return null;
  }
}

/** The part of an outline between two waterlines. */
function between(pts: Pt[], upper: number, lower: number): Pt[] {
  const flip = (q: Pt[]) => q.map(([x, y]): Pt => [x, -y]);
  return flip(below(flip(below(pts, upper)), -lower));
}

const Arrow = ({ d }: { d: string }) => <path className="j-arrow" d={d} />;

function Note({
  x,
  y,
  children,
  anchor = 'middle',
  mine,
}: {
  x: number;
  y: number;
  children: string;
  anchor?: 'start' | 'middle' | 'end';
  mine?: boolean;
}) {
  return (
    <text className={mine ? 'j-note j-note-mine' : 'j-note'} x={x} y={y} textAnchor={anchor}>
      {children}
    </text>
  );
}

/** A handle with arrows along the way it moves. `turn` is in degrees from horizontal. */
function Knob({ x, y, turn = 0 }: { x: number; y: number; turn?: number }) {
  return (
    <g transform={`translate(${f(x)} ${f(y)}) rotate(${f(turn)})`}>
      <circle className="j-knob" r="12" />
      <path className="j-grip" d="M-3-4.5-7 0l4 4.5M3-4.5 7 0 3 4.5" />
    </g>
  );
}

const bar = (a: number, z: number, y: number) => (
  <rect
    className="j-room"
    x={Math.max(4, a)}
    y={y}
    width={Math.min(316, z) - Math.max(4, a)}
    height="10"
    rx="3"
  />
);

export function Drawing({
  r,
  guess,
  leeway,
  shown,
}: {
  r: Round;
  guess: number;
  leeway: number;
  shown: boolean;
}) {
  const m = measure(r, guess);
  const tol = margin(r, leeway);
  const lo = Math.max(0, guessFor(r, m - tol));
  const hi = guessFor(r, m + tol);

  switch (r.task) {
    case 'pie': {
      const c = shown ? TIN_DONE : TIN;
      const end = pieEnd(r);
      const meet = end - r.answer;
      const knob = at(c, end - guess, PIE_R - 6);
      const zone = (from: number, sweep: number) => (
        <path className="j-room" d={wedge(c, from, sweep, PIE_R + 18, PIE_R + 9)} />
      );
      let run = r.more[0] + r.parts[0];
      return (
        <g transform={shown ? 'translate(160 160) scale(1.5) translate(-160 -160)' : undefined}>
          {!shown && (
            <>
              <Note x={160} y={24}>
                These slices go in too
              </Note>
              <Arrow d="M160 112v24m-7-7 7 7 7-7" />
            </>
          )}
          <circle className="j-hole" cx={c[0]} cy={c[1]} r={PIE_R} />
          <path className="j-given" d={wedge(c, r.more[0], r.parts[0], PIE_R)} />
          {r.parts.slice(1).map((part, i) => {
            if (!shown) {
              const turn = r.more[i + 1];
              const tip = tipFor([i ? 240 : 80, 90], turn, part, PIE_R, 36);
              return <path key={i} className="j-given" d={wedge(tip, turn, part, PIE_R)} />;
            }
            run += part;
            return <path key={i} className="j-given j-in" d={wedge(c, run - part, part, PIE_R)} />;
          })}
          {shown && guess < r.answer && (
            <path className="j-short" d={wedge(c, meet, r.answer - guess, PIE_R)} />
          )}
          <path className="j-mine" d={wedge(c, end - guess, guess, PIE_R)} />
          {shown ? (
            <>
              {guess > r.answer && (
                <path className="j-over" d={wedge(c, end - guess, guess - r.answer, PIE_R)} />
              )}
              {zone(meet - tol, tol * 2)}
            </>
          ) : (
            <>
              {zone(end - hi, hi - lo)}
              <Knob x={knob[0]} y={knob[1]} turn={end - guess + 90} />
            </>
          )}
        </g>
      );
    }
    case 'tank': {
      const [body, ...cups] = r.shapes;
      const line = r.more[0];
      const top = body[0][1];
      const y = FLOOR - guess;
      const [left, right] = tankSpan(r);
      const cap = area(body);
      const lv = (a: number) => (a >= cap ? top : a <= 0 ? FLOOR : levelFor(body, a));
      const gauge = (a: number, b: number) => (
        <rect
          className="j-room"
          x={right + 10}
          width="10"
          y={a}
          height={Math.max(2, b - a)}
          rx="3"
        />
      );
      const walls = (q: Pt[]) => poly([...q.slice(1), q[0]]);
      // Stack the jugs under their label, clear of the arrow.
      const tall = sum(cups.map((c) => c[3][1] - c[0][1])) + 16 * (cups.length - 1);
      const shelf = Math.max(84, Math.min(FLOOR - tall, 196 - tall / 2));
      let under = shelf;
      const jugs = cups.map((c) => {
        const drop = under - c[0][1];
        under += c[3][1] - c[0][1] + 16;
        return c.map(([cx, cy]): Pt => [cx, cy + drop]);
      });
      let run = m;
      const total = m + sum(r.parts);
      const surface = lv(total);
      const inside = guess > 46;
      return (
        <>
          {jugs.map((c, i) => (
            <g key={i}>
              {!shown && <polygon className="j-given-water" points={poly(c)} />}
              <polyline className="j-outline" points={walls(c)} />
            </g>
          ))}
          {shown ? (
            <Note x={64} y={shelf - 14}>
              Poured in
            </Note>
          ) : (
            <>
              <Note x={18} y={30} anchor="start">
                Poured in next
              </Note>
              <Arrow d={`M64 ${shelf - 12}V62q0-16 16-16h118q16 0 16 16v8m-8-8 8 8 8-8`} />
            </>
          )}
          <polygon className="j-hole" points={poly(body)} />
          {guess > 0 && <polygon className="j-water" points={poly(below(body, y))} />}
          {shown &&
            r.parts.map((part, i) => {
              const a = lv(run);
              run += part;
              const b = lv(run);
              return a - b > 0.5 ? (
                <polygon
                  key={i}
                  className="j-given-water j-in"
                  points={poly(between(body, b, a))}
                />
              ) : null;
            })}
          {shown && surface < line - 0.5 && (
            <polygon className="j-over" points={poly(between(body, surface, line))} />
          )}
          {shown && surface > line + 0.5 && (
            <polygon className="j-short" points={poly(between(body, line, surface))} />
          )}
          {shown && total > cap && (
            <path
              className="j-spill"
              d={`M${body[0][0]} ${top}q-12 2-12 34M${body[1][0]} ${top}q12 2 12 34`}
            />
          )}
          <polyline className="j-outline" points={walls(body)} />
          <line className="j-goal" x1={left - 6} y1={line} x2={right + 6} y2={line} />
          <Note x={214} y={line - 10}>
            Target
          </Note>
          {shown ? (
            gauge(lv(r.whole + tol), lv(r.whole - tol))
          ) : (
            <>
              {gauge(FLOOR - hi, FLOOR - lo)}
              <line className="j-level" x1={left - 6} y1={y} x2={right + 6} y2={y} />
              {(inside || Math.abs(y - 20 - (line - 14)) > 20) && (
                <Note x={214} y={inside ? y + 30 : y - 18} mine>
                  Yours
                </Note>
              )}
              <Knob x={214} y={y} turn={90} />
            </>
          )}
        </>
      );
    }
    case 'flock': {
      const k = r.parts[0];
      const dots = (pts: Pt[], x: number, y: number, kind: (i: number) => string) =>
        pts.map(([px, py], i) => (
          <circle key={i} className={kind(i)} cx={x + px} cy={y + py} r="4" />
        ));
      return (
        <>
          <Note x={14} y={22} anchor="start">
            {shown ? `Target: ${r.whole} dots` : 'Match this many'}
          </Note>
          <rect className="j-pen" x="12" y="30" width="296" height="108" rx="12" />
          {dots(scatter(r.whole, r.more[0], 284, 100, 14), 18, 34, () => 'j-dot')}
          {shown ? (
            <>
              <Note x={14} y={166} anchor="start">
                {`Yours together: ${k + guess} dots`}
              </Note>
              <rect className="j-pen j-own" x="12" y="174" width="296" height="136" rx="12" />
              {dots(scatter(Math.max(k + guess, r.whole), r.more[2], 284, 128, 14), 18, 178, (i) =>
                i >= k + guess
                  ? 'j-dot-short'
                  : i >= r.whole
                    ? 'j-dot-over'
                    : i < k
                      ? 'j-dot-given'
                      : 'j-dot-mine',
              )}
            </>
          ) : (
            <>
              <Note x={14} y={166} anchor="start">
                These count
              </Note>
              <rect className="j-pen" x="12" y="174" width="84" height="136" rx="12" />
              {dots(scatter(k, r.more[1], 78, 128, 13), 15, 178, () => 'j-dot-given')}
              <Arrow d="M102 242h16m-8-8v16" />
              <Note x={216} y={166} mine>
                Yours
              </Note>
              <rect className="j-pen j-own" x="124" y="174" width="184" height="136" rx="12" />
              {dots(scatter(guess, r.more[2], 176, 128, 14), 128, 178, () => 'j-dot-mine')}
            </>
          )}
        </>
      );
    }
    case 'bridge': {
      const x0 = gapLeft(r);
      const x1 = x0 + r.whole;
      const meet = x0 + r.answer;
      const n = r.parts.length;
      let run = x1;
      const plank = (cls: string, a: number, w: number, key?: number) => (
        <rect key={key} className={cls} x={a} y={DECK} width={w} height="20" rx="3" />
      );
      return (
        <g transform={shown ? 'translate(0 -80)' : undefined}>
          <path
            className="j-cliff"
            d={`M-5 ${DECK}H${x0}l-10 200H-5zM325 ${DECK}H${x1}l10 200H325z`}
          />
          <rect className="j-hole" x={x0} y={DECK} width={r.whole} height="20" />
          {!shown && (
            <>
              <Note x={160} y={26}>
                These planks go in too
              </Note>
              <Arrow d="M160 166v30m-7-7 7 7 7-7" />
              <Note x={x0 + 4} y={DECK - 12} anchor="start" mine>
                Yours
              </Note>
            </>
          )}
          {r.parts.map((part, i) => {
            if (!shown) {
              const cx = (320 / n) * (i + 0.5);
              const cy = n === 2 ? 100 : i % 2 ? 116 : 92;
              return (
                <rect
                  key={i}
                  className="j-given"
                  x={cx - part / 2}
                  y={cy - 10}
                  width={part}
                  height="20"
                  rx="3"
                  transform={`rotate(${r.more[i]} ${cx} ${cy})`}
                />
              );
            }
            run -= part;
            return plank('j-given j-in', run, part, i);
          })}
          {shown && guess < r.answer && plank('j-short', x0 + guess, r.answer - guess)}
          {plank('j-mine', x0, guess)}
          {shown ? (
            <>
              {guess > r.answer && plank('j-over', meet, guess - r.answer)}
              {bar(meet - tol, meet + tol, DECK + 32)}
            </>
          ) : (
            <>
              {bar(x0 + lo, x0 + hi, DECK + 32)}
              <Knob x={x0 + guess} y={DECK + 10} />
            </>
          )}
        </g>
      );
    }
    case 'trail': {
      const path = r.shapes[0];
      const part = r.parts[0];
      const [sx, sy] = path[0];
      const [ex, ey] = path[path.length - 1];
      const reach = part + guess;
      // Carry the last leg on past the flag, so the margin shows on both sides.
      const [px, py] = path[path.length - 2];
      const k = 60 / Math.hypot(ex - px, ey - py);
      const long: Pt[] = [...path, [ex + (ex - px) * k, ey + (ey - py) * k]];
      const extra = reach > r.whole + 0.5;
      return (
        <>
          <g transform={shown ? (extra ? undefined : 'translate(0 50)') : 'translate(0 -4)'}>
            {shown && (
              <polyline
                className="j-r-room"
                points={poly(stretch(long, r.whole - tol, r.whole + tol))}
              />
            )}
            <polyline className="j-trail-bed" points={poly(path)} />
            <polyline className="j-trail" points={poly(path)} />
            {shown && (
              <>
                {ribbon('j-r-given', stretch(path, 0, part))}
                {reach < r.whole && (
                  <polyline className="j-r-short" points={poly(stretch(path, reach, r.whole))} />
                )}
                {ribbon('j-r-mine', stretch(path, part, reach))}
              </>
            )}
            <circle className="j-post" cx={sx} cy={sy} r="7" />
            <path className="j-flag" d={`M${ex} ${ey}v-30l20 8-20 8`} />
            {!shown && (
              <Note x={sx - 8} y={sy < 100 ? sy - 15 : sy + 24} anchor="start">
                Start
              </Note>
            )}
          </g>
          {shown ? (
            extra && (
              <>
                <Note x={20} y={240} anchor="start">
                  Left over past the flag
                </Note>
                {ribbon('j-r-over', [
                  [20, 262],
                  [20 + Math.min(280, reach - r.whole), 262],
                ])}
              </>
            )
          ) : (
            <>
              <Note x={16} y={FIRST - 15} anchor="start">
                1. First rope, laid from the start
              </Note>
              {ribbon('j-r-given', [
                [20, FIRST],
                [20 + part, FIRST],
              ])}
              <Note x={16} y={RIBBON - 20} anchor="start" mine>
                2. Your rope, on to the flag
              </Note>
              {ribbon('j-r-mine', [
                [20, RIBBON],
                [20 + guess, RIBBON],
              ])}
              {bar(20 + lo, 20 + hi, RIBBON + 20)}
              <Knob x={20 + guess} y={RIBBON} />
            </>
          )}
        </>
      );
    }
  }
}

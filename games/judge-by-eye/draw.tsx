import {
  area,
  below,
  FIT,
  FLOOR,
  guessFor,
  levelFor,
  margin,
  measure,
  type Pt,
  points,
  type Round,
  scatter,
  stretch,
  sum,
  type Task,
} from './tasks';

export const ASK: Record<Task, { name: string; ask: string; how: string }> = {
  pie: {
    name: 'Pie',
    ask: 'Cut the last slice',
    how: 'The loose slices go in too. Size yours to fill the tin.',
  },
  tank: {
    name: 'Tank',
    ask: 'Leave room for more water',
    how: 'The water on the left gets poured in. Make it all end on the dashed line.',
  },
  flock: {
    name: 'Flock',
    ask: 'Even out the two pens',
    how: 'The dots on the left join yours. Add enough to match the top pen.',
  },
  bridge: {
    name: 'Bridge',
    ask: 'Cut the last plank',
    how: 'The loose planks go in too. Size yours to close the gap.',
  },
  trail: {
    name: 'Trail',
    ask: 'Finish covering the trail',
    how: 'The loose ribbon covers the start. Size yours to reach the flag.',
  },
};

/** The margin in words. */
export function room(r: Round, leeway: number): string {
  const m = margin(r, leeway);
  if (r.task === 'pie') return `±${m}°`;
  if (r.task === 'flock') return `±${m}`;
  return `±${Math.round((m / r.whole) * 100)}%`;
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

/** The tip of a loose slice whose outline is centered on `mid`. */
function tipFor(mid: Pt, from: number, sweep: number, r: number): Pt {
  const pts: Pt[] = [[0, 0]];
  for (let i = 0; i <= 16; i++) pts.push(at([0, 0], from + (sweep * i) / 16, r));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [
    mid[0] - (Math.min(...xs) + Math.max(...xs)) / 2,
    mid[1] - (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
}

const TIN: Pt = [160, 222];
const PIE_R = 70;
// The player's slice ends where the seated slice begins.
const pieEnd = (r: Round) => r.more[0] + 360;

const DECK = 236;
const gapLeft = (r: Round) => 160 - r.whole / 2;

const RIBBON = 262;
const ribbon = (cls: string, pts: Pt[]) =>
  pts.length > 1 && (
    <>
      <polyline className="j-ribbon-edge" points={poly(pts)} />
      <polyline className={`j-ribbon ${cls}`} points={poly(pts)} />
    </>
  );

const given = (i: number) => `j-given j-g${i % 3}`;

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
  const p = points(r, guess, leeway);
  const verdict = (y: number) => (
    <text className="j-verdict" x="160" y={y} textAnchor="middle">
      {p === FIT ? 'It fits!' : p ? 'So close' : 'Missed'}
    </text>
  );

  switch (r.task) {
    case 'pie': {
      const end = pieEnd(r);
      const meet = end - r.answer;
      const knob = at(TIN, end - guess, PIE_R - 4);
      let run = r.more[0] + r.parts[0];
      return (
        <>
          <circle className="j-hole" cx={TIN[0]} cy={TIN[1]} r={PIE_R} />
          <path className={given(0)} d={wedge(TIN, r.more[0], r.parts[0], PIE_R)} />
          {r.parts.slice(1).map((part, i) => {
            if (!shown) {
              const turn = r.more[i + 1];
              const tip = tipFor([i ? 236 : 84, 68], turn, part, PIE_R);
              return <path key={i} className={given(i + 1)} d={wedge(tip, turn, part, PIE_R)} />;
            }
            run += part;
            return (
              <path
                key={i}
                className={`${given(i + 1)} j-in`}
                d={wedge(TIN, run - part, part, PIE_R)}
              />
            );
          })}
          {shown && guess < r.answer && (
            <path className="j-short" d={wedge(TIN, meet, r.answer - guess, PIE_R)} />
          )}
          <path className="j-mine" d={wedge(TIN, end - guess, guess, PIE_R)} />
          {shown ? (
            <>
              {guess > r.answer && (
                <path className="j-over" d={wedge(TIN, end - guess, guess - r.answer, PIE_R)} />
              )}
              <path
                className="j-room"
                d={wedge(TIN, meet - tol, tol * 2, PIE_R + 20, PIE_R + 12)}
              />
              {verdict(84)}
            </>
          ) : (
            <>
              <path className="j-room" d={wedge(TIN, end - hi, hi - lo, PIE_R + 20, PIE_R + 12)} />
              <circle className="j-knob" cx={knob[0]} cy={knob[1]} r="10" />
            </>
          )}
        </>
      );
    }
    case 'tank': {
      const [body, ...cups] = r.shapes;
      const line = r.more[0];
      const top = body[0][1];
      const y = FLOOR - guess;
      const xs = body.map((q) => q[0]);
      const left = Math.min(...xs);
      const right = Math.max(...xs);
      const cap = area(body);
      const lv = (a: number) => (a >= cap ? top : a <= 0 ? FLOOR : levelFor(body, a));
      const gauge = (a: number, b: number) => (
        <rect
          className="j-room"
          x={right + 12}
          width="9"
          y={a}
          height={Math.max(2, b - a)}
          rx="3"
        />
      );
      let run = m;
      const total = m + sum(r.parts);
      const surface = lv(total);
      return (
        <>
          {cups.map((c, i) => (
            <polygon key={i} className={shown ? 'j-hole' : `j-given j-w${i}`} points={poly(c)} />
          ))}
          {!shown && <Arrow d="M64 52C70 18 190 14 210 66m-11-8l11 8 5-12" />}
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
                  className={`j-given j-w${i} j-in`}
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
          <polyline className="j-outline" points={poly([...body.slice(1), body[0]])} />
          <line className="j-goal" x1={left - 6} y1={line} x2={right + 8} y2={line} />
          {shown ? (
            <>
              {gauge(lv(r.whole + tol), lv(r.whole - tol))}
              {verdict(50)}
            </>
          ) : (
            <>
              {gauge(FLOOR - hi, FLOOR - lo)}
              <line className="j-level" x1={left - 6} y1={y} x2={right + 8} y2={y} />
              <circle className="j-knob" cx="214" cy={y} r="10" />
            </>
          )}
        </>
      );
    }
    case 'flock': {
      const k = r.parts[0];
      const dots = (pts: Pt[], x: number, y: number, kind: (i: number) => string) =>
        pts.map(([px, py], i) => (
          <circle key={i} className={kind(i)} cx={x + px} cy={y + py} r="4.2" />
        ));
      return (
        <>
          <rect className="j-pen" x="12" y="12" width="296" height="124" rx="14" />
          {dots(scatter(r.whole, r.more[0], 280, 112, 14), 20, 18, () => 'j-dot')}
          {shown ? (
            <>
              <rect className="j-pen j-own" x="12" y="160" width="296" height="148" rx="14" />
              {dots(scatter(Math.max(k + guess, r.whole), r.more[2], 280, 140, 14), 20, 164, (i) =>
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
              <rect className="j-pen" x="12" y="176" width="84" height="116" rx="14" />
              {dots(scatter(k, r.more[1], 78, 104, 13), 15, 182, () => 'j-dot-given')}
              <Arrow d="M102 234h18m-7-7l7 7-7 7" />
              <rect className="j-pen j-own" x="126" y="160" width="182" height="148" rx="14" />
              {dots(scatter(guess, r.more[2], 168, 140, 14), 133, 164, () => 'j-dot-mine')}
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
        <rect key={key} className={cls} x={a} y={DECK} width={w} height="18" rx="3" />
      );
      const gauge = (a: number, z: number) => (
        <rect className="j-room" x={a} y={DECK + 28} width={z - a} height="9" rx="3" />
      );
      return (
        <>
          <path
            className="j-cliff"
            d={`M-5 ${DECK}H${x0}l-8 100H-5zM325 ${DECK}H${x1}l8 100H325z`}
          />
          <rect className="j-hole" x={x0} y={DECK} width={r.whole} height="18" />
          {r.parts.map((part, i) => {
            if (!shown) {
              const cx = (320 / n) * (i + 0.5);
              const cy = i % 2 ? 112 : 84;
              return (
                <rect
                  key={i}
                  className={given(i)}
                  x={cx - part / 2}
                  y={cy - 9}
                  width={part}
                  height="18"
                  rx="3"
                  transform={`rotate(${r.more[i]} ${cx} ${cy})`}
                />
              );
            }
            run -= part;
            return plank(`${given(i)} j-in`, run, part, i);
          })}
          {shown && guess < r.answer && plank('j-short', x0 + guess, r.answer - guess)}
          {plank('j-mine', x0, guess)}
          {shown ? (
            <>
              {guess > r.answer && plank('j-over', meet, guess - r.answer)}
              {gauge(meet - tol, meet + tol)}
              {verdict(120)}
            </>
          ) : (
            <>
              <Arrow d="M160 180v30m-8-8l8 8 8-8" />
              {gauge(x0 + lo, x0 + hi)}
              <circle className="j-knob" cx={x0 + guess} cy={DECK + 9} r="10" />
            </>
          )}
        </>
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
      return (
        <>
          {shown && (
            <polyline
              className="j-r-room"
              points={poly(stretch(long, r.whole - tol, r.whole + tol))}
            />
          )}
          <polyline className="j-trail" points={poly(path)} />
          {shown ? (
            <>
              {ribbon('j-r-given', stretch(path, 0, part))}
              {reach < r.whole && (
                <polyline className="j-r-short" points={poly(stretch(path, reach, r.whole))} />
              )}
              {ribbon('j-r-mine', stretch(path, part, reach))}
              {verdict(reach > r.whole + 0.5 ? 232 : RIBBON)}
              {reach > r.whole + 0.5 && (
                <>
                  <text className="j-note" x="20" y="262">
                    Left over
                  </text>
                  {ribbon('j-r-over', [
                    [20, 284],
                    [20 + Math.min(280, reach - r.whole), 284],
                  ])}
                </>
              )}
            </>
          ) : (
            <>
              {ribbon('j-r-given', [
                [20, 206],
                [20 + part, 206],
              ])}
              <Arrow d={`M${sx} 192V${sy + 16}m-7 8l7-8 7 8`} />
              {ribbon('j-r-mine', [
                [20, RIBBON],
                [20 + guess, RIBBON],
              ])}
              <rect
                className="j-room"
                x={20 + lo}
                y={RIBBON + 18}
                width={Math.min(318, 20 + hi) - 20 - lo}
                height="9"
                rx="3"
              />
              <circle className="j-knob" cx={20 + guess} cy={RIBBON} r="10" />
            </>
          )}
          <circle className="j-post" cx={sx} cy={sy} r="7" />
          <path className="j-flag" d={`M${ex} ${ey}v-30l20 8-20 8`} />
        </>
      );
    }
  }
}

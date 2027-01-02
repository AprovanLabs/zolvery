// Draws the slopes of a `SlopeField` as stepped bands with arrows pointing downhill.
import { memo, type ReactNode, useId } from 'react';
import type { Point } from '../play/physics';
import type { Slope, SlopeField } from '../play/slopes';

export interface SlopePaints {
  /** Bands from the lowest ground to the highest. */
  bands?: readonly string[];
  /** Lines between bands. */
  line?: string;
  /** Arrows pointing downhill. */
  arrow?: string;
}

const BANDS = ['#4a9f63', '#6cc07c', '#93d48f', '#bfe6a8'];

interface SlopeProps {
  field: SlopeField;
  /** Width and height to clip to. */
  width?: number;
  height?: number;
  /** Size of the arrows. Defaults to 1, which suits a table about 1000 wide. */
  scale?: number;
  paints?: SlopePaints;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function frameOf(s: Slope) {
  const [ax, ay] = s.from;
  const [bx, by] = s.to ?? s.from;
  const l = Math.hypot(bx - ax, by - ay);
  const ux = l > 0 ? (bx - ax) / l : 1;
  const uy = l > 0 ? (by - ay) / l : 0;
  return { ax, ay, bx, by, l, ux, uy, turn: (Math.atan2(uy, ux) * 180) / Math.PI };
}

function Capsule({
  s,
  r,
  ...rest
}: {
  s: Slope;
  r: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
}) {
  const f = frameOf(s);
  if (f.l === 0) return <circle cx={f.ax} cy={f.ay} r={r} {...rest} />;
  return (
    <rect
      transform={`translate(${f.ax} ${f.ay}) rotate(${f.turn})`}
      x={-r}
      y={-r}
      width={f.l + 2 * r}
      height={2 * r}
      rx={r}
      {...rest}
    />
  );
}

/** Downhill direction and half the depth of a ramp. */
function fallOf(s: Slope) {
  const f = frameOf(s);
  let [fx, fy] = s.fall ?? [f.ux, f.uy];
  const n = Math.hypot(fx, fy) || 1;
  fx /= n;
  fy /= n;
  const along = Math.abs(fx * f.ux + fy * f.uy);
  const across = Math.abs(-fy * f.ux + fx * f.uy);
  return {
    fx,
    fy,
    mx: (f.ax + f.bx) / 2,
    my: (f.ay + f.by) / 2,
    deep: s.r + (along * f.l) / 2,
    wide: s.r + (across * f.l) / 2,
  };
}

function inside(s: Slope, x: number, y: number, margin: number) {
  const f = frameOf(s);
  const t = Math.max(0, Math.min(f.l, (x - f.ax) * f.ux + (y - f.ay) * f.uy));
  return Math.hypot(x - f.ax - f.ux * t, y - f.ay - f.uy * t) <= s.r - margin;
}

/** Places for arrows on a slope. */
function marks(s: Slope, k: number): Point[] {
  const out: Point[] = [];
  const f = frameOf(s);
  if (s.shape === 'ramp') {
    const { fx, fy, mx, my, deep, wide } = fallOf(s);
    const step = 62 * k;
    const rows = Math.max(1, Math.round((deep * 2 - 30 * k) / step));
    const cols = Math.max(1, Math.round((wide * 2 - 20 * k) / step));
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const a = ((i + 0.5) / rows - 0.5) * (deep * 2 - 24 * k);
        const b = ((j + 0.5) / cols - 0.5) * (wide * 2 - 16 * k) + (i % 2 && cols > 1 ? 8 * k : 0);
        const x = mx + fx * a - fy * b;
        const y = my + fy * a + fx * b;
        if (inside(s, x, y, 20 * k)) out.push([x, y]);
      }
    if (!out.length) out.push([mx, my]);
    return out;
  }
  const d = s.r * 0.62;
  const put = (t: number, a: number) => {
    const c = Math.cos(a);
    const n = Math.sin(a);
    out.push([f.ax + f.ux * (t + c * d) - f.uy * n * d, f.ay + f.uy * (t + c * d) + f.ux * n * d]);
  };
  if (f.l < s.r * 0.4) {
    const n = s.r > 85 * k ? 6 : 4;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      out.push([(f.ax + f.bx) / 2 + Math.cos(a) * d, (f.ay + f.by) / 2 + Math.sin(a) * d]);
    }
    return out;
  }
  const n = Math.max(1, Math.round(f.l / (70 * k)));
  for (let i = 0; i <= n; i++) {
    const t = (f.l * i) / n;
    const lean = i === 0 ? 0.45 : i === n ? -0.45 : 0;
    put(t, Math.PI / 2 + lean);
    put(t, -Math.PI / 2 - lean);
  }
  put(f.l, 0);
  put(0, Math.PI);
  return out;
}

function Drawn({
  s,
  field,
  id,
  k,
  bands,
  line,
  arrow,
}: {
  s: Slope;
  field: SlopeField;
  id: string;
  k: number;
  bands: readonly string[];
  line: string;
  arrow: string;
}) {
  const n = bands.length;
  const edge = { stroke: line, strokeWidth: 2.5 * k, strokeOpacity: 0.45 };
  let body: ReactNode;
  if (s.shape === 'ramp') {
    const { fx, fy, mx, my, deep, wide } = fallOf(s);
    const turn = (Math.atan2(fy, fx) * 180) / Math.PI;
    const h = (deep * 2) / n;
    body = (
      <g clipPath={`url(#${id})`}>
        <g transform={`translate(${r1(mx)} ${r1(my)}) rotate(${r1(turn)})`}>
          {bands.map((fill, i) => (
            <rect
              key={i}
              x={deep - (i + 1) * h - 1}
              y={-wide - 4}
              width={h + 2}
              height={wide * 2 + 8}
              fill={fill}
            />
          ))}
          {bands.slice(1).map((_, i) => {
            const x = deep - (i + 1) * h;
            return <path key={i} d={`M${r1(x)} ${-wide}V${wide}`} {...edge} />;
          })}
        </g>
      </g>
    );
  } else {
    const order = s.shape === 'hill' ? bands : bands.slice().reverse();
    body = order.map((fill, i) => (
      <Capsule key={i} s={s} r={s.r * (1 - (i / n) * 0.92)} fill={fill} {...(i ? edge : {})} />
    ));
  }
  let d = '';
  const len = (s.steep ?? 0.8) > 1 ? 17 : 13;
  for (const [x, y] of marks(s, k)) {
    if (field.at(x, y) !== s) continue;
    const [px, py] = field.pull(x, y);
    const m = Math.hypot(px, py);
    if (!m) continue;
    const ux = (px / m) * k;
    const uy = (py / m) * k;
    const p = (a: number, b: number) => `${r1(x + ux * a - uy * b)} ${r1(y + uy * a + ux * b)}`;
    d += `M${p(-len, 0)}L${p(len, 0)}M${p(len - 10, -9)}L${p(len, 0)}L${p(len - 10, 9)}`;
  }
  return (
    <g data-slope={s.shape}>
      {s.shape === 'ramp' && (
        <clipPath id={id}>
          <Capsule s={s} r={s.r} />
        </clipPath>
      )}
      {body}
      <Capsule s={s} r={s.r} fill="none" stroke={line} strokeWidth={3 * k} strokeOpacity={0.6} />
      <path
        d={d}
        fill="none"
        stroke={arrow}
        strokeWidth={5 * k}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

const All = memo(function All({ field, width, height, scale = 1, paints }: SlopeProps) {
  const id = `s${useId().replace(/\W/g, '')}`;
  const clip = width !== undefined && height !== undefined;
  return (
    <g data-slopes="" pointerEvents="none" clipPath={clip ? `url(#${id})` : undefined}>
      {clip && (
        <clipPath id={id}>
          <rect width={width} height={height} />
        </clipPath>
      )}
      {field.slopes.map((s, i) => (
        <Drawn
          key={i}
          s={s}
          field={field}
          id={`${id}-${i}`}
          k={scale}
          bands={paints?.bands ?? BANDS}
          line={paints?.line ?? '#2f7a4a'}
          arrow={paints?.arrow ?? '#2c6e45'}
        />
      ))}
    </g>
  );
});

/** Slopes drawn in table units, with lighter ground higher up and arrows pointing downhill. */
export function SlopeGround(props: SlopeProps) {
  return <All {...props} />;
}

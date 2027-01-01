// Straights joined by circular bends. Shared by `raceTrack` and `generateTrack`.
import type { Point } from './physics';

type Bent = readonly [number, number, number];

interface Bend {
  /** How far before its corner the bend starts. */
  cut: number;
  /** The radius that fits. 0 for a corner that doesn't turn. */
  radius: number;
  /** 1 turning right, -1 turning left. */
  turn: number;
}

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** Fits a circular bend into each corner, shrinking bends that don't fit on a shared edge. */
export function fitBends(corners: readonly Bent[]) {
  const n = corners.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const edge: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % n];
    const l = len(b[0] - a[0], b[1] - a[1]);
    edge.push(l);
    dx.push(l ? (b[0] - a[0]) / l : 0);
    dy.push(l ? (b[1] - a[1]) / l : 0);
  }
  const bends: Bend[] = [];
  const half: number[] = [];
  for (let i = 0; i < n; i++) {
    const h = (i + n - 1) % n;
    const cos = dx[h] * dx[i] + dy[h] * dy[i];
    const sin = dx[h] * dy[i] - dy[h] * dx[i];
    const r = corners[i][2] ?? 0;
    if (r <= 0 || Math.abs(sin) < 1e-4 || cos < -0.98) {
      bends.push({ cut: 0, radius: 0, turn: 0 });
      half.push(1);
      continue;
    }
    bends.push({ cut: (r * Math.abs(sin)) / (1 + cos), radius: r, turn: sin > 0 ? 1 : -1 });
    half.push(Math.sqrt((1 + cos) / 2));
  }
  const scale = bends.map(() => 1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const need = bends[i].cut + bends[j].cut;
    if (need > edge[i]) {
      const k = edge[i] / need;
      scale[i] = Math.min(scale[i], k);
      scale[j] = Math.min(scale[j], k);
    }
  }
  for (let i = 0; i < n; i++) {
    bends[i].cut *= scale[i];
    bends[i].radius *= scale[i];
  }
  return { bends, dx, dy, edge, half };
}

/** Points around the loop of straights and bends, starting at the first corner. */
export function bendPath(corners: readonly Bent[], steps = 10): Point[] {
  const { bends, dx, dy, half } = fitBends(corners);
  const n = corners.length;
  const out: Point[] = [];
  const push = (x: number, y: number) => {
    const last = out[out.length - 1];
    if (!last || len(last[0] - x, last[1] - y) > 1e-6) out.push([x, y]);
  };
  for (let i = 0; i < n; i++) {
    const [x, y] = corners[i];
    const d = bends[i].cut;
    if (d <= 0) {
      push(x, y);
      continue;
    }
    const h = (i + n - 1) % n;
    const ax = x - dx[h] * d;
    const ay = y - dy[h] * d;
    const bx = x + dx[i] * d;
    const by = y + dy[i] * d;
    // A rational curve with this weight is an exact arc of a circle.
    const w = half[i];
    const count = Math.max(2, Math.ceil(steps * (1.2 - w)));
    for (let k = 0; k <= count; k++) {
      const t = k / count;
      const p = (1 - t) * (1 - t);
      const m = 2 * w * t * (1 - t);
      const q = t * t;
      const sum = p + m + q;
      push((p * ax + m * x + q * bx) / sum, (p * ay + m * y + q * by) / sum);
    }
  }
  if (
    out.length > 1 &&
    len(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-6
  )
    out.pop();
  return out;
}

/** Where segment a-b crosses c-e, as shares along each, or null. */
export function crossAt(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  ex: number,
  ey: number,
): [number, number] | null {
  if (
    Math.max(ax, bx) < Math.min(cx, ex) ||
    Math.max(cx, ex) < Math.min(ax, bx) ||
    Math.max(ay, by) < Math.min(cy, ey) ||
    Math.max(cy, ey) < Math.min(ay, by)
  )
    return null;
  const rx = bx - ax;
  const ry = by - ay;
  const sx = ex - cx;
  const sy = ey - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? [t, u] : null;
}

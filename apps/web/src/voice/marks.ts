// Works out what to draw over the board for the choices in the pill.
import { type Found, LOCATE_LIMITS, type Placed } from 'zolvery/locate';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Mark {
  /** Spots whose union it outlines. */
  spots: number[];
  /** Where a travelling piece lands. */
  to?: boolean;
  /** The option it numbers. */
  n?: number;
  /** Milliseconds before it appears. */
  lag: number;
  /** Whether a ripple leaves it when the move plays. */
  lands?: boolean;
  /** The option it belongs to. */
  of: number;
}

export interface Drawing {
  marks: Mark[];
  arrow?: { from: number[]; to: number[] };
  /** Whether some option does more than its mark shows, such as where a piece goes. */
  partial?: boolean;
}

/** Most things outlined for one choice. */
const MOST = 6;

const key = (s: number[]) => s.join();

/** What to draw for one choice, or for several numbered options. */
export function arrange(found: (Found | null)[], ask: boolean): Drawing {
  if (!ask) {
    const f = found[0];
    if (!f?.at.length) return { marks: [] };
    if (f.travels && f.at.length >= 2) {
      const [from, to, ...more] = f.at;
      return {
        marks: [
          { spots: from, lag: 0, of: 0 },
          { spots: to, to: true, lag: 300, lands: true, of: 0 },
          ...more.slice(0, MOST - 2).map((spots) => ({ spots, lag: 60, of: 0 })),
        ],
        arrow: { from, to },
      };
    }
    return {
      marks: f.at
        .slice(0, MOST)
        .map((spots, i) => ({ spots, lag: i ? 60 : 0, lands: true, of: 0 })),
    };
  }
  const firsts = found.map((f) => (f?.at[0] ? key(f.at[0]) : null));
  const count = (l: (string | null)[], k: string | null) => l.filter((x) => x === k).length;
  // Options that start from one piece are told apart by where they end.
  const chosen = found.map((f, i) => {
    if (!f?.at.length) return null;
    if (count(firsts, firsts[i]) > 1 && f.at.length > 1) return f.at[f.at.length - 1];
    return f.at[0];
  });
  const keys = chosen.map((c) => (c ? key(c) : null));
  const marks: Mark[] = [];
  const done = new Set<string>();
  chosen.forEach((spots, i) => {
    const k = keys[i];
    if (!spots || !k || done.has(k)) return;
    done.add(k);
    const alone = count(keys, k) === 1;
    marks.push({
      spots,
      ...(alone ? { n: i + 1 } : {}),
      lag: 100 + 90 * i,
      lands: alone,
      of: i,
    });
  });
  const partial = found.some((f) => f && (f.partial || f.at.length > 1));
  return partial ? { marks, partial } : { marks };
}

/** A light outline on each thing that can be picked, or nothing unless all can have one. */
export function arrangeAll(found: (Found | null)[]): Drawing {
  const marks: Mark[] = [];
  const done = new Set<string>();
  for (const [i, f] of found.entries()) {
    const spots = f?.at.length === 1 ? f.at[0] : null;
    if (!spots || done.has(key(spots))) return { marks: [] };
    done.add(key(spots));
    marks.push({ spots, lag: 30 * i, of: i });
  }
  return spotsOf({ marks }).length > LOCATE_LIMITS.held ? { marks: [] } : { marks };
}

/** Whether a drawing shows the whole of every one of `n` choices, each apart. */
export const tellsAll = (d: Drawing, n: number, ask: boolean) =>
  n > 0 && !d.partial && d.marks.length === n && (!ask || d.marks.every((m) => m.n));

/** Every spot a drawing needs, once. */
export const spotsOf = (d: Drawing) => [...new Set(d.marks.flatMap((m) => m.spots))];

/** One box around several. */
export function union(list: (Placed | null | undefined)[]): Placed | null {
  if (!list.length || list.some((p) => !p)) return null;
  const all = list as Placed[];
  if (all.length === 1) return all[0];
  const x = Math.min(...all.map((p) => p.x));
  const y = Math.min(...all.map((p) => p.y));
  return {
    x,
    y,
    w: Math.max(...all.map((p) => p.x + p.w)) - x,
    h: Math.max(...all.map((p) => p.y + p.h)) - y,
    r: all[0].r,
    turn: 0,
    light: all.reduce((n, p) => n + p.light, 0) / all.length,
  };
}

export const isDark = (light: number) => light < 0.45;

/** The outline drawn around a target. */
export function outline(p: Placed) {
  const side = Math.min(p.w, p.h);
  const r = p.r > 0 ? Math.min(p.r, side / 2) : Math.min(side * 0.2, 14);
  return {
    x: p.x - 1.5,
    y: p.y - 1.5,
    w: p.w + 3,
    h: p.h + 3,
    r: r + 1.5,
    s: Math.max(0.7, Math.min(1.4, side / 44)),
    round: r >= side / 2 - 1 && Math.abs(p.w - p.h) < side * 0.2,
  };
}

/** Where a number sits, kept inside the frame's top and left edges. */
export function numberAt(p: Placed) {
  const inset = outline(p).round ? 0.12 : 0.04;
  return { x: Math.max(15, p.x + p.w * inset), y: Math.max(15, p.y + p.h * inset) };
}

type P = [number, number];
const mid = (b: Box): P => [b.x + b.w / 2, b.y + b.h / 2];
const pt = ([x, y]: P) => `${x.toFixed(1)},${y.toFixed(1)}`;

/** A gently bowed arrow between two targets, or null when they are too close. */
export function arrowPath(a: Box, z: Box): { line: string; head: string } | null {
  const A = mid(a);
  const Z = mid(z);
  const ra = Math.min(a.w, a.h) * 0.42;
  const rz = Math.min(z.w, z.h) * 0.42;
  const dist = Math.hypot(Z[0] - A[0], Z[1] - A[1]);
  if (dist < ra + rz + 6) return null;
  const trim = (p: P, q: P, r: number): P => {
    const u = Math.min(r, dist * 0.4) / dist;
    return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
  };
  const p = trim(A, Z, ra);
  const q = trim(Z, A, rz);
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const bend = 0.16 * (dx >= 0 ? -1 : 1);
  const c: P = [(p[0] + q[0]) / 2 - dy * bend, (p[1] + q[1]) / 2 + dx * bend];
  const ang = Math.atan2(q[1] - c[1], q[0] - c[0]);
  const barb = (t: number): P => [q[0] - 11 * Math.cos(ang + t), q[1] - 11 * Math.sin(ang + t)];
  return {
    line: `M${pt(p)} Q${pt(c)} ${pt(q)}`,
    head: `M${pt(barb(-0.65))} L${pt(q)} L${pt(barb(0.65))}`,
  };
}

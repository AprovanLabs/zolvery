// Lays out terrain for `arenaMaps`. Works on the left half of the field and
// repeats it through `twin`. Every separate obstacle keeps `gap` from the
// others and from the edges, or runs into an edge.
import type { Random } from '../api';
import type {
  ArenaGround,
  ArenaKind,
  ArenaPiece,
  ArenaSolid,
  ArenaStyle,
  ArenaSymmetry,
} from './arenamap';
import { scatter } from './generate';
import { clampTo } from './pad';
import type { Point } from './physics';

export const ARENA_STYLES: readonly ArenaStyle[] = [
  'lanes',
  'gates',
  'river',
  'island',
  'grove',
  'fort',
];

export interface ArenaLayout {
  W: number;
  H: number;
  R: number;
  gap: number;
  how: ArenaSymmetry;
  keep: ArenaPiece[];
  twin(p: ArenaPiece): ArenaPiece[];
  apart(p: ArenaPiece, q: ArenaPiece): number;
  solids: readonly ArenaSolid[];
  grounds: readonly ArenaGround[];
  cover: number;
}

const arenaPiece = (
  kind: ArenaKind,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
): ArenaPiece => ({
  kind,
  ax: Math.round(ax),
  ay: Math.round(ay),
  bx: Math.round(bx),
  by: Math.round(by),
  r: Math.max(1, Math.round(r)),
});

/** An opening in a barrier across the field. */
interface ArenaPass {
  x: number;
  from: number;
  to: number;
  r: number;
}

/** Lays out one candidate map, or null when its main feature won't fit. Later attempts hold less. */
export function layArena(
  random: Random,
  L: ArenaLayout,
  style: ArenaStyle,
  attempt: number,
): ArenaPiece[] | null {
  const { W, H, R, gap } = L;
  const CX = W / 2;
  const MID = H / 2;
  const whole = L.how === 'none';
  const quarter = L.how === 'four-way';
  const turned = L.how === 'half-turn';
  /** How far the part laid out here reaches. */
  const X = whole ? W : CX;
  const Y = quarter ? MID : H;
  const u = R / 20;
  const thin = 15 * u;
  /** Where the open ground in front of whatever is kept at the left end begins. */
  let front = CX * 0.25;
  for (const k of L.keep) if (k.ax < CX * 0.6 && k.r > R * 4) front = Math.max(front, k.ax + k.r);
  front = Math.min(front, CX * 0.6);
  /** A share of the way from `front` to the middle line. */
  const along = (f: number) => front + (CX - front) * f;

  const between = (a: number, b: number) => a + (b - a) * random.next();
  const odds = (p: number) => random.next() < p;
  const any = (...kinds: ArenaSolid[]): ArenaSolid => {
    const ok = kinds.filter((k) => L.solids.includes(k));
    return random.pick(ok.length ? ok : L.solids);
  };

  const solids: ArenaPiece[] = [];
  const grounds: ArenaPiece[] = [];
  const passes: ArenaPass[] = [];

  const bar = (k: ArenaKind, ax: number, ay: number, bx: number, by: number, r = thin) =>
    arenaPiece(k, ax, ay, bx, by, r);
  const dot = (k: ArenaKind, x: number, y: number, r: number) => arenaPiece(k, x, y, x, y, r);

  /** Whether a piece keeps clear of the edges or runs into one. */
  const edged = (p: ArenaPiece) => {
    const ok = (d: number) => d <= 0 || d - p.r >= gap;
    return (
      ok(Math.min(p.ax, p.bx)) &&
      ok(W - Math.max(p.ax, p.bx)) &&
      ok(Math.min(p.ay, p.by)) &&
      ok(H - Math.max(p.ay, p.by))
    );
  };
  const spans = (p: ArenaPiece) =>
    Math.max(p.ax, p.bx) >= Math.floor(CX) || (quarter && Math.max(p.ay, p.by) >= Math.floor(MID));

  /** Adds a group of joined pieces with its twins, when it fits. */
  const put = (...group: ArenaPiece[]) => {
    const all: ArenaPiece[] = [];
    for (const p of group) {
      if (!edged(p)) return false;
      for (const t of L.twin(p)) {
        for (const k of L.keep) if (L.apart(t, k) < 0) return false;
        for (const q of solids) if (L.apart(t, q) < gap) return false;
        all.push(t);
      }
    }
    // Twins of a group stand apart from it, unless they join it across the middle.
    const joins = group.some(spans);
    for (const t of all) {
      if (group.includes(t)) continue;
      for (const p of group) {
        const d = L.apart(t, p);
        if (d < gap && !(joins && d <= 0 && t.kind === p.kind)) return false;
      }
    }
    solids.push(...all);
    return true;
  };
  const tryPut = (tries: number, make: () => ArenaPiece[]) => {
    for (let i = 0; i < tries; i++) if (put(...make())) return true;
    return false;
  };

  const girth = (k: ArenaSolid) => (k === 'water' ? 26 * u : k === 'rock' ? 22 * u : thin);

  /** One piece of cover around (x, y). */
  const coverAt = (k: ArenaSolid, x: number, y: number, big: number): ArenaPiece[] => {
    const s = u * big;
    if (k === 'rock') {
      const r = between(22, 32) * s;
      if (odds(0.45)) {
        const a = between(-18, 18) * s;
        return [bar(k, x - 16 * s, y - a, x + 16 * s, y + a, r * 0.85)];
      }
      return [dot(k, x, y, r)];
    }
    if (k === 'tree') {
      const r = between(24, 32) * s;
      return [dot(k, x, y, r)];
    }
    if (k === 'water') {
      const r = between(28, 38) * s;
      const a = between(12, 40) * s;
      const b = between(-22, 22) * s;
      return odds(0.5)
        ? [bar(k, x - a, y - b, x + a, y + b, r)]
        : [bar(k, x - b, y - a, x + b, y + a, r)];
    }
    const h = between(32, 58) * s;
    const lean = odds(0.35) ? between(-0.5, 0.5) * h : 0;
    return odds(0.45)
      ? [bar(k, x - h, y - lean, x + h, y + lean)]
      : [bar(k, x - lean, y - h, x + lean, y + h)];
  };

  // Each map is built from a few kinds, so it reads at a glance.
  let palette: ArenaSolid[] = [];
  const paint = (main: ArenaSolid, ...others: ArenaSolid[]) => {
    const rest = others.filter((k) => k !== main && L.solids.includes(k));
    palette = rest.length ? [main, random.pick(rest)] : [main];
  };
  /** Cover of one kind only, beside a main feature of another. */
  const beside = (...kinds: ArenaSolid[]) => {
    palette = [any(...kinds)];
  };

  const fill = (count: number, x0 = front * 0.5, x1 = X, big = 1) => {
    const share = (whole ? 2 : 1) * (quarter ? 0.5 : 1);
    const n = Math.max(0, Math.round(count * share * (0.3 + L.cover * 1.4)) - attempt);
    const lo = Math.min(x0, x1 - 100 * u);
    scatter<Point>(random, n, {
      from: () => [between(lo, x1 - 20 * u), between(70 * u, Y - (quarter ? 20 : 70) * u)],
      gap: gap,
      tries: n * 14,
      fits: ([x, y]) => put(...coverAt(random.pick(palette), x, y, big)),
    });
  };

  /** Cover across the way in front of the left end. */
  const screen = (k: ArenaSolid, f0 = 0.1, f1 = 0.35) =>
    tryPut(10, () => {
      const x = along(between(f0, f1)) + thin;
      const y = MID + between(-30, 30) * u;
      const h = between(40, 65) * u;
      if (k === 'tree' || k === 'rock') return [dot(k, x + 10 * u, y, between(30, 38) * u)];
      if (quarter) return [bar(k, x, MID - h, x, MID, girth(k))];
      return [bar(k, x, y - h, x, y + h, girth(k))];
    });

  /**
   * A barrier across the field at `x` with openings. `even` keeps the
   * openings the same above and below the middle.
   */
  const barrier = (
    k: ArenaSolid,
    x: number,
    r: number,
    count: number,
    wide: number,
    even: boolean,
    slant: number,
    edges: boolean,
  ) => {
    const holes: [number, number][] = [];
    const span = H / count;
    const least = gap * 0.8 + r;
    for (let i = 0; i < count; i++) {
      if (even && i >= count / 2) {
        const [a, b] = holes[count - 1 - i];
        holes.push([H - b, H - a]);
        continue;
      }
      const w = wide * between(1, 1.25);
      const centered = even && i === (count - 1) / 2;
      const c = span * (i + 0.5) + (centered ? 0 : between(-0.2, 0.2) * span);
      let a = c - w / 2;
      let b = c + w / 2;
      // Openings near an edge run into it.
      if (!edges) {
        a = clampTo(a, least + 10 * u, H - least - 10 * u - w);
        b = a + w;
      } else if (a < least) [a, b] = [-H, w];
      else if (b > H - least) [a, b] = [H - w, 2 * H];
      holes.push([a, b]);
    }
    const at = (y: number) => x + ((y - MID) / MID) * slant;
    const group: ArenaPiece[] = [];
    const cut = (a: number, b: number) => {
      if (b < a) return false;
      if (quarter) {
        if (a >= MID) return true;
        b = Math.min(b, MID);
      }
      group.push(bar(k, at(a), a, at(b), b, r));
      return true;
    };
    let from = -r;
    for (const [a, b] of holes) {
      if (a > 0 && !cut(from, a - r)) return null;
      from = b + r;
    }
    if (from < H && !cut(from, H + r)) return null;
    if (!group.length || !put(...group)) return null;
    for (const [a, b] of holes) {
      const y = (Math.max(0, a) + Math.min(H, b)) / 2;
      if (quarter && y >= MID) continue;
      passes.push({ x: at(y), from: Math.max(0, a), to: Math.min(H, b), r });
    }
    return holes;
  };
  const wall = (
    k: ArenaSolid,
    x0: number,
    x1: number,
    r: number,
    count: number,
    wide: number,
    slant = 0,
    edges = true,
  ) => {
    for (let i = 0; i < 12; i++) {
      const x = x0 === x1 ? x0 : between(x0, x1);
      const middle = x === CX && !whole;
      const even = quarter || (middle && turned);
      const tilt = slant && !middle && !quarter ? between(-slant, slant) : 0;
      const holes = barrier(k, x, r, count, wide, even, tilt, edges);
      if (holes) return holes;
    }
    return null;
  };

  const choke = gap * 1.2;
  const many = H > 600 * u && odds(0.65) ? 3 : 2;
  const lenient = attempt >= 3;

  if (style === 'lanes') {
    const k = any('hedge', 'wall');
    paint(k, 'rock', 'tree', 'water', 'hedge');
    const other = any('hedge', 'wall', 'water', 'rock');
    const kk = odds(0.6) ? k : other;
    const r = girth(kk);
    const three = H > 480 * u && odds(0.8);
    const off = H * between(0.17, 0.23);
    const cuts = three
      ? quarter
        ? [MID - off]
        : [MID - off, MID + off * (turned ? 1 : between(0.85, 1.1))]
      : [MID];
    const a = along(between(0.15, 0.4));
    const joined = odds(0.8);
    if (!three && !quarter && !(joined && turned)) cuts[0] = MID + between(-50, 50) * u;
    const tilt = odds(0.4) ? between(-35, 35) * u : 0;
    let made = 0;
    for (const y of cuts) {
      const end = whole ? W - a : CX;
      // A divider that crosses the middle meets its twin there.
      const meet = joined;
      const b = meet ? end : CX - gap / 2 - r - 2;
      const t = (meet && turned) || y === MID ? 0 : tilt * (y < MID ? 1 : -1);
      if (whole && meet) {
        // Leave a way between lanes in the middle.
        const h = gap / 2 + r + 10 * u;
        if (put(bar(kk, a, y - t, CX - h, y, r), bar(kk, CX + h, y, b, y + t, r))) made++;
        continue;
      }
      if (put(bar(kk, a, y - t, b, y + (meet ? 0 : t), r))) made++;
      else if (
        tryPut(8, () => {
          const s = along(between(0.1, 0.5));
          return [bar(kk, s, y, Math.min(CX - gap / 2 - r, s + between(70, 150) * u), y, r)];
        })
      )
        made++;
    }
    if (!made && !lenient) return null;
    if (three) screen(k, 0, 0.2);
    fill(1);
  } else if (style === 'gates') {
    const k = any('wall', 'hedge');
    paint(k, 'rock', 'tree', 'hedge', 'wall');
    const holes = wall(k, along(0.45), along(0.7), thin, many, choke, odds(0.4) ? 50 * u : 0);
    if (!holes && !lenient) return null;
    if (whole) wall(k, W - along(0.7), W - along(0.45), thin, many, choke);
    if (holes) {
      // Cover in front of an opening, so the way through bends.
      const { x, from, to } = random.pick(passes);
      const y = (from + to) / 2;
      const back = gap + thin * 2 + 30 * u;
      tryPut(8, () => {
        const h = between(30, 50) * u;
        const cx = x - back - between(0, 40) * u;
        const cy = y + between(-30, 30) * u;
        return [bar(k, cx, cy - h, cx, cy + h)];
      });
    }
    fill(1);
  } else if (style === 'river') {
    const r = between(28, 36) * u;
    const wide = choke * 1.35;
    beside('tree', 'rock', 'hedge');
    // Two broad crossings read as a river better than three.
    const count = H > 800 * u ? 3 : 2;
    const holes =
      wall('water', CX, CX, r, count, wide, whole ? 60 * u : 0, false) ??
      wall('water', along(0.4), along(0.6), r, count, wide, 0, false);
    if (!holes && !lenient) return null;
    if (odds(0.7)) screen(palette[0]);
    fill(1.5, front * 0.5, whole ? W - front * 0.5 : CX);
  } else if (style === 'island') {
    const k = any('water', 'water', 'rock');
    beside('hedge', 'wall', 'tree');
    const long = Math.min(between(60, 120) * u, MID - gap - 120 * u);
    const r = between(42, 62) * u;
    const shape = random.int(0, quarter || L.how === 'left-right' ? 1 : 2);
    const s = odds(0.5) ? 1 : -1;
    const ok =
      shape === 0
        ? put(bar(k, CX, MID - long, CX, MID + long, r))
        : shape === 1
          ? put(bar(k, CX - long * 1.2, MID, CX + long * 1.2, MID, r))
          : put(
              bar(
                k,
                CX - long * 0.7,
                MID - s * long * 0.8,
                CX + long * 0.7,
                MID + s * long * 0.8,
                r,
              ),
            );
    if (!ok && !put(dot(k, CX, MID, r)) && !lenient) return null;
    // Banks reaching in from the edges narrow the ways round.
    if (odds(0.65)) {
      const kk = palette[0] === 'tree' ? any('hedge', 'wall', 'rock') : palette[0];
      tryPut(8, () => {
        const x = along(between(0.5, 0.9));
        const d = between(50, 120) * u;
        const lean = between(-30, 30) * u;
        const top = quarter || odds(0.5);
        return [bar(kk, x, top ? 0 : H, x + lean, top ? d : H - d, girth(kk))];
      });
    }
    fill(2);
  } else if (style === 'grove') {
    paint(any('tree', 'rock', 'hedge'), 'tree', 'rock', 'water', 'hedge');
    screen(palette[0]);
    fill(4, front * 0.4, X, 1.15);
  } else {
    const k = any('wall', 'hedge');
    beside('rock', 'tree');
    const corner = (x: number, y: number, sx: number, sy: number, a: number, b: number) => [
      bar(k, x, y, x + sx * a, y),
      bar(k, x, y, x, y + sy * b),
    ];
    const arm = between(50, 80) * u;
    const leg = between(50, 80) * u;
    const shape = quarter ? 0 : random.int(0, 2);
    const sy = odds(0.5) ? 1 : -1;
    const open = gap / 2 + thin + between(5, 30) * u;
    const h = between(55, 85) * u;
    let made = tryPut(12, () => {
      const fx = along(between(0.1, 0.5)) + arm * 0.5;
      // Two corners with a doorway between them.
      if (shape === 0) return corner(fx, MID - open, -1, -1, arm, leg);
      // A bracket sheltering the end, open behind.
      if (shape === 1)
        return [
          bar(k, fx, MID - h, fx, MID + h),
          bar(k, fx, MID - h, fx - arm, MID - h),
          bar(k, fx, MID + h, fx - arm, MID + h),
        ];
      return corner(fx, MID - sy * 40 * u, -1, sy, arm * 1.2, leg * 2);
    });
    if (made && shape === 0 && !quarter) {
      const fx = solids[0].ax;
      put(...corner(fx, MID + open, -1, 1, arm, leg));
    }
    const n = Math.max(1, Math.round((whole ? 4 : quarter ? 1 : 2) * (0.5 + L.cover)) - attempt);
    for (let i = 0; i < n; i++)
      if (
        tryPut(18, () => {
          const x = between(along(0.4), X - 40 * u);
          const y = between(110 * u, Y - (quarter ? 40 : 110) * u);
          const a = between(50, 90) * u;
          const b = between(40, 70) * u;
          const sx = odds(0.5) ? 1 : -1;
          const sy = odds(0.5) ? 1 : -1;
          if (odds(0.3)) return [bar(k, x, y - b, x, y + b), bar(k, x, y, x + sx * a, y)];
          return corner(x, y, sx, sy, a, b);
        })
      )
        made = true;
    if (!made && !lenient) return null;
    fill(1);
  }

  // Ground.
  const inside = (g: ArenaPiece, m: number) =>
    Math.min(g.ax, g.bx) - g.r > m &&
    Math.max(g.ax, g.bx) + g.r < (whole ? W - m : CX) &&
    Math.min(g.ay, g.by) - g.r > m &&
    Math.max(g.ay, g.by) + g.r < (quarter ? MID : H - m);
  const clearOf = (g: ArenaPiece, room: number) => {
    const set = L.twin(g);
    return set.every(
      (t, i) =>
        L.keep.every((k) => L.apart(t, k) > 0) &&
        solids.every((q) => L.apart(t, q) > room) &&
        grounds.every((q) => L.apart(t, q) > R * 1.5) &&
        set.every((o, j) => j >= i || L.apart(t, o) > (g.kind === 'spring' ? R * 6 : R)),
    );
  };
  // Crossings over water stay clear for bridges.
  const decks =
    style === 'river'
      ? passes.flatMap((p) => L.twin(bar('track', p.x, p.from, p.x, p.to, p.r + R)))
      : [];
  const lay = (tries: number, room: number, make: () => ArenaPiece) => {
    for (let i = 0; i < tries; i++) {
      const g = make();
      if (!inside(g, R * 0.5) || !clearOf(g, room)) continue;
      if (decks.some((d) => L.apart(d, g) < R)) continue;
      grounds.push(...L.twin(g));
      return true;
    }
    return false;
  };
  const somewhere = (): Point => [
    between(Math.max(front * 0.6, 80 * u), X - 40 * u),
    between(70 * u, Y - (quarter ? 40 : 70) * u),
  ];

  // Most maps carry two kinds of ground, so each stays easy to read.
  const kinds = random.shuffle(L.grounds);
  const used = kinds.slice(0, quarter ? 1 + random.int(0, 1) : odds(0.35) ? 3 : 2);
  for (const k of used)
    for (let n = 0; n < (whole ? 2 : 1); n++) {
      if (k === 'track') {
        lay(30, R * 0.6, () => {
          const [x, y] = somewhere();
          const h = between(60, 120) * u;
          const t = odds(0.4) ? between(-35, 35) * u : 0;
          return bar(k, x - h, y - t, x + h, y + t, 28 * u);
        });
      } else if (k === 'mud') {
        const pass = passes.length && style !== 'river' && odds(0.6) ? random.pick(passes) : null;
        if (pass) {
          const r = Math.max(30 * u, pass.r + 6 * u);
          const a = pass.from + r * 0.5;
          const b = Math.max(a, pass.to - r * 0.5);
          const g = bar(k, pass.x, a, pass.x, b, r);
          if (clearOf(g, -r * 1.1)) {
            grounds.push(...L.twin(g));
            continue;
          }
        }
        lay(24, R * 0.3, () => {
          const [x, y] = somewhere();
          const h = between(15, 55) * u;
          const t = between(-25, 25) * u;
          const r = between(38, 52) * u;
          return odds(0.6)
            ? bar(k, x - t, y - h, x + t, y + h, r)
            : bar(k, x - h, y - t, x + h, y + t, r);
        });
      } else {
        lay(30, R * 1.3, () => {
          const [x, y] = somewhere();
          return dot(k, x, y, 30 * u);
        });
      }
    }
  return [...grounds, ...solids];
}

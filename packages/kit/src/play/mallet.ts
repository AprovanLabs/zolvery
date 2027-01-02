// Mallets that follow a finger or pointer and strike a puck, for real-time
// table games such as air hockey. Built on `court` and `arena().fly()`.
// No Date, no DOM.
import { clampTo, type Pad, type PadInput, roundTo, toPad } from './pad';
import { arena, type Body, outlineWalls, type Point, type Wall } from './physics';
import { type Court, court, type SportSide, type SportSpot, sweep } from './sport';

/** A mallet in the state of a real-time game. `vx` and `vy` are the speed of its swing. */
export interface Mallet extends Body {
  /** Where the pointer last put it. */
  tx: number;
  ty: number;
  /** Speed at which it closes on that place. */
  pace: number;
  /** Steps since that place changed. */
  idle: number;
  /** Steps since it last struck, up to 99. */
  hit: number;
}

export interface MalletTableOptions {
  /** Length from one end to the other, and width across. Draw it wider than tall. */
  width: number;
  height: number;
  /** Radius of rounded corners. Defaults to 0. */
  corner?: number;
  /** Half the width of the goal in each end. 0 closes the ends. Defaults to 0. */
  mouth?: number;
  /** Radius of the puck. */
  puck: number;
  /** Radius of each mallet. Defaults to 1.7 times the puck's. */
  mallet?: number;
  /** Steps a second. Defaults to 60. */
  rate?: number;
  /** Keeps mallet `i` in the half of side `i`. Defaults to true. */
  halves?: boolean;
  /** Fastest a mallet follows a pointer, never faster than the puck. Defaults to `fastest`. */
  speed?: number;
  /** Speed of a mallet pushed by keys. Defaults to 0.8 lengths a second. */
  keys?: number;
  /** Fastest the puck goes. Defaults to 1.7 lengths a second. */
  fastest?: number;
  /** Share of its own speed the puck keeps off a mallet at rest. Defaults to 0.6. */
  bounce?: number;
  /** How fast the puck leaves a strike, as a multiple of the mallet's speed. Defaults to 1.4. */
  power?: number;
  /** Share of a mallet's sideways motion the puck takes along. Defaults to 0.2. */
  carry?: number;
  /** Share of speed kept off the rails. 1 sends bank shots off at the angle they came in. Defaults to 0.95. */
  cushion?: number;
  /** Share of speed the puck loses each second. Defaults to 0.3. */
  drag?: number;
  /** More walls inside the table. */
  walls?: readonly Wall[];
}

/** What happened to the puck in one step. */
export interface MalletStep {
  /** The mallet that struck hardest, or -1. */
  by: number;
  /** How hard that strike was, from 0 to 1. */
  force: number;
  /** How hard the puck met a rail, from 0 to 1. */
  rail: number;
  /** Whether the puck met a post of a goal. */
  post: boolean;
  /** The side whose goal the puck went into, or -1. */
  into: SportSide;
}

/** A table made by `malletTable()`. */
export interface MalletTable {
  readonly court: Court;
  readonly rate: number;
  readonly puck: number;
  readonly mallet: number;
  readonly mouth: number;
  /** Distance between the middles of a mallet and the puck when they touch. */
  readonly reach: number;
  readonly speed: number;
  readonly keys: number;
  readonly fastest: number;
  /** A mallet at rest. */
  place(at: SportSpot): Mallet;
  /** A puck at rest. */
  rest(at: SportSpot): Body;
  /** Where mallet `i` may stand nearest (x, y). */
  keep(i: number, x: number, y: number): SportSpot;
  /**
   * Moves the mallets after their controls and the puck through one step,
   * finding the exact moment of every contact so nothing passes through.
   * `mallets[i]` follows `pads[i]`.
   */
  step(puck: Body, mallets: Mallet[], pads: readonly (Pad | null | undefined)[]): MalletStep;
  /** Moves the mallets alone, as during a pause. */
  idle(mallets: Mallet[], pads: readonly (Pad | null | undefined)[]): void;
  /** Moves the puck alone, as into a goal after a score. */
  coast(puck: Body): void;
  /** Whether mallet `i` can get behind the puck to strike it in direction (dx, dy). */
  canStrike(i: number, puck: SportSpot, dx: number, dy: number): boolean;
  /** An input that moves mallet `m` toward (x, y) at `speed`, for computer players. */
  toward(m: SportSpot, x: number, y: number, speed: number): PadInput;
  /** The y at which the puck crosses the line at `x`, counting bounces off the long rails. */
  crossing(puck: Body, x: number): number;
  /** The y to aim at, level with `to`, to reach it off one long rail: -1 for the top, 1 for the bottom, 0 straight. */
  bank(to: SportSpot, rail: number): number;
  /** How far the puck is from the nearest rail, and the way out from it. */
  offRail(puck: SportSpot): { gap: number; nx: number; ny: number };
}

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** Seconds until a point at offset (dx, dy) moving at (vx, vy) comes within `r` of the origin, or -1. */
function meetWithin(dx: number, dy: number, vx: number, vy: number, r: number): number {
  const along = -(dx * vx + dy * vy);
  if (along <= 1e-6) return -1;
  const c = dx * dx + dy * dy - r * r;
  if (c <= 0) return 0;
  const disc = along * along - (vx * vx + vy * vy) * c;
  if (disc <= 0) return -1;
  return c / (along + Math.sqrt(disc));
}

/** Longest gap between pointer updates, in seconds, that a mallet glides across. */
const GLIDE_GAP = 0.1;
/** Seconds over which a swing's speed fades once the mallet stops. */
const FADE = 0.05;
/** Seconds a swing is taken to last when it starts from rest. `Playfield` sends this often. */
const FIRST_GAP = 0.04;

/**
 * A table where mallets follow the controls and strike a puck. The puck leaves
 * along the line between the two middles, harder the faster the mallet swings.
 * Create it once at the top of a file.
 */
export function malletTable(o: MalletTableOptions): MalletTable {
  const { width: W, height: H, puck: R } = o;
  const M = o.mallet ?? R * 1.7;
  const D = R + M;
  const rate = o.rate ?? 60;
  const dt = 1 / rate;
  const halves = o.halves ?? true;
  const fastest = o.fastest ?? W * 1.7;
  // A mallet never outruns the puck it pushes.
  const top = Math.min(fastest, o.speed ?? W * 3);
  const keys = Math.min(top, o.keys ?? W * 0.8);
  const bounce = o.bounce ?? 0.6;
  const power = Math.max(1, o.power ?? 1.4);
  const carry = o.carry ?? 0.2;
  const cushion = o.cushion ?? 0.95;
  const drag = o.drag ?? 0.3;
  const f = court({ width: W, height: H, corner: o.corner ?? 0, halves });
  const C = f.corner;
  const mid = f.mid;
  const mouth = clampTo(o.mouth ?? 0, 0, Math.max(0, mid - C));
  const lo = mid - mouth;
  const hi = mid + mouth;
  /** How far past the line the puck's middle goes before it counts. */
  const sunk = R;
  const deep = R * 4;
  const gapSteps = Math.max(1, Math.round(GLIDE_GAP * rate));
  const firstSteps = Math.max(1, Math.round(FIRST_GAP * rate));
  const fade = Math.max(0, 1 - dt / FADE);
  const soft = fastest * 0.08;

  // Rails run from one post around to the next.
  const outline = f.outline();
  const rails: Point[][] = [];
  if (mouth > 0) {
    const upper = outline.filter((p) => p[1] < mid);
    const lower = outline.filter((p) => p[1] >= mid);
    // Each rail runs from the left end to the right end.
    const order = (list: Point[]) =>
      list[0][0] > list[list.length - 1][0] ? list.reverse() : list;
    rails.push([[0, lo], ...order(upper), [W, lo]]);
    rails.push([[0, hi], ...order(lower), [W, hi]]);
  } else rails.push([...outline, outline[0]]);
  const pocket = (side: SportSide) =>
    outlineWalls(
      [
        [f.at(side, 0), lo],
        [f.at(side, -deep), lo],
        [f.at(side, -deep), hi],
        [f.at(side, 0), hi],
      ],
      false,
      0.2,
    );
  const table = arena({
    width: W,
    height: H,
    radius: R,
    cushion,
    edges: 'none',
    walls: [
      ...rails.flatMap((r) => outlineWalls(r, false)),
      ...(mouth > 0 ? [...pocket(0), ...pocket(1)] : []),
      ...(o.walls ?? []),
    ],
  });

  const keep = (i: number, x: number, y: number): SportSpot => {
    const p = { x, y };
    f.keep(p, M, halves ? i : undefined);
    return p;
  };
  const inMouth = (b: SportSpot) => mouth > 0 && b.y > lo && b.y < hi;
  /** Holds the puck inside the rails, leaving the goals open. */
  const fence = (b: SportSpot) => {
    if (inMouth(b)) {
      const x = b.x;
      f.fence(b, R);
      b.x = x;
      return;
    }
    f.fence(b, R);
  };
  const cap = (b: Body) => {
    const v = len(b.vx, b.vy);
    if (v > fastest) {
      b.vx *= fastest / v;
      b.vy *= fastest / v;
    }
  };
  const tidy = (b: Body) => {
    b.x = roundTo(b.x);
    b.y = roundTo(b.y);
    b.vx = roundTo(b.vx, 1);
    b.vy = roundTo(b.vy, 1);
  };

  /** Moves mallet `i` one step and returns the velocity it really moved at. */
  const drive = (m: Mallet, i: number, pad: Pad | null | undefined): Point => {
    const x0 = m.x;
    const y0 = m.y;
    if (m.hit < 99) m.hit++;
    let swung = false;
    if (pad?.pointing) {
      const t = keep(i, pad.x, pad.y);
      const tx = roundTo(t.x, 1);
      const ty = roundTo(t.y, 1);
      const d = len(tx - m.x, ty - m.y);
      if (tx !== m.tx || ty !== m.ty) {
        const gap = m.idle + 1;
        const jx = tx - m.tx;
        const jy = ty - m.ty;
        const jump = len(jx, jy);
        if (gap > gapSteps && jump > D) {
          // A finger set down elsewhere: the mallet hurries there without a full swing.
          m.pace = roundTo(Math.min(top, keys * 2), 0);
          m.vx = (jx / jump) * keys * 0.5;
          m.vy = (jy / jump) * keys * 0.5;
        } else {
          // Pointer updates come every few steps. Gliding across that gap keeps
          // the mallet steady, and the swing is measured over the whole gap.
          const over = gap > gapSteps ? firstSteps : gap;
          m.pace = roundTo(Math.min(top, Math.max(keys * 0.1, d / (over * dt))), 0);
          const k = jump > 0 ? Math.min(top / jump, 1 / (over * dt)) : 0;
          const vx = jx * k;
          const vy = jy * k;
          const now = len(vx, vy);
          const was = len(m.vx, m.vy);
          const turned = vx * m.vx + vy * m.vy < 0.5 * now * was;
          if (turned || now > was * 1.8 || (over === 1 && now >= was)) {
            // A fresh or much faster swing counts at once.
            m.vx = vx;
            m.vy = vy;
          } else {
            // Updates land unevenly between steps, so even out a steady swing.
            const keep = now >= was ? 0.4 : 0.6;
            m.vx = vx + (m.vx - vx) * keep;
            m.vy = vy + (m.vy - vy) * keep;
          }
        }
        swung = true;
        m.tx = tx;
        m.ty = ty;
        m.idle = 0;
      } else if (m.idle < 99) m.idle++;
      const most = m.pace * dt;
      const k = d > most ? most / d : 1;
      m.x += (tx - m.x) * k;
      m.y += (ty - m.y) * k;
    } else {
      const px = pad?.x ?? 0;
      const py = pad?.y ?? 0;
      const push = len(px, py);
      const k = (push > 1 ? keys / push : keys) * dt;
      const t = keep(i, m.x + px * k, m.y + py * k);
      m.x = t.x;
      m.y = t.y;
      m.tx = roundTo(m.x, 1);
      m.ty = roundTo(m.y, 1);
      m.pace = 0;
      m.idle = 99;
    }
    m.x = roundTo(m.x);
    m.y = roundTo(m.y);
    const vx = (m.x - x0) / dt;
    const vy = (m.y - y0) / dt;
    if (!pad?.pointing) {
      m.vx = vx;
      m.vy = vy;
    } else if (!swung && m.idle > firstSteps) {
      m.vx *= fade;
      m.vy *= fade;
    }
    if (len(m.vx, m.vy) < 5) m.vx = m.vy = 0;
    m.vx = roundTo(m.vx, 0);
    m.vy = roundTo(m.vy, 0);
    return [vx, vy];
  };

  const offRail = (b: SportSpot) => {
    const c = Math.max(C, R);
    const ox = clampTo(b.x, c, W - c);
    const oy = clampTo(b.y, c, H - c);
    const dx = ox - b.x;
    const dy = oy - b.y;
    if (dx !== 0 && dy !== 0) {
      const d = len(dx, dy);
      return { gap: c - R - d, nx: dx / d, ny: dy / d };
    }
    let gap = b.y - R;
    let nx = 0;
    let ny = 1;
    if (H - R - b.y < gap) {
      gap = H - R - b.y;
      ny = -1;
    }
    if (!inMouth(b)) {
      if (b.x - R < gap) {
        gap = b.x - R;
        nx = 1;
        ny = 0;
      }
      if (W - R - b.x < gap) {
        gap = W - R - b.x;
        nx = -1;
        ny = 0;
      }
    }
    return { gap, nx, ny };
  };

  /** Whatever the swing, the puck must clear the mallet's real path. */
  const clear = (b: Body, real: Point, nx: number, ny: number) => {
    const left = (b.vx - real[0]) * nx + (b.vy - real[1]) * ny;
    if (left < 1) {
      b.vx += (1 - left) * nx;
      b.vy += (1 - left) * ny;
    }
  };

  /** Sends the puck off mallet `m` along (nx, ny). Returns the closing speed. */
  const strike = (b: Body, m: Mallet, real: Point, nx: number, ny: number) => {
    // The measured swing counts, so uneven pointer updates strike evenly.
    const mx = m.vx;
    const my = m.vy;
    const closing = -((b.vx - mx) * nx + (b.vy - my) * ny);
    if (closing <= 0) {
      clear(b, real, nx, ny);
      return 0;
    }
    const swing = Math.max(0, mx * nx + my * ny);
    const coming = closing - swing;
    const gentle = closing < soft;
    const push = swing * (gentle ? 1 : power) + coming * (gentle ? 1 : 1 + bounce);
    b.vx += push * nx;
    b.vy += push * ny;
    if (carry > 0 && closing >= soft) {
      const tx = -ny;
      const ty = nx;
      const along = mx * tx + my * ty;
      const slip = along - (b.vx * tx + b.vy * ty);
      if (along * slip > 0) {
        const k = carry * Math.min(Math.abs(slip), Math.abs(along)) * Math.sign(slip);
        b.vx += k * tx;
        b.vy += k * ty;
      }
    }
    clear(b, real, nx, ny);
    cap(b);
    return closing;
  };

  /** Parts a puck and mallet left overlapping, freeing a puck pinned on a rail. */
  const part = (b: Body, m: Mallet, i: number, real: Point, jammed: boolean) => {
    let nx = b.x - m.x;
    let ny = b.y - m.y;
    let d = len(nx, ny);
    let pinned = jammed && d < D + R * 0.5;
    if (!pinned && d < D + R * 0.6 && d > 0) {
      // Pressed straight into a rail.
      const r = offRail(b);
      const press = (real[0] * nx + real[1] * ny) / d;
      pinned = r.gap < R * 0.5 && press > soft && -(r.nx * nx + r.ny * ny) / d > 0.7;
    }
    if (d >= D - 0.05 && !pinned) return;
    if (d < 1e-6) {
      nx = halves ? f.way(i) : 1;
      ny = 0;
      d = 1;
    }
    nx /= d;
    ny /= d;
    b.x = m.x + nx * D;
    b.y = m.y + ny * D;
    fence(b);
    const ex = b.x - m.x;
    const ey = b.y - m.y;
    const e = len(ex, ey);
    const r = offRail(b);
    if (e >= D - 0.5 && !(pinned && r.gap < R * 0.5)) return;
    // Pinned against a rail: the puck squirts out sideways and the mallet gives way.
    let sx = -r.ny;
    let sy = r.nx;
    let lean = sx * ex + sy * ey;
    if (Math.abs(lean) < 0.5) {
      // Straight on, it goes toward the middle of the table.
      lean = sx * (f.cx - b.x) + sy * (mid - b.y);
      if (halves && Math.abs(sx) > 0.5) lean = sx * f.way(i);
      // Along an end rail it goes away from the goal.
      if (mouth > 0 && Math.abs(sy) > 0.7) lean = sy * (b.y - mid);
    }
    if (lean < 0) {
      sx = -sx;
      sy = -sy;
    }
    const out = Math.max(fastest * 0.3, Math.min(fastest * 0.6, len(m.vx, m.vy) * 0.6));
    b.vx = (sx + r.nx * 0.35) * out;
    b.vy = (sy + r.ny * 0.35) * out;
    const ux = e > 1e-6 ? ex / e : -r.nx;
    const uy = e > 1e-6 ? ey / e : -r.ny;
    const back = keep(i, b.x - ux * D, b.y - uy * D);
    m.x = roundTo(back.x);
    m.y = roundTo(back.y);
    if (len(b.x - m.x, b.y - m.y) < D - 0.5) {
      // Nowhere to give way, so the puck slips out along the rail.
      b.x += sx * D;
      b.y += sy * D;
      fence(b);
    }
  };

  const GOAL = 1000;

  return {
    court: f,
    rate,
    puck: R,
    mallet: M,
    mouth,
    reach: D,
    speed: top,
    keys,
    fastest,
    place({ x, y }) {
      const px = roundTo(x, 1);
      const py = roundTo(y, 1);
      return { x: px, y: py, vx: 0, vy: 0, tx: px, ty: py, pace: 0, idle: 99, hit: 99 };
    },
    rest: ({ x, y }) => ({ x: roundTo(x), y: roundTo(y), vx: 0, vy: 0 }),
    keep,
    idle(mallets, pads) {
      for (let i = 0; i < mallets.length; i++) drive(mallets[i], i, pads[i]);
    },
    coast(b) {
      table.fly(b, dt, { drag });
    },
    step(b, mallets, pads) {
      const out: MalletStep = { by: -1, force: 0, rail: 0, post: false, into: -1 };
      const n = mallets.length;
      const sx: number[] = [];
      const sy: number[] = [];
      const real: Point[] = [];
      for (let i = 0; i < n; i++) {
        sx.push(mallets[i].x);
        sy.push(mallets[i].y);
        real.push(drive(mallets[i], i, pads[i]));
      }
      const near: number[] = [];
      const reachNow = D + (len(b.vx, b.vy) + fastest) * dt;
      for (let i = 0; i < n; i++) {
        const span = reachNow + len(real[i][0], real[i][1]) * dt;
        if (Math.abs(b.x - sx[i]) < span && Math.abs(b.y - sy[i]) < span) near.push(i);
      }
      let gone = 0;
      let fx = b.x;
      let fy = b.y;
      let fv = 0;
      let met = 0;
      let hits = 0;
      let jammed = -1;
      const moved = real.slice();
      table.fly(b, dt, {
        drag,
        meet(body, within) {
          fx = body.x;
          fy = body.y;
          fv = len(body.vx, body.vy);
          let soon = within;
          let found: { t: number; index: number; normal: Point } | null = null;
          for (const i of near) {
            const [vx, vy] = real[i];
            const dx = body.x - (sx[i] + vx * gone);
            const dy = body.y - (sy[i] + vy * gone);
            const t = meetWithin(dx, dy, body.vx - vx, body.vy - vy, D);
            if (t < 0 || t > soon) continue;
            const ex = dx + (body.vx - vx) * t;
            const ey = dy + (body.vy - vy) * t;
            const e = len(ex, ey) || 1;
            soon = t;
            found = { t, index: i, normal: [ex / e, ey / e] };
          }
          if (mouth > 0 && body.vx !== 0) {
            const side = body.vx < 0 ? 0 : 1;
            if (f.depth(side, body.x) < Math.abs(body.vx) * soon) {
              const goal = sweep(body, soon);
              goal.cross(f.at(side, -sunk), -f.way(side), lo, hi, GOAL + side);
              found = goal.found() ?? found;
            }
          }
          met = found ? found.t : 0;
          return found;
        },
        bump(body, hit) {
          const [nx, ny] = hit.normal;
          if (hit.kind !== 'block') {
            if (fv > 0) gone += len(body.x - fx, body.y - fy) / fv;
            const into = -(body.vx * nx + body.vy * ny);
            out.rail = Math.max(out.rail, Math.min(1, into / fastest));
            if (
              mouth > 0 &&
              hit.kind === 'post' &&
              Math.abs(Math.abs(body.y - mid) - mouth) < R + 1
            )
              out.post = true;
            return;
          }
          gone += met;
          if (hit.index >= GOAL) {
            out.into = hit.index - GOAL;
            body.vx = body.vy = 0;
            return true;
          }
          const m = mallets[hit.index];
          const closing = strike(body, m, real[hit.index], nx, ny);
          const force = Math.min(1, closing / fastest);
          if (out.by < 0 || force >= out.force) {
            out.by = hit.index;
            out.force = force;
          }
          if (closing >= soft) m.hit = 0;
          // A puck caught between two mallets or on a rail stops rattling.
          if (++hits > 3) {
            jammed = hit.index;
            body.vx = body.vy = 0;
            real[hit.index] = [0, 0];
            sx[hit.index] = m.x;
            sy[hit.index] = m.y;
          }
          return true;
        },
      });
      if (out.into < 0 && mouth > 0 && (b.x < -sunk || b.x > W + sunk)) out.into = b.x < 0 ? 0 : 1;
      if (out.into < 0) {
        fence(b);
        for (const i of near) part(b, mallets[i], i, moved[i], i === jammed);
      }
      tidy(b);
      return out;
    },
    canStrike(i, b, dx, dy) {
      const d = len(dx, dy) || 1;
      const x = b.x - (dx / d) * D;
      const y = b.y - (dy / d) * D;
      const k = keep(i, x, y);
      return len(k.x - x, k.y - y) < M * 0.35;
    },
    toward(m, x, y, speed) {
      const dx = x - m.x;
      const dy = y - m.y;
      const d = len(dx, dy);
      const most = speed * dt;
      const k = d > most ? most / d : 1;
      return toPad({ x: m.x + dx * k, y: m.y + dy * k, pointing: true });
    },
    crossing(b, x) {
      if (!b.vx) return b.y;
      const span = H - 2 * R;
      const y = b.y - R + (b.vy * (x - b.x)) / b.vx;
      const u = ((y % (2 * span)) + 2 * span) % (2 * span);
      return R + (u > span ? 2 * span - u : u);
    },
    bank(to, rail) {
      if (!rail) return to.y;
      return rail < 0 ? 2 * R - to.y : 2 * (H - R) - to.y;
    },
    offRail,
  };
}

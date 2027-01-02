// Where a press, a drag, or a key sends a block on a `BlockBoard`, apart from drawing it.
import { type BlockLayout, blockSize, type GridBlock } from '../play/blocks';
import { type Dir, ORTHO } from '../play/grid';

const same = (a: Dir, b: Dir) => a[0] === b[0] && a[1] === b[1];

/** The last cell of `cells` met going from `from` toward `d`. */
function tipOf(layout: BlockLayout, cells: readonly number[], from: number, d: Dir) {
  let tip = from;
  for (let c = layout.grid.step(tip, d); c >= 0 && cells.includes(c); c = layout.grid.step(c, d))
    tip = c;
  return tip;
}

/**
 * The cell to press for each spot block `i` can go to. A straight slide is
 * pressed where its leading end lands. `grab` is the cell of the shape the
 * player holds, which other moves put under the press.
 */
export function pressTargets(
  layout: BlockLayout,
  blocks: readonly GridBlock[],
  i: number,
  grab = 0,
): Map<number, number> {
  const g = layout.grid;
  const b = blocks[i];
  const how = layout.slideOf(b);
  const out = new Map<number, number>();
  const spots = layout.moves(blocks, i).map((m) => m[1]);
  const mine = b.at < 0 ? [] : (layout.cells(b.shape, b.at) ?? []);
  const held = Math.max(0, Math.min(grab, b.shape.length - 1));

  if (how === 'lift' || how === 'around') {
    const reach = new Set(spots.filter((s) => s >= 0));
    const list = [...reach];
    const covered = new Set<number>();
    for (const s of list) for (const c of layout.cells(b.shape, s)!) covered.add(c);
    for (const c of mine) covered.delete(c);
    const [r, k] = b.shape[held];
    for (const c of covered) {
      const exact = g.at(g.row(c) - r, g.col(c) - k);
      out.set(c, reach.has(exact) ? exact : layout.over(blocks, i, c, list));
    }
  } else
    for (const s of spots) {
      if (s < 0) continue;
      const dr = g.row(s) - g.row(b.at);
      const dc = g.col(s) - g.col(b.at);
      const d: Dir = [Math.sign(dr), Math.sign(dc)];
      const cell = g.step(tipOf(layout, mine, mine[held], d), d, Math.abs(dr) + Math.abs(dc));
      if (cell >= 0 && !out.has(cell)) out.set(cell, s);
    }

  const way = spots.includes(-1) ? layout.wayOut(blocks, i) : null;
  if (way) {
    const d = way.gate.dir;
    const end = layout.cells(b.shape, way.path[way.path.length - 1])!;
    let tip = tipOf(layout, end, end[held], d);
    if (g.step(tip, d) >= 0) tip = end.find((c) => g.step(c, d) < 0) ?? tip;
    out.set(tip, -1);
  }
  return out;
}

/** Where one nudge toward `d` sends block `i`, or null. */
export function nudge(
  layout: BlockLayout,
  blocks: readonly GridBlock[],
  i: number,
  d: Dir,
): number | null {
  const b = blocks[i];
  if (b.at < 0) return null;
  const to = layout.grid.step(b.at, d);
  if (to >= 0 && layout.legal(blocks, [i, to])) return to;
  return layout.reach(blocks, i, d) <= 1 && layout.exit(blocks, i, d) ? -1 : null;
}

/** How a dragged block stands: its corner in cells from the board's corner, and where it would land. */
export interface Pulled {
  x: number;
  y: number;
  /** The spot it lands on when let go, or its own when it stays. */
  to: number;
  /** True while it is pushed against something. */
  stuck: boolean;
}

/** Past this share of a cell, a short drag still moves one cell. */
const NUDGE = 0.3;
/** How far past the edge a block follows a drag out through a gate. */
const BEYOND = 0.6;

const snap = (a: number, most: number) =>
  Math.min(a < 1 ? (a >= NUDGE ? 1 : 0) : Math.round(a), most);

/**
 * Follows one drag of block `i`. Call the result with how far the pointer
 * went, in cells. A block off the board counts from the board's corner.
 */
export function puller(
  layout: BlockLayout,
  blocks: readonly GridBlock[],
  i: number,
): (dx: number, dy: number) => Pulled {
  const g = layout.grid;
  const b = blocks[i];
  const how = layout.slideOf(b);
  const x0 = b.at < 0 ? 0 : g.col(b.at);
  const y0 = b.at < 0 ? 0 : g.row(b.at);
  const spots = new Set(layout.moves(blocks, i).map((m) => m[1]));

  if (how === 'lift') {
    const [h, w] = blockSize(b.shape);
    return (dx, dy) => {
      const x = x0 + dx;
      const y = y0 + dy;
      const mx = x + w / 2;
      const my = y + h / 2;
      if (mx < 0 || my < 0 || mx > g.cols || my > g.rows)
        return { x, y, to: spots.has(-1) ? -1 : b.at, stuck: false };
      // Forgive a drop that hangs a little over the edge or misses by a hair.
      const at = g.at(
        Math.max(0, Math.min(g.rows - h, Math.round(y))),
        Math.max(0, Math.min(g.cols - w, Math.round(x))),
      );
      if (at === b.at || spots.has(at)) return { x, y, to: at, stuck: false };
      let best = b.at;
      let gap = 1.1;
      for (const s of spots) {
        if (s < 0) continue;
        const far = Math.hypot(g.col(s) - x, g.row(s) - y);
        if (far < gap) [best, gap] = [s, far];
      }
      return { x, y, to: best, stuck: false };
    };
  }

  if (how === 'around') {
    const way = layout.wayOut(blocks, i);
    const door = way ? way.path[way.path.length - 1] : -1;
    const open = (s: number) => s >= 0 && (s === b.at || spots.has(s) || s === door);
    let at = b.at;
    return (dx, dy) => {
      const x = x0 + dx;
      const y = y0 + dy;
      const far = (s: number) => Math.abs(g.col(s) - x) + Math.abs(g.row(s) - y);
      // Walk toward the pointer, so the block never jumps through another.
      for (;;) {
        let next = at;
        for (const d of ORTHO) {
          const j = g.step(at, d);
          if (open(j) && far(j) < far(next) - 0.05) next = j;
        }
        if (next === at) break;
        at = next;
      }
      const ox = x - g.col(at);
      const oy = y - g.row(at);
      const leaves = (d: Dir) => !!way && at === door && same(way.gate.dir, d);
      const lean = (v: number, d: Dir) =>
        open(g.step(at, d)) || leaves(d) ? Math.max(-0.5, Math.min(0.5, v)) : 0;
      const lx = lean(ox, ORTHO[ox > 0 ? 1 : 3]);
      const ly = lean(oy, ORTHO[oy > 0 ? 2 : 0]);
      const flat = Math.abs(lx) >= Math.abs(ly);
      const gone =
        !!way &&
        at === door &&
        (at !== b.at || ox * way.gate.dir[1] + oy * way.gate.dir[0] > NUDGE);
      return {
        x: g.col(at) + (flat ? lx : 0),
        y: g.row(at) + (flat ? 0 : ly),
        to: gone ? -1 : at,
        stuck: Math.max(Math.abs(ox), Math.abs(oy)) > 0.8,
      };
    };
  }

  const arms = ORTHO.map((d) => ({
    d,
    n: layout.reach(blocks, i, d),
    out: !!layout.exit(blocks, i, d),
  }));
  const across = how !== 'down';
  const down = how !== 'across';

  return (dx, dy) => {
    const flat = across && (!down || Math.abs(dx) >= Math.abs(dy));
    const v = flat ? dx : dy;
    const side = Math.abs(flat ? dy : dx);
    const arm = arms[flat ? (v > 0 ? 1 : 3) : v > 0 ? 2 : 0];
    const a = Math.abs(v);
    const shown = Math.sign(v) * Math.min(a, arm.n + (arm.out ? BEYOND : 0));
    let k = snap(a, arm.n);
    let to = b.at;
    if (arm.out && k === arm.n && a >= NUDGE) to = -1;
    else {
      // Settle on the nearest spot the rules allow.
      while (k > 0 && !spots.has(g.step(b.at, arm.d, k))) k--;
      to = g.step(b.at, arm.d, k);
    }
    return {
      x: x0 + (flat ? shown : 0),
      y: y0 + (flat ? 0 : shown),
      to,
      stuck: (!arm.out && a > arm.n + 0.4) || (!(across && down) && side > 0.8 && a < NUDGE),
    };
  };
}

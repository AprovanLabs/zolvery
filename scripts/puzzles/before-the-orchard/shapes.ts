// Shapes on a square grid for generated landscapes: winding crossings,
// rounded patches, and squared-off plots.
import { edgeNet, type GridShape, type Random } from 'zolvery';

export interface Shapes {
  /** A path from one edge of the grid to the opposite one, one square wide. */
  crossing(random: Random, o: CrossingOptions): number[];
  /** A rounded patch of `size` joined squares grown from `seed`. */
  patch(random: Random, seed: number, size: number, o?: PatchOptions): number[];
  /** A rectangle of about `size` squares around `seed`, sometimes with a corner cut away. */
  plot(random: Random, seed: number, size: number): number[];
}

export interface CrossingOptions {
  /** Runs top to bottom. Otherwise left to right. */
  down: boolean;
  /** How far the path may wander. 0 is straight, 1 bends often. */
  wander: number;
  /** Keeps the ends this many squares from the corners. */
  margin?: number;
}

export interface PatchOptions {
  /** Pulls growth toward these squares. */
  toward?: (cell: number) => number;
}

export function shapes(g: GridShape): Shapes {
  const links: [number, number][] = [];
  for (const i of g.cells)
    for (const j of [g.step(i, [0, 1]), g.step(i, [1, 0])]) if (j >= 0) links.push([i, j]);
  const net = edgeNet(
    g.cells.map((i) => [g.col(i), g.row(i)] as const),
    links,
  );
  const near = g.cells.map((i) => g.neighbors(i));
  const far = (a: number, b: number) => Math.hypot(g.row(a) - g.row(b), g.col(a) - g.col(b));

  return {
    crossing(random, { down, wander, margin = 1 }) {
      const len = down ? g.rows : g.cols;
      const wide = down ? g.cols : g.rows;
      const at = (along: number, across: number) =>
        down ? g.at(along, across) : g.at(across, along);
      const along = (i: number) => (down ? g.row(i) : g.col(i));
      const clamp = (c: number) => Math.max(margin, Math.min(wide - 1 - margin, c));
      const c0 = random.int(margin, wide - 1 - margin);
      const drift = Math.round(wander * 3);
      const first = at(0, c0);
      const last = at(len - 1, clamp(c0 + random.int(-drift, drift)));
      // Sideways steps cost more, so paths keep their heading.
      const cost = links.map(([a, b]) => {
        const side = along(a) === along(b);
        return 1 + (side ? 1.5 - wander : 0) + random.next() * wander * 4;
      });
      const out = [first];
      for (const e of net.path(first, last, cost)!.edges)
        out.push(net.across(e, out[out.length - 1]));
      return out;
    },

    patch(random, seed, size, { toward } = {}) {
      const inside = new Set([seed]);
      const noise = g.fill(() => random.next());
      while (inside.size < size) {
        let best = -1;
        let top = -Infinity;
        for (const i of inside)
          for (const j of near[i]) {
            if (inside.has(j)) continue;
            let joined = 0;
            for (const k of near[j]) if (inside.has(k)) joined++;
            const s = joined * 0.9 - far(seed, j) * 0.8 + noise[j] * 1.6 + (toward?.(j) ?? 0);
            if (s > top) [best, top] = [j, s];
          }
        if (best < 0) break;
        inside.add(best);
      }
      return [...inside].sort((a, b) => a - b);
    },

    plot(random, seed, size) {
      const w = Math.max(
        2,
        Math.min(g.cols - 2, Math.round(Math.sqrt(size) + random.next() - 0.5)),
      );
      const h = Math.max(2, Math.min(g.rows - 2, Math.round(size / w)));
      const clamp = (v: number, most: number) => Math.max(0, Math.min(most, v));
      const r0 = clamp(g.row(seed) - random.int(0, h - 1), g.rows - h);
      const c0 = clamp(g.col(seed) - random.int(0, w - 1), g.cols - w);
      const cut = w >= 3 && h >= 3 && random.next() < 0.5 ? random.int(0, 3) : -1;
      const out: number[] = [];
      for (let r = 0; r < h; r++)
        for (let c = 0; c < w; c++) {
          const corner = (r < h / 2 ? 0 : 2) + (c < w / 2 ? 0 : 1);
          const edge = (r === 0 || r === h - 1) && (c === 0 || c === w - 1);
          if (edge && corner === cut) continue;
          out.push(g.at(r0 + r, c0 + c));
        }
      return out;
    },
  };
}

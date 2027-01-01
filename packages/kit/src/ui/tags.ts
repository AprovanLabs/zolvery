// Where short names go around figures on a field, so that none overlap.

export interface TagSpot {
  /** The middle of the figure. */
  x: number;
  y: number;
  /** Radius of the figure. */
  r: number;
  /** Width and height of the name, or 0 without one. */
  w: number;
  h: number;
  /** The place this name took last time, which it prefers to keep. */
  was?: number;
}

export interface TagPlace {
  /** The middle of the name. */
  x: number;
  y: number;
  slot: number;
}

const shared = (a: number, aw: number, b: number, bw: number) =>
  Math.max(0, (aw + bw) / 2 - Math.abs(a - b));

/**
 * Places a name beside each figure that has one: above when there is room,
 * else below, to a side, or farther out. `size` keeps names inside the picture.
 */
export function placeTags(spots: readonly TagSpot[], size?: readonly [number, number]) {
  const out: (TagPlace | null)[] = spots.map(() => null);
  const taken: { x: number; y: number; w: number; h: number }[] = [];
  spots.forEach((p, i) => {
    if (!p.w) return;
    const { w, h } = p;
    const gap = p.r * 0.7;
    const up = p.r + gap + h / 2;
    const by = p.r + gap + w / 2;
    const step = h * 1.15;
    const slots: [number, number, number][] = [
      [0, -up, 0],
      [0, up, 0.5],
      [by, 0, 0.9],
      [-by, 0, 0.9],
      [w * 0.4, -up, 0.8],
      [-w * 0.4, -up, 0.8],
      [w * 0.4, up, 1.1],
      [-w * 0.4, up, 1.1],
      [0, -up - step, 1.6],
      [0, up + step, 1.8],
      [0, -up - step * 2, 2.4],
      [0, up + step * 2, 2.6],
      [0, -up - step * 3, 3.2],
      [0, up + step * 3, 3.4],
    ];
    let best: TagPlace = { x: p.x, y: p.y - up, slot: 0 };
    let least = Infinity;
    slots.forEach(([dx, dy, bias], slot) => {
      let x = p.x + dx;
      const y = p.y + dy;
      let cost = bias - (slot === p.was ? 0.7 : 0);
      if (size) {
        x = Math.max(w / 2, Math.min(size[0] - w / 2, x));
        if (y - h / 2 < 0 || y + h / 2 > size[1]) cost += 20;
      }
      for (const t of taken) {
        const o = shared(x, w + h * 0.4, t.x, t.w) * shared(y, h, t.y, t.h);
        if (o > 0) cost += 10 + (o / (w * h)) * 20;
      }
      spots.forEach((q, j) => {
        if (j === i && Math.abs(dy) >= up) return;
        const o = shared(x, w, q.x, q.r * 2) * shared(y, h, q.y, q.r * 2);
        cost += (o / (w * h)) * 4;
      });
      if (cost < least) {
        least = cost;
        best = { x, y, slot };
      }
    });
    taken.push({ x: best.x, y: best.y, w, h });
    out[i] = best;
  });
  return out;
}

// Geometry for hands of cards.

export interface Fan {
  /** Card width. */
  w: number;
  /** Left and top of each card. */
  at: { x: number; y: number; row: number }[];
  rows: number;
  height: number;
}

const GAP = 6;

/** The narrowest strip of a card that is comfortable to press. Narrow screens expect a finger. */
export const stripFor = (width: number) => (width < 460 ? 40 : 34);

const strip = (n: number, width: number, w: number) => (n > 1 ? (width - w) / (n - 1) : w);

/** The card width for a fan of `n` cards, a little narrower when that saves a row. */
export function widthFor(n: number, width: number, w: number) {
  if (n < 8) return w;
  const fits = Math.floor(width - (n - 1) * stripFor(width));
  if (fits < w * 0.8) return w;
  // Wide screens trade a little card size for wider strips.
  const roomy = width < 460 ? w : Math.max(w * 0.85, Math.floor(width - (n - 1) * 42));
  return Math.min(w, fits, roomy);
}

/** How many rows a fan of `n` cards wants. */
export function rowsFor(n: number, width: number, w: number) {
  const least = stripFor(width);
  if (n < 8 || strip(n, width, w) >= least) return 1;
  return strip(Math.ceil(n / 2), width, w) < least * 0.8 ? 3 : 2;
}

/**
 * The row of each of `n` cards. Rows are about even and end between groups
 * where that costs little room. `breaks[i]` says a group starts at card i.
 */
export function splitRows(n: number, width: number, w: number, rows: number, breaks: boolean[]) {
  const out: number[] = [];
  const least = stripFor(width);
  let i = 0;
  for (let r = 0; r < rows; r++) {
    const left = rows - r;
    const even = Math.ceil((n - i) / left);
    let count = even;
    if (left > 1) {
      let best = Infinity;
      for (let c = Math.max(1, even - 2); c <= even + 2 && i + c < n; c++) {
        const rest = Math.ceil((n - i - c) / (left - 1));
        const tight = strip(Math.max(c, rest), width, w) < least;
        const cost = Math.abs(c - even) + (breaks[i + c] ? 0 : 2.5) + (tight ? 10 : 0);
        if (cost < best) [best, count] = [cost, c];
      }
    } else count = n - i;
    for (let k = 0; k < count; k++) out.push(r);
    i += count;
  }
  return out;
}

/**
 * Keeps cards in the rows they had, and puts a new card beside its group.
 * Null when the rows have grown too uneven to keep.
 */
export function keepRows(
  ids: readonly string[],
  was: ReadonlyMap<string, number>,
  breaks: boolean[],
  width: number,
  w: number,
): number[] | null {
  const out = ids.map((id) => was.get(id) ?? -1);
  const first = out.find((r) => r >= 0);
  if (first === undefined) return null;
  for (let i = 0; i < out.length; i++) {
    if (out[i] >= 0) continue;
    let j = i + 1;
    while (j < out.length && out[j] < 0 && !breaks[j]) j++;
    const after = j < out.length && !breaks[j] ? out[j] : -1;
    const before = i > 0 ? out[i - 1] : -1;
    if (before >= 0 && !breaks[i]) out[i] = before;
    else if (after >= 0) out[i] = after;
    else out[i] = before >= 0 ? before : first;
  }
  const sizes = new Map<number, number>();
  for (let i = 0; i < out.length; i++) {
    if (i > 0 && out[i] < out[i - 1]) return null;
    sizes.set(out[i], (sizes.get(out[i]) ?? 0) + 1);
  }
  const most = Math.max(...sizes.values());
  const least = Math.min(...sizes.values());
  if (most - least > 4 || strip(most, width, w) < stripFor(width) * 0.9) return null;
  return out;
}

/** How far each row sits below the one before. */
const dropFor = (w: number) => Math.round(w * 1.4 * 0.7);

export const fanHeight = (w: number, rows: number) => Math.ceil(w * 1.4 + (rows - 1) * dropFor(w));

/**
 * Places cards across `width`, each in the row `rowOf` gives. `breaks[i]` adds
 * space before card i. In a crowded row, cards marked in `roomy` take space
 * from the others without changing order.
 */
export function fan(
  width: number,
  w: number,
  rowOf: readonly number[],
  breaks: boolean[] = [],
  roomy: boolean[] = [],
): Fan {
  w = Math.min(w, width);
  const drop = dropFor(w);
  const at: Fan['at'] = [];
  let r = 0;
  for (let i = 0; i < rowOf.length; r++) {
    let end = i + 1;
    while (end < rowOf.length && rowOf[end] === rowOf[i]) end++;
    const count = end - i;
    let extras = 0;
    for (let k = i + 1; k < end; k++) if (breaks[k]) extras++;
    // Where cards stand apart, groups take only the room left over.
    const spare = width - (count * (w + GAP) - GAP);
    const extra = Math.round(spare < 0 ? w * 0.16 : Math.min(w * 0.14, spare / (extras || 1)));
    const space = width - w - extras * extra;
    const step = count > 1 ? Math.max(4, Math.min(w + GAP, space / (count - 1))) : 0;
    let wide = step;
    let narrow = step;
    if (step < 44) {
      let k = 0;
      for (let c = i; c < end - 1; c++) if (roomy[c]) k++;
      const others = count - 1 - k;
      const floor = Math.min(step, Math.max(step * 0.85, w * 0.46));
      if (k && others) {
        wide = Math.min(w * 0.8, (space - floor * others) / k);
        narrow = (space - wide * k) / others;
      }
    }
    let x = Math.max(0, (width - (w + step * (count - 1) + extras * extra)) / 2);
    for (let k = i; k < end; k++) {
      if (k > i) x += (roomy[k - 1] ? wide : narrow) + (breaks[k] ? extra : 0);
      at.push({ x: Math.round(x * 10) / 10, y: r * drop, row: r });
    }
    i = end;
  }
  const rows = Math.max(1, r);
  return { w, at, rows, height: fanHeight(w, rows) };
}

/** The card nearest to a point, for arrow keys between rows. */
export function nearest(f: Fan, from: number, by: number) {
  const here = f.at[from];
  if (!here) return -1;
  let best = -1;
  f.at.forEach((p, i) => {
    if (p.row !== here.row + by) return;
    if (best < 0 || Math.abs(p.x - here.x) < Math.abs(f.at[best].x - here.x)) best = i;
  });
  return best;
}

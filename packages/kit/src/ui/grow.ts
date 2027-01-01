// Chooses how far a board grows to fill the height it has.

/** The most anything grows. */
export const MOST = 1.5;
/** The most cards and dice grow. */
export const CARDS = 1.4;
/** The widest a grown column gets. */
export const WIDEST = 880;
/** How far content may run past its room during play before the board gives way. */
export const SLACK = 24;

export interface Trial {
  height: number;
  /** Pixels that run past the sides. */
  spill: number;
}

/**
 * The largest growth at which `trial` fits in `room`. Never below 1, and no
 * larger than needed when growing further changes nothing.
 */
export function chooseGrowth(room: number, trial: (g: number) => Trial, most = MOST): number {
  if (most <= 1) return 1;
  const start = trial(1);
  if (start.height >= room - 2) return 1;
  const fits = (t: Trial) => t.height <= room && t.spill <= start.spill + 2;
  const top = trial(most);
  let lo = 1;
  let hi = most;
  if (fits(top)) {
    if (Math.abs(top.height - start.height) <= 1) return 1;
    // Stop where the width holds everything back.
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      const t = trial(mid);
      if (Math.abs(t.height - top.height) <= 0.5 && fits(t)) hi = mid;
      else lo = mid;
    }
    return hi;
  }
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    if (fits(trial(mid))) lo = mid;
    else hi = mid;
  }
  return lo < 1.02 ? 1 : lo;
}

/** How spare height is shared: extra height for each table and extra space in each gap. */
export function share(spare: number, tables: number, gaps: number, tableCap: number) {
  if (spare < 8) return { table: 0, gap: 0 };
  const table = tables ? Math.floor(Math.min(tableCap, (spare * (gaps ? 0.6 : 1)) / tables)) : 0;
  const left = spare - table * tables;
  const gap = gaps ? Math.floor(Math.min(14, left / (gaps + 1))) : 0;
  return { table, gap };
}

/**
 * A CSS length scaled by `by`. Inside `min(76px, …)` only the fixed length
 * grows, so the limit beside it still holds. `grown` is the same length
 * computed at another growth: browsers fill in `var()`, so a length that
 * already follows growth shows only by changing, and is left alone.
 */
export function scaled(length: string, by: string, grown = length): string | null {
  const v = length.trim();
  if (!v || v.includes('--z-grow') || v !== grown.trim()) return null;
  const capped = /^min\(\s*([\d.]+px)\s*,(.*)\)$/s.exec(v);
  if (capped) return `min(calc(${capped[1]} * ${by}),${capped[2]})`;
  if (/cq[wi]|%/.test(v)) return null;
  return `calc((${v}) * ${by})`;
}

/**
 * The width of a column at growth `g`. Grids `across` pixels wide take the
 * `free` space beside them first, then widen the column.
 */
export function columnWidth(base: number, g: number, across: number, free: number, cards: boolean) {
  const forCards = cards ? base * Math.min(g, 1.25) : base;
  if (!across) return cards ? forCards : base * Math.min(g, CARDS);
  return Math.max(forCards, base + across * (g - 1) - free);
}

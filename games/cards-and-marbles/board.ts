// The board and how marbles move on it. Shared by the rules, bots, and view.
//
// A marble's place is its progress from its owner's start: 0 is the start,
// `entry` is the spot where it turns home, and the places after that are home.

/** Track spots per player. */
export const ARM = 18;
/** Spots along each long side of an arm, both corners included. */
export const RUN = 8;
/** How far past each start the inner corner lies. It leads to the center. */
export const CORNER = RUN - 1;

export const BASE = -1;
export const CENTER = -2;

export interface Board {
  seats: number;
  /** Marbles per player. */
  each: number;
  /** Places of every marble, `each` per seat. */
  at: number[];
}

export const lengthOf = (b: Board) => b.seats * ARM;
export const entryOf = (b: Board) => b.seats * ARM - 2;
export const lastOf = (b: Board) => b.seats * ARM - 2 + b.each;
export const ownerOf = (b: Board, i: number) => Math.floor(i / b.each);

/** The track spot at progress `p` of `seat`. */
export const spotOf = (b: Board, seat: number, p: number) => (seat * ARM + p) % (b.seats * ARM);
/** The progress of `seat` at track spot `spot`. */
export const progressAt = (b: Board, seat: number, spot: number) =>
  (spot - seat * ARM + b.seats * ARM) % (b.seats * ARM);

export const isHome = (b: Board, p: number) => p > entryOf(b);
export const isCorner = (spot: number) => spot % ARM === CORNER;

/** One number for every place a marble can be seen, shared by all seats. */
export function placeOf(b: Board, seat: number, p: number): number {
  const len = lengthOf(b);
  if (p === CENTER) return len;
  if (p === BASE) return len + 1 + seat;
  if (p <= len - 2) return spotOf(b, seat, p);
  return len + 1 + b.seats + seat * b.each + (p - (len - 1));
}
export const centerPlace = (b: Board) => lengthOf(b);
export const basePlace = (b: Board, seat: number) => lengthOf(b) + 1 + seat;

/** A board with a lookup of who stands where. */
export interface Table extends Board {
  /** Marble on each track spot, and in the center at index `len`. -1 when empty. */
  occ: number[];
}

export function tableOf(b: Board): Table {
  const len = lengthOf(b);
  const occ = new Array<number>(len + 1).fill(-1);
  for (let i = 0; i < b.at.length; i++) {
    const p = b.at[i];
    if (p === CENTER) occ[len] = i;
    else if (p >= 0 && p <= len - 2) occ[spotOf(b, ownerOf(b, i), p)] = i;
  }
  return { seats: b.seats, each: b.each, at: b.at.slice(), occ };
}

export const copyTable = (t: Table): Table => ({
  seats: t.seats,
  each: t.each,
  at: t.at.slice(),
  occ: t.occ.slice(),
});

/** Index into `occ` for a place, or -1 off the shared board. */
function slot(t: Table, seat: number, p: number) {
  const len = t.seats * ARM;
  if (p === CENTER) return len;
  if (p < 0 || p > len - 2) return -1;
  const s = seat * ARM + p;
  return s >= len ? s - len : s;
}

/** The marble at `seat`'s progress `p`, or -1. */
export function marbleAt(t: Table, seat: number, p: number): number {
  const k = slot(t, seat, p);
  if (k >= 0) return t.occ[k];
  for (let i = seat * t.each; i < (seat + 1) * t.each; i++) if (t.at[i] === p) return i;
  return -1;
}

const mine = (t: Table, seat: number, i: number) => i >= 0 && ((i / t.each) | 0) === seat;
/** A marble on its own start blocks everyone. */
const guards = (t: Table, i: number) => i >= 0 && t.at[i] === 0;
const open = (t: Table, seat: number, p: number) => {
  const i = marbleAt(t, seat, p);
  return i < 0 || (!mine(t, seat, i) && !guards(t, i));
};

/** Puts marble `i` at `p` and sends whoever was there back. Returns the marble hit, or -1. */
export function put(t: Table, i: number, p: number): number {
  const seat = (i / t.each) | 0;
  const from = slot(t, seat, t.at[i]);
  if (from >= 0) t.occ[from] = -1;
  const to = slot(t, seat, p);
  let hit = -1;
  if (to >= 0) {
    hit = t.occ[to];
    if (hit >= 0) t.at[hit] = BASE;
    t.occ[to] = i;
  }
  t.at[i] = p;
  return hit;
}

/** Where marble `i` lands going `n` forward, or -1. */
export function forward(t: Table, i: number, n: number): number {
  const p = t.at[i];
  return p < 0 ? -1 : onward(t, (i / t.each) | 0, p, n);
}

/** Where a marble of `seat` lands going `n` forward from progress `p`, or -1. */
function onward(t: Table, seat: number, p: number, n: number): number {
  const entry = t.seats * ARM - 2;
  const to = p + n;
  if (to > entry + t.each) return -1;
  for (let q = p + 1; q < to; q++) {
    const o = marbleAt(t, seat, q);
    if (o >= 0 && (q > entry || guards(t, o))) return -1;
  }
  return open(t, seat, to) ? to : -1;
}

/** Where marble `i` lands going `n` back, or -1. */
export function back(t: Table, i: number, n: number): number {
  const p = t.at[i];
  const len = t.seats * ARM;
  if (p < 0 || p > len - 2) return -1;
  const seat = (i / t.each) | 0;
  for (let k = 1; k < n; k++) if (guards(t, marbleAt(t, seat, (p - k + len) % len))) return -1;
  const to = (p - n + len) % len;
  return open(t, seat, to) ? to : -1;
}

/** Whether marble `i` reaches the center with exactly `n` steps. */
export function enters(t: Table, i: number, n: number): boolean {
  const p = t.at[i];
  const entry = t.seats * ARM - 2;
  const gate = p + n - 1;
  if (p < 0 || gate > entry || gate % ARM !== CORNER) return false;
  const seat = (i / t.each) | 0;
  for (let q = p + 1; q <= gate; q++) if (guards(t, marbleAt(t, seat, q))) return false;
  return open(t, seat, CENTER);
}

/**
 * Where a marble leaving the center by any inner corner lands after `n` steps,
 * nearest home first. The step onto the corner counts as the first.
 */
export function exits(t: Table, seat: number, n = 1): number[] {
  const out: number[] = [];
  if (n < 1) return out;
  for (let c = (t.seats - 1) * ARM + CORNER; c >= 0; c -= ARM) {
    const to = onward(t, seat, c - 1, n);
    if (to >= 0) out.push(to);
  }
  return out;
}

/** The corner a marble passes on leaving the center for `to` in `n` steps. */
export const gateOf = (to: number, n: number) => to - n + 1;

/** The first marble of `seat` waiting in the base, when its start is free. */
export function starter(t: Table, seat: number): number {
  if (!open(t, seat, 0)) return -1;
  for (let i = seat * t.each; i < (seat + 1) * t.each; i++) if (t.at[i] === BASE) return i;
  return -1;
}

/** Whether marble `i` can swap away from where it stands, its own start included. */
export const swappable = (t: Table, i: number) => {
  const p = t.at[i];
  return p === CENTER || (p >= 0 && p <= entryOf(t));
};
/** Whether a rival can pick marble `i` for a swap. Its own start protects it. */
export const targetable = (t: Table, i: number) => swappable(t, i) && !guards(t, i);

export function swap(t: Table, i: number, j: number) {
  const a = ownerOf(t, i);
  const b = ownerOf(t, j);
  const ka = slot(t, a, t.at[i]);
  const kb = slot(t, b, t.at[j]);
  const len = lengthOf(t);
  t.at[i] = kb === len ? CENTER : progressAt(t, a, kb);
  t.at[j] = ka === len ? CENTER : progressAt(t, b, ka);
  t.occ[kb] = i;
  t.occ[ka] = j;
}

// Cards

/** Steps a rank moves. Negative goes back. */
export function stepsOf(rank: string): number {
  if (rank === '4') return -4;
  return 'A23456789TJQK'.indexOf(rank) + 1;
}
export const frees = (rank: string) => rank === 'A' || rank === 'K';

/** One way to use a card. `path` holds pairs of marble and destination. */
export interface Use {
  path: number[];
  /** The rival marble swapped with. */
  swap?: number;
}

/** Every way to play a rank other than seven. */
export function uses(t: Table, seat: number, rank: string): Use[] {
  const out: Use[] = [];
  const n = stepsOf(rank);
  if (frees(rank)) {
    const s = starter(t, seat);
    if (s >= 0) out.push({ path: [s, 0] });
  }
  for (let i = seat * t.each; i < (seat + 1) * t.each; i++) {
    const p = t.at[i];
    if (p === BASE) continue;
    if (p === CENTER) {
      for (const e of exits(t, seat, n)) out.push({ path: [i, e] });
    } else if (n < 0) {
      const to = back(t, i, -n);
      if (to >= 0) out.push({ path: [i, to] });
    } else {
      const to = forward(t, i, n);
      if (to >= 0) out.push({ path: [i, to] });
      if (enters(t, i, n)) out.push({ path: [i, CENTER] });
    }
    if (rank === 'J' && swappable(t, i))
      for (let j = 0; j < t.at.length; j++)
        if (!mine(t, seat, j) && targetable(t, j)) {
          const q = t.at[j];
          const to = q === CENTER ? CENTER : progressAt(t, seat, spotOf(t, ownerOf(t, j), q));
          out.push({ path: [i, to], swap: j });
        }
  }
  return out;
}

// Seven

export const SEVEN = 7;

/** One stretch of a seven. */
export interface Stretch {
  i: number;
  to: number;
  n: number;
}

/** Stretches marble `i` can make with at most `left` steps. Each step is a landing. */
export function stretches(t: Table, i: number, left: number): Stretch[] {
  const out: Stretch[] = [];
  const p = t.at[i];
  const entry = t.seats * ARM - 2;
  if (p === BASE) return out;
  const seat = (i / t.each) | 0;
  if (p === CENTER) {
    // Shortest first, and of equal ones the nearest home last.
    let ways: number[] = [];
    for (let c = CORNER; c < entry; c += ARM) ways.push(c);
    for (let n = 1; n <= left && ways.length; n++) {
      ways = ways.filter((c) => open(t, seat, c + n - 1));
      for (const c of ways) out.push({ i, to: c + n - 1, n });
    }
    return out;
  }
  const center = open(t, seat, CENTER);
  for (let n = 1; n <= left; n++) {
    const q = p + n;
    if (center && q - 1 <= entry && (q - 1) % ARM === CORNER) out.push({ i, to: CENTER, n });
    if (q > entry + t.each || !open(t, seat, q)) break;
    out.push({ i, to: q, n });
  }
  return out;
}

/** Moves along a stretch, hitting everything on the way. Returns the marbles hit. */
export function walk(t: Table, s: Stretch, hits?: number[]): number[] {
  const out = hits ?? [];
  const p = t.at[s.i] === CENTER ? gateOf(s.to, s.n) - 1 : t.at[s.i];
  for (let k = 1; k <= s.n; k++) {
    const h = put(t, s.i, k === s.n ? s.to : p + k);
    if (h >= 0) out.push(h);
  }
  return out;
}

/**
 * Visits ways to finish a seven. `visit` sees the table afterwards and the
 * path so far, and returns true to stop.
 */
export function sevens(
  t: Table,
  seat: number,
  visit: (t: Table, path: number[], hits: number[]) => boolean | void,
  left = SEVEN,
  path: number[] = [],
  hits: number[] = [],
  limit = t.each,
): boolean {
  const depth = path.length / 2;
  const final = depth + 1 >= limit;
  for (let i = seat * t.each; i < (seat + 1) * t.each; i++) {
    if (t.at[i] === BASE) continue;
    let used = false;
    for (let k = 0; k < path.length; k += 2) if (path[k] === i) used = true;
    if (used) continue;
    const all = stretches(t, i, left);
    // Longest first, so a quick answer comes early.
    for (let k = all.length - 1; k >= 0; k--) {
      const s = all[k];
      if (final && s.n < left) break;
      const next = copyTable(t);
      const got = walk(next, s, hits.slice());
      const way = path.concat([i, s.to]);
      if (s.n === left) {
        if (visit(next, way, got)) return true;
      } else if (sevens(next, seat, visit, left - s.n, way, got, limit)) return true;
    }
  }
  return false;
}

export function apply(t: Table, rank: string, u: Use): number[] {
  if (u.swap !== undefined) {
    swap(t, u.path[0], u.swap);
    return [];
  }
  const hits: number[] = [];
  if (rank === '7') {
    for (let k = 0; k < u.path.length; k += 2) {
      const s = stretches(t, u.path[k], SEVEN).find((x) => x.to === u.path[k + 1]);
      if (s) walk(t, s, hits);
    }
    return hits;
  }
  const h = put(t, u.path[0], u.path[1]);
  if (h >= 0) hits.push(h);
  return hits;
}

/** Whether `rank` can be played at all. */
export function playable(t: Table, seat: number, rank: string): boolean {
  if (rank === '7') return sevens(t, seat, () => true);
  if (frees(rank) && starter(t, seat) >= 0) return true;
  const n = stepsOf(rank);
  for (let i = seat * t.each; i < (seat + 1) * t.each; i++) {
    const p = t.at[i];
    if (p === BASE) continue;
    if (rank === 'J' && swappable(t, i))
      for (let j = 0; j < t.at.length; j++) if (!mine(t, seat, j) && targetable(t, j)) return true;
    if (p === CENTER) {
      if (exits(t, seat, n).length) return true;
    } else if (n < 0) {
      if (back(t, i, -n) >= 0) return true;
    } else if (forward(t, i, n) >= 0 || enters(t, i, n)) return true;
  }
  return false;
}

export function homeCount(b: Board, seat: number) {
  let n = 0;
  for (let i = seat * b.each; i < (seat + 1) * b.each; i++) if (isHome(b, b.at[i])) n++;
  return n;
}

/** How far `seat` has come, in steps. */
export function travelled(b: Board, seat: number) {
  let n = 0;
  for (let i = seat * b.each; i < (seat + 1) * b.each; i++) {
    const p = b.at[i];
    if (p === CENTER) n += (b.seats - 1) * ARM + CORNER + 1;
    else if (p >= 0) n += p + 1;
  }
  return n;
}

/** The board after the first stretches of a seven, and the steps left. */
export function replay(b: Board, path: readonly number[]) {
  const t = tableOf(b);
  let left = SEVEN;
  for (let k = 0; k < path.length; k += 2) {
    const s = stretches(t, path[k], left).find((x) => x.to === path[k + 1]);
    if (!s) break;
    walk(t, s);
    left -= s.n;
  }
  return { t, left };
}

/** Next stretches of a seven from which all seven steps can still be used. */
export function nextStretches(t: Table, seat: number, left: number, path: number[]): Stretch[] {
  const out: Stretch[] = [];
  if (left <= 0) return out;
  for (let i = seat * t.each; i < (seat + 1) * t.each; i++) {
    let used = false;
    for (let k = 0; k < path.length; k += 2) if (path[k] === i) used = true;
    if (used) continue;
    for (const s of stretches(t, i, left)) {
      if (s.n === left) out.push(s);
      else {
        const next = copyTable(t);
        walk(next, s);
        if (sevens(next, seat, () => true, left - s.n, path.concat([i, s.to]))) out.push(s);
      }
    }
  }
  return out;
}

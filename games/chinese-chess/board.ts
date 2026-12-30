// Xiangqi moves on a flat board of 90 points. Point 0 is the top left, and
// Red starts at the bottom. A piece is its kind, plus 8 for Black.
import { DIAGONAL, type Dir, grid, ORTHO } from 'zolvery';

export const BOARD = grid(10, 9);
export const SOLDIER = 1;
export const GUARD = 2;
export const ELEPHANT = 3;
export const HORSE = 4;
export const CANNON = 5;
export const CHARIOT = 6;
export const GENERAL = 7;
export const BLACK = 8;

export const START = 'rheakaehr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RHEAKAEHR w';
const LETTERS = ' paehcrk';

/** A move packs its two points into one number. */
export const pack = (from: number, to: number) => from | (to << 7);
export const fromOf = (m: number) => m & 127;
export const toOf = (m: number) => m >> 7;
export const kindOf = (p: number) => p & 7;
export const sideOf = (p: number) => p >> 3;

/** Rows advanced from a side's own back row. */
export const rankOf = (i: number, side: number) => (side ? (i / 9) | 0 : 9 - ((i / 9) | 0));
export const crossed = (i: number, side: number) => (side ? i >= 45 : i < 45);
export const inPalace = (i: number, side: number) => {
  const c = i % 9;
  return c >= 3 && c <= 5 && rankOf(i, side) <= 2;
};

/** Reads a position written like `rheakaehr/9/... w`. */
export function parse(fen: string) {
  const [rows, turn] = fen.split(' ');
  const board: number[] = [];
  for (const ch of rows) {
    if (ch === '/') continue;
    const n = Number(ch);
    if (n) for (let k = 0; k < n; k++) board.push(0);
    else {
      const low = ch.toLowerCase();
      board.push(LETTERS.indexOf(low) | (ch === low ? BLACK : 0));
    }
  }
  return { board, side: turn === 'b' ? 1 : 0 };
}

export function write(board: number[], side: number) {
  let out = '';
  for (let r = 0; r < 10; r++) {
    let gap = 0;
    if (r) out += '/';
    for (let c = 0; c < 9; c++) {
      const p = board[r * 9 + c];
      if (!p) {
        gap++;
        continue;
      }
      if (gap) out += gap;
      gap = 0;
      out += p & 8 ? LETTERS[p & 7] : LETTERS[p].toUpperCase();
    }
    if (gap) out += gap;
  }
  return `${out} ${side ? 'b' : 'w'}`;
}

// Tables built on first use. STEPS[piece][point] lists [to, blocker, ...],
// where blocker is the point that must be empty, or -1.
let STEPS: number[][][] | null = null;
let RAYS: number[][][] = [];
/** Where a horse attacking a point may stand, as [from, blocker, ...]. */
let HORSES: number[][] = [];

const HORSE_DIRS: Dir[] = [
  [-2, 1],
  [-2, -1],
  [2, 1],
  [2, -1],
  [1, 2],
  [-1, 2],
  [1, -2],
  [-1, -2],
];
const leg = (i: number, d: Dir) =>
  BOARD.step(i, Math.abs(d[0]) === 2 ? [d[0] / 2, 0] : [0, d[1] / 2]);

function build() {
  const steps: number[][][] = [];
  RAYS = [];
  HORSES = [];
  for (let p = 0; p < 16; p++) steps.push([]);
  for (let i = 0; i < 90; i++) {
    RAYS.push(ORTHO.map((d) => BOARD.ray(i, d)));
    const horse: number[] = [];
    const back: number[] = [];
    for (const d of HORSE_DIRS) {
      const j = BOARD.step(i, d);
      if (j < 0) continue;
      horse.push(j, leg(i, d));
      back.push(j, leg(j, [-d[0], -d[1]]));
    }
    HORSES.push(back);
    for (let side = 0; side < 2; side++) {
      const o = side << 3;
      const soldier: number[] = [];
      const ahead = BOARD.step(i, [side ? 1 : -1, 0]);
      if (ahead >= 0) soldier.push(ahead, -1);
      if (crossed(i, side))
        for (const j of BOARD.neighbors(i, [ORTHO[1], ORTHO[3]])) soldier.push(j, -1);
      const guard: number[] = [];
      const elephant: number[] = [];
      const general: number[] = [];
      for (const d of DIAGONAL) {
        const near = BOARD.step(i, d);
        if (near < 0) continue;
        if (inPalace(near, side)) guard.push(near, -1);
        const far = BOARD.step(i, d, 2);
        if (far >= 0 && !crossed(far, side)) elephant.push(far, near);
      }
      for (const j of BOARD.neighbors(i)) if (inPalace(j, side)) general.push(j, -1);
      steps[SOLDIER | o].push(soldier);
      steps[GUARD | o].push(guard);
      steps[ELEPHANT | o].push(elephant);
      steps[HORSE | o].push(horse);
      steps[GENERAL | o].push(general);
    }
  }
  STEPS = steps;
  return steps;
}

/** Adds the moves of the piece on `i`, ignoring whether they expose its general. */
export function reach(b: number[], i: number, out: number[], captures = false) {
  const steps = STEPS ?? build();
  const p = b[i];
  const kind = p & 7;
  const foe = (p & 8) ^ 8;
  if (kind === CHARIOT || kind === CANNON) {
    const rays = RAYS[i];
    for (let r = 0; r < 4; r++) {
      const ray = rays[r];
      let k = 0;
      for (; k < ray.length; k++) {
        const j = ray[k];
        const q = b[j];
        if (q) {
          if (kind === CHARIOT && (q & 8) === foe) out.push(i | (j << 7));
          break;
        }
        if (!captures) out.push(i | (j << 7));
      }
      if (kind === CANNON)
        for (k++; k < ray.length; k++) {
          const j = ray[k];
          const q = b[j];
          if (q) {
            if ((q & 8) === foe) out.push(i | (j << 7));
            break;
          }
        }
    }
    return out;
  }
  const list = steps[p][i];
  for (let k = 0; k < list.length; k += 2) {
    const j = list[k];
    const q = b[j];
    if (q ? (q & 8) !== foe : captures) continue;
    if (list[k + 1] >= 0 && b[list[k + 1]]) continue;
    out.push(i | (j << 7));
  }
  return out;
}

/** Every move of `side`, ignoring whether they expose its general. */
export function generate(b: number[], side: number, captures = false, at?: number[]) {
  const out: number[] = [];
  const o = side << 3;
  const n = at ? at.length : 90;
  for (let k = 0; k < n; k++) {
    const i = at ? at[k] : k;
    const p = b[i];
    if (p && (p & 8) === o) reach(b, i, out, captures);
  }
  return out;
}

/** Whether `by` attacks the general on `i`, facing generals included. */
export function attacked(b: number[], i: number, by: number) {
  if (!STEPS) build();
  const o = by << 3;
  const rays = RAYS[i];
  for (let r = 0; r < 4; r++) {
    const ray = rays[r];
    let k = 0;
    for (; k < ray.length; k++) {
      const q = b[ray[k]];
      if (!q) continue;
      if (q === (CHARIOT | o)) return true;
      // A soldier never attacks backward. Rays run up, right, down, left.
      if (k === 0 && q === (SOLDIER | o) && r !== (by ? 2 : 0)) return true;
      // Generals face each other only along a column.
      if (q === (GENERAL | o) && !(r & 1)) return true;
      break;
    }
    for (k++; k < ray.length; k++) {
      const q = b[ray[k]];
      if (!q) continue;
      if (q === (CANNON | o)) return true;
      break;
    }
  }
  const horses = HORSES[i];
  for (let k = 0; k < horses.length; k += 2)
    if (b[horses[k]] === (HORSE | o) && !b[horses[k + 1]]) return true;
  return false;
}

export const inCheck = (b: number[], side: number) =>
  attacked(b, b.indexOf(GENERAL | (side << 3)), side ^ 1);

/** Whether playing `m` leaves its own general safe. */
export function safe(b: number[], m: number, king: number) {
  const from = m & 127;
  const to = m >> 7;
  const p = b[from];
  const q = b[to];
  b[to] = p;
  b[from] = 0;
  const ok = !attacked(b, from === king ? to : king, (p >> 3) ^ 1);
  b[from] = p;
  b[to] = q;
  return ok;
}

export function legal(b: number[], side: number) {
  const king = b.indexOf(GENERAL | (side << 3));
  const all = generate(b, side);
  const out: number[] = [];
  for (let k = 0; k < all.length; k++) if (safe(b, all[k], king)) out.push(all[k]);
  return out;
}

export function canMove(b: number[], side: number, at?: number[]) {
  const king = b.indexOf(GENERAL | (side << 3));
  const o = side << 3;
  const out: number[] = [];
  const n = at ? at.length : 90;
  for (let j = 0; j < n; j++) {
    const i = at ? at[j] : j;
    if (!b[i] || (b[i] & 8) !== o) continue;
    out.length = 0;
    reach(b, i, out);
    for (let k = 0; k < out.length; k++) if (safe(b, out[k], king)) return true;
  }
  return false;
}

/** Plays a move in place and returns what it captured. */
export function make(b: number[], m: number) {
  const q = b[m >> 7];
  b[m >> 7] = b[m & 127];
  b[m & 127] = 0;
  return q;
}

export function unmake(b: number[], m: number, q = 0) {
  b[m & 127] = b[m >> 7];
  b[m >> 7] = q;
}

/** True when neither side has a piece left that can cross the river. */
export function bare(b: number[]) {
  for (let i = 0; i < 90; i++) {
    const k = b[i] & 7;
    if (k === SOLDIER || (k >= HORSE && k <= CHARIOT)) return false;
  }
  return true;
}

export function perft(b: number[], side: number, depth: number): number {
  const list = legal(b, side);
  if (depth <= 1) return list.length;
  let n = 0;
  for (const m of list) {
    const q = make(b, m);
    n += perft(b, side ^ 1, depth - 1);
    unmake(b, m, q);
  }
  return n;
}

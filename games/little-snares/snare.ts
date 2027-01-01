// The rules of one snare puzzle and the search that solves it.
// A board is a string of one character per cell, row by row.
import { turnBoard } from 'zolvery';

export const SIZE = 6;
export const CELLS = SIZE * SIZE;

/** Fewest and most moves a solution may take. */
export const LEAST = 3;
export const MOST = 12;

// Ground
const FLOOR = 0;
const ROCK = 1;
const SNARE = 2;
const MUD = 3;
const POND = 4;
const BURROW = 5;
const BERRY = 6;
const ARCH = 7;

const GROUND: Record<string, number> = {
  '#': ROCK,
  o: SNARE,
  m: MUD,
  '~': POND,
  u: BURROW,
  b: BERRY,
  a: ARCH,
};

/** The neighbor of each cell up, right, down, and left, or -1. */
export const NEXT: number[][] = [];
for (let i = 0; i < CELLS; i++) {
  const r = Math.floor(i / SIZE);
  const c = i % SIZE;
  NEXT.push([
    r > 0 ? i - SIZE : -1,
    c < SIZE - 1 ? i + 1 : -1,
    r < SIZE - 1 ? i + SIZE : -1,
    c > 0 ? i - 1 : -1,
  ]);
}

export const isImp = (ch: string) => ch === 'I' || ch === 'S';

/** Where everything stands. */
export interface Pos {
  wisp: number;
  imps: number[];
  /** One bit for each berry eaten. */
  eaten: number;
}

export interface Field {
  board: string;
  ground: number[];
  /** The other end of each burrow, or -1. */
  exit: number[];
  shy: boolean[];
  /** The bit of the berry on each cell, or 0. */
  berry: number[];
  start: Pos;
}

/** What one move did, for drawing it. */
export interface Trace {
  to: number;
  runs: { imp: number; path: number[] }[];
}

export function readField(board: string): Field {
  const ground: number[] = [];
  const exit: number[] = [];
  const berry: number[] = [];
  const shy: boolean[] = [];
  const holes: number[] = [];
  const start: Pos = { wisp: -1, imps: [], eaten: 0 };
  let bits = 0;
  for (let i = 0; i < CELLS; i++) {
    const ch = board[i];
    const g = GROUND[ch] ?? FLOOR;
    ground.push(g);
    exit.push(-1);
    berry.push(g === BERRY ? 1 << bits++ : 0);
    if (ch === 'W') start.wisp = i;
    else if (isImp(ch)) {
      start.imps.push(i);
      shy.push(ch === 'S');
    } else if (g === BURROW) holes.push(i);
  }
  if (holes.length === 2) {
    exit[holes[0]] = holes[1];
    exit[holes[1]] = holes[0];
  }
  return { board, ground, exit, shy, berry, start };
}

export const caught = (f: Field, p: Pos, k: number) => f.ground[p.imps[k]] === SNARE;
export const hasBerry = (f: Field, p: Pos, i: number) => (f.berry[i] & ~p.eaten) !== 0;

export function solvedAt(f: Field, p: Pos): boolean {
  for (let k = 0; k < p.imps.length; k++) if (f.ground[p.imps[k]] !== SNARE) return false;
  return true;
}

/** Every cell the wisp can glide to. */
export function targets(f: Field, p: Pos): number[] {
  const out: number[] = [];
  for (let d = 0; d < 4; d++)
    for (let c = NEXT[p.wisp][d]; c >= 0; c = NEXT[c][d]) {
      const g = f.ground[c];
      if (g === ROCK || g === ARCH) break;
      if (!p.imps.includes(c)) out.push(c);
    }
  return out;
}

/** The position after the wisp glides to `to`, which must be one of `targets`. */
export function glide(f: Field, p: Pos, to: number, trace?: Trace): Pos {
  const imps = p.imps.slice();
  const q: Pos = { wisp: to, imps, eaten: p.eaten };
  const g = f.ground;
  if (trace) {
    trace.to = to;
    trace.runs = [];
  }
  // Every free imp in sight reacts, the closest first.
  const order: number[] = [];
  for (let d = 0; d < 4; d++) {
    let n = 1;
    for (let c = NEXT[to][d]; c >= 0 && g[c] !== ROCK; c = NEXT[c][d], n++) {
      const k = imps.indexOf(c);
      if (k < 0) continue;
      if (g[c] !== SNARE) order.push(n * 16 + d * 4 + k);
      break;
    }
  }
  if (order.length > 1) order.sort((x, y) => x - y);
  for (let o = 0; o < order.length; o++) {
    const who = order[o] & 3;
    const side = (order[o] >> 2) & 3;
    const d = f.shy[who] ? side : (side + 2) % 4;
    let at = imps[who];
    const path = trace ? [at] : null;
    let went = false;
    for (let guard = 0; guard < CELLS; guard++) {
      let c = NEXT[at][d];
      if (c < 0 || g[c] === ROCK || g[c] === POND || imps.includes(c)) break;
      if (f.exit[c] >= 0) {
        const out = f.exit[c];
        // The wisp plugs a burrow, and an imp goes through only once a run.
        if (c === to || went || (imps.includes(out) && out !== imps[who])) break;
        went = true;
        if (path) path.push(c);
        c = out;
      }
      at = c;
      if (path) path.push(c);
      if (f.berry[c] & ~q.eaten) {
        q.eaten |= f.berry[c];
        break;
      }
      if (c === to || g[c] === SNARE || g[c] === MUD) break;
    }
    imps[who] = at;
    if (path && path.length > 1) trace!.runs.push({ imp: who, path });
  }
  return q;
}

export function keyOf(f: Field, p: Pos): number {
  let a = p.imps[0] ?? 0;
  let b = p.imps[1] ?? 0;
  if (p.imps.length === 2 && f.shy[0] === f.shy[1] && a > b) {
    const t = a;
    a = b;
    b = t;
  }
  return ((p.wisp * 36 + a) * 36 + b) * 8 + p.eaten;
}

export interface Search {
  /** The shortest solution, or null. */
  way: number[] | null;
  /** True when the search ran out of room before it knew. */
  unsure: boolean;
  /** Positions seen. */
  seen: number;
}

/** Breadth-first search for the shortest solution of at most `depth` moves. */
export function solve(f: Field, from: Pos = f.start, depth = MOST, room = 20000): Search {
  const seen = new Set<number>([keyOf(f, from)]);
  const list: Pos[] = [from];
  const back: number[] = [-1];
  const via: number[] = [-1];
  let lo = 0;
  for (let n = 1; n <= depth && lo < list.length; n++) {
    const hi = list.length;
    for (; lo < hi; lo++) {
      const p = list[lo];
      for (const t of targets(f, p)) {
        const q = glide(f, p, t);
        if (solvedAt(f, q)) {
          const way = [t];
          for (let i = lo; back[i] >= 0; i = back[i]) way.push(via[i]);
          return { way: way.reverse(), unsure: false, seen: seen.size };
        }
        if (n === depth) continue;
        const k = keyOf(f, q);
        if (seen.has(k)) continue;
        if (seen.size >= room) return { way: null, unsure: true, seen: seen.size };
        seen.add(k);
        list.push(q);
        back.push(lo);
        via.push(t);
      }
    }
  }
  return { way: null, unsure: false, seen: seen.size };
}

/** The position after some moves, or null when one of them can't be made. */
export function replay(f: Field, way: readonly number[]): Pos | null {
  let p = f.start;
  for (const t of way) {
    if (solvedAt(f, p) || !targets(f, p).includes(t)) return null;
    p = glide(f, p, t);
  }
  return p;
}

// Pieces and the sets builders get

export interface PieceInfo {
  name: string;
  many: string;
  does: string;
}

export const PIECES: Record<string, PieceInfo> = {
  W: { name: 'Wisp', many: 'wisps', does: 'Glides any distance in a straight line.' },
  I: { name: 'Imp', many: 'imps', does: 'Runs straight to the wisp whenever it sees it.' },
  o: {
    name: 'Snare',
    many: 'snares',
    does: 'Catches any imp that runs into it. The wisp floats over.',
  },
  '#': { name: 'Rock', many: 'rocks', does: 'Blocks everyone and hides the wisp.' },
  S: { name: 'Shy imp', many: 'shy imps', does: 'Runs away from the wisp until blocked.' },
  m: { name: 'Mud', many: 'patches of mud', does: 'Stops any imp that runs into it.' },
  '~': { name: 'Pond', many: 'ponds', does: 'Imps see across water but stop at the edge.' },
  u: {
    name: 'Burrow',
    many: 'burrows',
    does: 'Imps run in and come out the other end. The wisp blocks the way in.',
  },
  b: { name: 'Berry', many: 'berries', does: 'Stops the first imp, which eats it.' },
  a: { name: 'Arch', many: 'arches', does: 'Imps run under it. The wisp can’t pass.' },
};

export const EXTRAS = ['S', 'm', '~', 'u', 'b', 'a'];
const LIMIT: Record<string, number> = {
  W: 1,
  I: 2,
  o: 2,
  '#': 8,
  S: 2,
  m: 3,
  '~': 4,
  u: 2,
  b: 2,
  a: 3,
};
export const MOST_IMPS = 2;

/** How many of each piece a builder may place this week. */
export function kitOf(extras: readonly string[]): Record<string, number> {
  const kit: Record<string, number> = {};
  for (const ch of ['W', 'I', 'o', '#', ...extras]) kit[ch] = LIMIT[ch];
  return kit;
}

export function countOf(board: string, ch: string): number {
  let n = 0;
  for (let i = 0; i < board.length; i++) if (board[i] === ch) n++;
  return n;
}

/** Whether `board` is a string of known pieces. */
export const isBoard = (board: unknown): board is string =>
  typeof board === 'string' && board.length === CELLS && /^[.WIo#Sm~uba]+$/.test(board);

/** What keeps a board from being played, or '' when it can be. */
export function shapeProblem(board: unknown, kit?: Record<string, number>): string {
  if (!isBoard(board)) return 'That board can’t be read.';
  const n: Record<string, number> = {};
  for (const ch of board) if (ch !== '.') n[ch] = (n[ch] ?? 0) + 1;
  const of = (ch: string) => n[ch] ?? 0;
  for (const ch in n) {
    const most = kit ? (kit[ch] ?? 0) : LIMIT[ch];
    if (!most) return `${PIECES[ch].name} isn’t in this week’s set.`;
    if (of(ch) > most) return `Use at most ${most} ${PIECES[ch].many}.`;
  }
  const imps = of('I') + of('S');
  if (of('W') !== 1) return 'Place the wisp.';
  if (!imps) return 'Place an imp to catch.';
  if (imps > MOST_IMPS) return `Use at most ${MOST_IMPS} imps.`;
  if (of('o') < imps)
    return imps === 1 ? 'Place a snare for the imp.' : 'Place a snare for each imp.';
  if (of('o') > imps) return 'Use one snare for each imp.';
  if (of('u') === 1) return 'Place the other end of the burrow.';
  return '';
}

/** One text for a board and its turned and mirrored copies. */
export function sameAs(board: string): string {
  const cells = board.split('');
  let best = board;
  for (let w = 1; w < 8; w++) {
    const s = turnBoard(cells, SIZE, SIZE, w).join('');
    if (s < best) best = s;
  }
  return best;
}

/** Moves written one character each. */
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
export const packWay = (way: readonly number[]) => way.map((t) => DIGITS[t]).join('');
export function unpackWay(text: unknown): number[] | null {
  if (typeof text !== 'string' || text.length > MOST) return null;
  const out: number[] = [];
  for (const ch of text) {
    const t = DIGITS.indexOf(ch);
    if (t < 0) return null;
    out.push(t);
  }
  return out;
}

// The rules of one yard: walkers push blocks onto targets among a few tricks.
import { grid, ORTHO } from 'zolvery';

export type Trick =
  | 'ice'
  | 'pit'
  | 'portal'
  | 'belt'
  | 'fan'
  | 'plate'
  | 'lever'
  | 'key'
  | 'crack'
  | 'spring'
  | 'chute'
  | 'spinner'
  | 'roller'
  | 'glue'
  | 'twins'
  | 'swap'
  | 'seesaw'
  | 'hopper'
  | 'puppet'
  | 'magnet'
  | 'bomb'
  | 'shy'
  | 'echo'
  | 'plow';

/** Each trick's letter in stored yards. */
export const TRICKS: Record<Trick, string> = {
  ice: 'i',
  pit: 'p',
  portal: 'o',
  belt: 'b',
  fan: 'w',
  plate: 'g',
  lever: 'l',
  key: 'k',
  crack: 'c',
  spring: 'j',
  chute: 'h',
  spinner: 'z',
  roller: 'r',
  glue: 's',
  twins: 't',
  swap: 'x',
  seesaw: 'a',
  hopper: 'v',
  puppet: 'u',
  magnet: 'm',
  bomb: 'e',
  shy: 'y',
  echo: 'd',
  plow: 'f',
};
export const ALL_TRICKS = Object.keys(TRICKS) as Trick[];

// Floor
export const FLOOR = 0;
export const WALL = 1;
export const TARGET = 2;
export const ICE = 3;
export const PIT = 4;
export const PORTAL = 5;
export const BELT = 6; // 6..9 by direction
export const FAN = 10; // 10..13
export const PLATE = 14;
export const GATE = 15;
export const LEVER = 16;
export const DOOR = 17;
export const KEY = 18;
export const LOCK = 19;
export const CRACK = 20;
export const SPRING = 21;
export const CHUTE = 22;
export const SPINNER = 23;
export const FILLED = 24;

export const FLOORS = '.#o~_@^>v<neswpgLDkKxjcz';
export const FLOOR_TRICK: Record<number, Trick> = {
  [ICE]: 'ice',
  [PIT]: 'pit',
  [PORTAL]: 'portal',
  6: 'belt',
  7: 'belt',
  8: 'belt',
  9: 'belt',
  10: 'fan',
  11: 'fan',
  12: 'fan',
  13: 'fan',
  [PLATE]: 'plate',
  [GATE]: 'plate',
  [LEVER]: 'lever',
  [DOOR]: 'lever',
  [KEY]: 'key',
  [LOCK]: 'key',
  [CRACK]: 'crack',
  [SPRING]: 'spring',
  [CHUTE]: 'chute',
  [SPINNER]: 'spinner',
};

// Pieces
export const WALKER = 0;
export const BLOCK = 1;
export const ROLLER = 2;
export const GLUE = 3;
export const TWIN = 4;
export const SWAP = 5;
export const SEESAW = 6;
export const HOPPER = 7;
export const MAGNET = 8;
export const BOMB = 9;
export const SHY = 10;
export const PUPPET = 11;
export const PIECES = '@brstxohm!yp';
export const PIECE_TRICK: Record<number, Trick> = {
  [ROLLER]: 'roller',
  [GLUE]: 'glue',
  [TWIN]: 'twins',
  [SWAP]: 'swap',
  [SEESAW]: 'seesaw',
  [HOPPER]: 'hopper',
  [PUPPET]: 'puppet',
  [MAGNET]: 'magnet',
  [BOMB]: 'bomb',
  [SHY]: 'shy',
};

/** What a stored yard holds. */
export interface Yard {
  cols: number;
  floor: string;
  /** Pieces as `<letter><cell>` pairs. */
  pieces: string;
  tricks: string;
}

export interface Room {
  rows: number;
  cols: number;
  size: number;
  floor: number[];
  /** `next[c * 4 + d]` */
  next: Int16Array;
  kinds: number[];
  start: number[];
  walkers: number;
  targets: number[];
  portal: Int16Array;
  plates: number[];
  tricks: Set<Trick>;
  plow: boolean;
  glue: boolean;
  twins: number[];
  seesaws: number[];
  puppets: number[];
  fans: number[];
  magnets: number[];
  shies: number[];
}

export interface Pos {
  /** Cell of each piece, -1 once gone. */
  at: number[];
  floor: number[];
  keys: number;
  lever: number;
}

const CELL_CODES = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ+/';
export const cellCode = (c: number) => CELL_CODES[c];

export function write(r: Pick<Room, 'cols' | 'floor' | 'kinds' | 'start' | 'tricks'>): Yard {
  return {
    cols: r.cols,
    floor: r.floor.map((f) => FLOORS[f]).join(''),
    pieces: r.kinds.map((k, i) => PIECES[k] + cellCode(r.start[i])).join(''),
    tricks: ALL_TRICKS.filter((t) => r.tricks.has(t))
      .map((t) => TRICKS[t])
      .join(''),
  };
}

/** A yard as one line of text, without its answer. */
export const spell = (y: Yard) => `${y.tricks || '-'} ${y.cols} ${y.floor} ${y.pieces}`;

export const WAYS = 'urdl';
export const spellWay = (way: readonly number[]) => way.map((d) => WAYS[d]).join('');
export const readWay = (s: string) => {
  if (!/^[urdl]*$/.test(s)) throw new Error('An answer is spelled with u, r, d, and l');
  return [...s].map((c) => WAYS.indexOf(c));
};

export function readYard(text: string): Yard {
  const m = /^([a-z-]+) (\d) (\S+) (\S+)$/.exec(text.trim());
  if (!m) throw new Error('A yard reads like "i 4 .~~o.....#.. @0b1=rr"');
  const yard = { tricks: m[1] === '-' ? '' : m[1], cols: +m[2], floor: m[3], pieces: m[4] };
  // Stored in one spelling, so its answer can be found again.
  return write(room(yard));
}

export function parse(text: string): { yard: Yard; way: number[] } {
  const [y, w = ''] = text.trim().split('=');
  return { yard: readYard(y), way: readWay(w) };
}

const rooms = new Map<string, Room>();
const ends = (floor: number[]) => floor.filter((f) => f === PORTAL).length;

export function room(y: Yard): Room {
  const id = `${y.tricks} ${y.cols} ${y.floor} ${y.pieces}`;
  let r = rooms.get(id);
  if (r) return r;
  const bad = (why: string): never => {
    throw new Error(why);
  };
  const cols = y.cols;
  const rows = y.floor.length / cols;
  if (cols < 3 || !Number.isInteger(rows) || rows < 3 || y.floor.length > CELL_CODES.length)
    bad('That yard has an odd size');
  const floor = [...y.floor].map((c) => FLOORS.indexOf(c));
  if (floor.includes(-1)) bad('Unknown floor');
  const kinds: number[] = [];
  const start: number[] = [];
  if (y.pieces.length % 2) bad('Pieces come in pairs of letters');
  for (let i = 0; i < y.pieces.length; i += 2) {
    const k = PIECES.indexOf(y.pieces[i]);
    const c = CELL_CODES.indexOf(y.pieces[i + 1]);
    if (k < 0 || c < 0 || c >= floor.length || start.includes(c)) bad('A piece is misplaced');
    if (floor[c] !== FLOOR && floor[c] !== TARGET && floor[c] !== ICE)
      bad('Pieces start on plain floor, a target, or ice');
    if (k === WALKER && kinds.some((x) => x !== WALKER)) bad('Walkers come first');
    kinds.push(k);
    start.push(c);
  }
  const tricks = new Set<Trick>();
  for (const c of y.tricks) {
    const t = ALL_TRICKS.find((t) => TRICKS[t] === c);
    if (!t) bad('Unknown trick');
    tricks.add(t!);
  }
  r = build(cols, floor, kinds, start, tricks);
  if (!r.walkers || r.walkers > 2) bad('A yard needs one or two walkers');
  if (kinds.length > 8) bad('A yard holds at most 8 pieces');
  if (ends(floor) !== 0 && ends(floor) !== 2) bad('Portals come in pairs');
  if (!r.targets.length || r.targets.length > kinds.length - r.walkers)
    bad('A yard needs a target and enough blocks to cover them');
  if (rooms.size > 50) rooms.clear();
  rooms.set(id, r);
  return r;
}

export function build(
  cols: number,
  floor: number[],
  kinds: number[],
  start: number[],
  tricks: Set<Trick>,
): Room {
  const size = floor.length;
  const rows = size / cols;
  const g = grid(rows, cols);
  const next = new Int16Array(size * 4);
  for (let c = 0; c < size; c++) for (let d = 0; d < 4; d++) next[c * 4 + d] = g.step(c, ORTHO[d]);
  const portal = new Int16Array(size).fill(-1);
  const ends = g.cells.filter((c) => floor[c] === PORTAL);
  if (ends.length === 2) {
    portal[ends[0]] = ends[1];
    portal[ends[1]] = ends[0];
  }
  const of = (k: number) => kinds.flatMap((x, i) => (x === k ? [i] : []));
  return {
    rows,
    cols,
    size,
    floor,
    next,
    kinds,
    start,
    walkers: of(WALKER).length,
    targets: g.cells.filter((c) => floor[c] === TARGET),
    portal,
    plates: g.cells.filter((c) => floor[c] === PLATE),
    tricks,
    plow: tricks.has('plow'),
    glue: kinds.includes(GLUE),
    twins: of(TWIN),
    seesaws: of(SEESAW),
    puppets: of(PUPPET),
    fans: g.cells.filter((c) => floor[c] >= FAN && floor[c] < FAN + 4),
    magnets: of(MAGNET),
    shies: of(SHY),
  };
}

export const begin = (r: Room): Pos => ({ at: r.start.slice(), floor: r.floor, keys: 0, lever: 0 });

/** What happened in one move, for the view and the generator. */
export interface Trace {
  /** Cells each piece passed through. */
  paths: number[][];
  /** [trick, piece] */
  used: [Trick, number][];
  pushed: boolean;
}

export const trace = (p: Pos): Trace => ({
  paths: p.at.map((c) => [c]),
  used: [],
  pushed: false,
});

export function gatesOpen(r: Room, p: Pos, except = -1): boolean {
  for (const c of r.plates) {
    const i = p.at.indexOf(c);
    if (i >= 0 && i !== except) return true;
  }
  return false;
}

// Scratch for one move at a time.
let R: Room;
let P: Pos;
let occ = new Int8Array(128);
let T: Trace | null = null;
let copied = false;
let moved = 0;

const use = (t: Trick, i: number) => {
  if (T) T.used.push([t, i]);
};
const setFloor = (c: number, f: number) => {
  if (!copied) {
    P.floor = P.floor.slice();
    copied = true;
  }
  P.floor[c] = f;
};

/** Whether piece i may enter cell c, ignoring other pieces. */
function open(i: number, c: number): boolean {
  if (c < 0) return false;
  const k = R.kinds[i];
  const f = P.floor[c];
  if (f <= ICE) return f !== WALL;
  if (f >= FAN && f < FAN + 4) return false;
  const walker = k === WALKER;
  switch (f) {
    case PIT:
      return !walker;
    case GATE:
      return gatesOpen(R, P, i);
    case DOOR:
      return P.lever === 1;
    case LOCK:
      return walker && P.keys > 0;
    case CHUTE:
      return !walker;
  }
  return true;
}
const free = (i: number, c: number) => open(i, c) && occ[c] < 0;

function place(i: number, c: number) {
  const from = P.at[i];
  if (from >= 0) {
    occ[from] = -1;
    if (P.floor[from] === CRACK) {
      setFloor(from, PIT);
      use('crack', i);
    }
  }
  P.at[i] = c;
  if (c >= 0) occ[c] = i;
  moved |= 1 << i;
  if (T && c >= 0) T.paths[i].push(c);
}

function burst(i: number) {
  const c = P.at[i];
  place(i, -1);
  use('bomb', i);
  for (let d = 0; d < 4; d++) {
    const n = R.next[c * 4 + d];
    if (n >= 0 && P.floor[n] === WALL) setFloor(n, FLOOR);
  }
}

/** Settles piece i on the cell it just reached heading d. */
function arrive(i: number, d: number) {
  const k = R.kinds[i];
  for (let n = 0; n < 48; n++) {
    let c = P.at[i];
    let f = P.floor[c];
    if (f > TARGET) {
      if (f === PIT) {
        place(i, -1);
        setFloor(c, FILLED);
        use('pit', i);
        return;
      }
      if (f === PORTAL) {
        const o = R.portal[c];
        if (o >= 0 && occ[o] < 0) {
          place(i, o);
          use('portal', i);
          c = o;
          f = FLOOR;
        }
      } else if (f === KEY) {
        if (k === WALKER) {
          setFloor(c, FLOOR);
          P.keys++;
          use('key', i);
        }
      } else if (f === LOCK) {
        setFloor(c, FLOOR);
        P.keys--;
        use('key', i);
      } else if (f === LEVER) {
        P.lever ^= 1;
        use('lever', i);
      } else if (T) {
        if (f === GATE) use('plate', i);
        else if (f === DOOR) use('lever', i);
        else if (f === CHUTE) use('chute', i);
      }
    }
    if (f === SPRING) {
      const mid = R.next[c * 4 + d];
      const to = mid < 0 ? -1 : R.next[mid * 4 + d];
      if (!free(i, to)) return;
      use('spring', i);
      place(i, to);
      continue;
    }
    let go = false;
    let why: Trick = 'ice';
    if (f >= BELT && f < BELT + 4) {
      d = f - BELT;
      go = true;
      why = 'belt';
    } else if (f === SPINNER) {
      d = (d + 1) & 3;
      go = true;
      why = 'spinner';
    } else if (k === ROLLER) {
      go = true;
      why = 'roller';
    } else if (f === ICE) go = true;
    if (!go) return;
    const to = R.next[c * 4 + d];
    if (!free(i, to)) {
      if (k === BOMB && to >= 0 && P.floor[to] === WALL) {
        use(why, i);
        burst(i);
      }
      return;
    }
    use(why, i);
    place(i, to);
  }
}

function shift(i: number, d: number): boolean {
  const to = R.next[P.at[i] * 4 + d];
  if (!free(i, to)) return false;
  place(i, to);
  arrive(i, d);
  return true;
}

/** Moves a block by hand, with its partner. */
function haul(i: number, d: number): boolean {
  const k = R.kinds[i];
  if (k === HOPPER) {
    const mid = R.next[P.at[i] * 4 + d];
    const to = mid < 0 ? -1 : R.next[mid * 4 + d];
    if (!free(i, to)) return false;
    use('hopper', i);
    place(i, to);
    arrive(i, d);
    return true;
  }
  const pair = k === TWIN ? R.twins : k === SEESAW ? R.seesaws : null;
  if (pair?.length !== 2) return shift(i, d);
  const j = pair[0] === i ? pair[1] : pair[0];
  const e = k === TWIN ? d : (d + 2) & 3;
  const why: Trick = k === TWIN ? 'twins' : 'seesaw';
  const to = R.next[P.at[i] * 4 + d];
  if (k === TWIN && P.at[j] >= 0 && P.at[j] === to) {
    if (!shift(j, e)) return false;
    use(why, j);
    shift(i, d);
    return true;
  }
  if (!shift(i, d)) return false;
  if (P.at[j] >= 0 && shift(j, e)) use(why, j);
  return true;
}

function walk(w: number, d: number): boolean {
  const from = P.at[w];
  const to = R.next[from * 4 + d];
  if (to < 0) return false;
  const b = occ[to];
  if (b >= 0) {
    if (b < R.walkers) return false;
    const k = R.kinds[b];
    if (k === SWAP) {
      if (!open(w, to) || !open(b, from)) return false;
      occ[from] = b;
      occ[to] = w;
      P.at[w] = to;
      P.at[b] = from;
      moved |= (1 << w) | (1 << b);
      if (T) {
        T.paths[w].push(to);
        T.paths[b].push(from);
        T.pushed = true;
        use('swap', b);
      }
      arrive(b, (d + 2) & 3);
      arrive(w, d);
      return true;
    }
    // The row of blocks to push.
    let last = b;
    let len = 1;
    let beyond = R.next[to * 4 + d];
    if (R.plow) {
      while (beyond >= 0 && occ[beyond] >= R.walkers) {
        last = occ[beyond];
        beyond = R.next[beyond * 4 + d];
        len++;
      }
    }
    let blew = false;
    if (R.kinds[last] === BOMB && beyond >= 0 && P.floor[beyond] === WALL) {
      burst(last);
      if (T) T.pushed = true;
      if (len === 1) return true;
      len--;
      blew = true;
    }
    if (!open(w, to) && P.floor[to] !== GATE && P.floor[to] !== CHUTE) return blew;
    if (len === 1) {
      if (!haul(b, d)) return blew;
    } else {
      const row: number[] = [];
      let c = to;
      for (let n = 0; n < len; n++) {
        row.push(occ[c]);
        c = R.next[c * 4 + d];
      }
      if (!haul(row[len - 1], d)) return blew;
      for (let n = len - 2; n >= 0; n--) if (P.at[row[n]] >= 0) haul(row[n], d);
      use('plow', b);
    }
    if (T) T.pushed = true;
    if (!free(w, to)) return true;
  } else if (!open(w, to)) return false;

  place(w, to);
  arrive(w, d);
  if (R.glue) {
    const back = R.next[from * 4 + ((d + 2) & 3)];
    const g = back < 0 ? -1 : occ[back];
    if (g >= 0 && R.kinds[g] === GLUE && shift(g, d)) {
      use('glue', g);
      if (T) T.pushed = true;
    }
  }
  return true;
}

/** The first piece seen from c heading d. */
function sight(c: number, d: number): number {
  for (let n = R.next[c * 4 + d]; n >= 0; n = R.next[n * 4 + d]) {
    if (occ[n] >= 0) return occ[n];
    const f = P.floor[n];
    if (f === WALL || f === LOCK || (f >= FAN && f < FAN + 4)) return -1;
    if (f === GATE && !gatesOpen(R, P)) return -1;
    if (f === DOOR && !P.lever) return -1;
  }
  return -1;
}

function blow() {
  for (const f of R.fans) {
    const d = R.floor[f] - FAN;
    const o = sight(f, d);
    if (o < R.walkers) continue;
    let blown = false;
    for (let n = 0; n < 10; n++) {
      if (P.at[o] < 0 || sight(f, d) !== o || !shift(o, d)) break;
      blown = true;
    }
    if (blown) use('fan', o);
  }
}

function react(d0: number) {
  for (const u of R.puppets) {
    if (P.at[u] < 0 || moved & (1 << u)) continue;
    if (shift(u, d0)) use('puppet', u);
  }
  for (const s of R.shies) {
    const c = P.at[s];
    if (c < 0 || moved & (1 << s)) continue;
    for (let d = 0; d < 4; d++) {
      const o = sight(c, d);
      if (o >= 0 && o < R.walkers) {
        if (shift(s, (d + 2) & 3)) use('shy', s);
        break;
      }
    }
  }
  for (const m of R.magnets) {
    for (let d = 0; d < 4; d++) {
      const c = P.at[m];
      if (c < 0) break;
      const o = sight(c, d);
      if (o < R.walkers) continue;
      const back = (d + 2) & 3;
      let pulled = false;
      for (let n = 0; n < 10; n++) {
        const at = P.at[o];
        if (at < 0 || P.at[m] < 0) break;
        if (R.next[at * 4 + back] === P.at[m] || sight(P.at[m], d) !== o) break;
        if (!shift(o, back)) break;
        pulled = true;
      }
      if (pulled) use('magnet', o);
    }
  }
  if (R.fans.length) blow();
}

function load(r: Room, p: Pos, t: Trace | null) {
  R = r;
  P = { at: p.at.slice(), floor: p.floor, keys: p.keys, lever: p.lever };
  T = t;
  copied = false;
  moved = 0;
  if (occ.length < r.size) occ = new Int8Array(r.size);
  occ.fill(-1, 0, r.size);
  for (let i = 0; i < P.at.length; i++) if (P.at[i] >= 0) occ[P.at[i]] = i;
}

/** Whether fans and magnets would leave every block where it is. */
export function still(r: Room, p: Pos): boolean {
  load(r, p, null);
  for (const i of [...r.puppets, ...r.shies]) moved |= 1 << i;
  react(0);
  return P.at.every((c, i) => c === p.at[i]);
}

/** The position after moving every walker toward d, or null when nothing moves. */
export function step(r: Room, p: Pos, d: number, t: Trace | null = null): Pos | null {
  load(r, p, t);
  let any: boolean;
  if (r.walkers === 1) any = walk(0, d);
  else {
    // The walker in front goes first.
    const a = P.at[0];
    const b = P.at[1];
    const ahead =
      d === 0
        ? a < b
        : d === 2
          ? a > b
          : d === 1
            ? a % r.cols > b % r.cols
            : a % r.cols < b % r.cols;
    const one = walk(ahead ? 0 : 1, d);
    const two = walk(ahead ? 1 : 0, d);
    any = one || two;
    if (two) use('echo', 1);
  }
  if (!any) return null;
  if (r.shies.length || r.magnets.length || r.puppets.length || r.fans.length) react(d);
  return P;
}

export function covered(r: Room, p: Pos): number {
  let n = 0;
  for (const c of r.targets) if (p.at.indexOf(c) >= r.walkers) n++;
  return n;
}
export const won = (r: Room, p: Pos) => r.targets.length > 0 && covered(r, p) === r.targets.length;

export function alive(r: Room, p: Pos): number {
  let n = 0;
  for (let i = r.walkers; i < p.at.length; i++) if (p.at[i] >= 0) n++;
  return n;
}

/** The same text for positions that play alike. */
export function keyOf(r: Room, p: Pos, walker = -1): string {
  const n = p.at.length;
  let s = '';
  // Pieces of one kind are interchangeable, so they are listed in cell order.
  for (let i = 0; i < n; ) {
    let j = i + 1;
    while (j < n && r.kinds[j] === r.kinds[i]) j++;
    if (j === i + 1) s += String.fromCharCode(48 + (i === 0 && walker >= 0 ? walker : p.at[i]));
    else {
      const g = p.at.slice(i, j).sort((a, b) => a - b);
      for (const c of g) s += String.fromCharCode(48 + c);
    }
    i = j;
  }
  s += String.fromCharCode(48 + p.keys * 2 + p.lever);
  if (p.floor !== r.floor)
    for (let c = 0; c < r.size; c++)
      if (p.floor[c] !== r.floor[c]) s += String.fromCharCode(256 + c);
  return s;
}

export interface Found {
  way: number[] | null;
  cut: boolean;
  nodes: number;
}

/** The shortest way to win from `from`, looking at no more than `limit` positions. */
export function solve(r: Room, from: Pos = begin(r), limit = 20000): Found {
  if (won(r, from)) return { way: [], cut: false, nodes: 0 };
  const seen = new Set([keyOf(r, from)]);
  const list: Pos[] = [from];
  const prev: number[] = [-1];
  const how: number[] = [0];
  for (let h = 0; h < list.length; h++) {
    const p = list[h];
    for (let d = 0; d < 4; d++) {
      const q = step(r, p, d);
      if (!q) continue;
      const k = keyOf(r, q);
      if (seen.has(k)) continue;
      seen.add(k);
      if (won(r, q)) {
        const way = [d];
        for (let i = h; i > 0; i = prev[i]) way.push(how[i]);
        return { way: way.reverse(), cut: false, nodes: seen.size };
      }
      if (alive(r, q) < r.targets.length) continue;
      if (list.length >= limit) return { way: null, cut: true, nodes: seen.size };
      list.push(q);
      prev.push(h);
      how.push(d);
    }
  }
  return { way: null, cut: false, nodes: seen.size };
}

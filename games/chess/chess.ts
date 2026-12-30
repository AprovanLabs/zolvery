// Chess rules and move generation on a 0x88 board. Square a1 is 0, h1 is 7,
// a2 is 16, and h8 is 119. Everything here is plain integer arithmetic, so it
// runs the same in the sandbox and in the browser.

import { grid } from 'zolvery';

export const WHITE = 0;
export const BLACK = 1;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The same board as the view draws it, a8 first. */
export const BOARD = grid(8);
export const cellOf = (sq: number) => BOARD.at(7 - (sq >> 4), sq & 7);
export const squareOf = (cell: number) => (7 - BOARD.row(cell)) * 16 + BOARD.col(cell);
const square = (file: number, rank: number) => rank * 16 + file;
const squareName = (sq: number) => BOARD.name(cellOf(sq));
const squareAt = (name: string) => squareOf(BOARD.parse(name));

// A move packs from, to, the promotion kind, and one flag into an integer.
const DOUBLE = 1;
export const PASSANT = 2;
const CASTLE = 3;
export const fromOf = (m: number) => m & 127;
export const toOf = (m: number) => (m >> 7) & 127;
export const promoOf = (m: number) => (m >> 14) & 7;
export const flagOf = (m: number) => m >> 17;
const pack = (from: number, to: number, promo = 0, flag = 0) =>
  from | (to << 7) | (promo << 14) | (flag << 17);

const LETTERS = ' pnbrqk';
/** A move as text, such as `e2e4` or `e7e8q`. */
export const moveName = (m: number) =>
  squareName(m & 127) + squareName((m >> 7) & 127) + ((m >> 14) & 7 ? LETTERS[(m >> 14) & 7] : '');

const KNIGHT_STEPS = [33, 31, 18, 14, -33, -31, -18, -14];
const DIAGONALS = [17, 15, -17, -15];
const STRAIGHTS = [16, 1, -16, -1];
const ALL = [16, 1, -16, -1, 17, 15, -17, -15];
const STEPS: number[][] = [[], [], KNIGHT_STEPS, DIAGONALS, STRAIGHTS, ALL, ALL];

// For each offset between two squares, shifted by 119: the step along the
// line joining them, and which kinds of piece could travel it.
const LINE: number[] = [];
const REACH: number[] = [];
for (let i = 0; i < 240; i++) {
  LINE.push(0);
  REACH.push(0);
}
for (const d of KNIGHT_STEPS) REACH[d + 119] = 1 << KNIGHT;
for (let i = 0; i < 8; i++) {
  const d = ALL[i];
  for (let n = 1; n < 8; n++) {
    LINE[d * n + 119] = d;
    REACH[d * n + 119] = (1 << QUEEN) | (1 << (i < 4 ? ROOK : BISHOP)) | (n === 1 ? 1 << KING : 0);
  }
}

// Castling rights: 1 white short, 2 white long, 4 black short, 8 black long.
const KEEP: number[] = [];
for (let i = 0; i < 128; i++) KEEP.push(15);
KEEP[0] = 13;
KEEP[4] = 12;
KEEP[7] = 14;
KEEP[112] = 7;
KEEP[116] = 3;
KEEP[119] = 11;

// Evaluation, in hundredths of a pawn, kept up to date as moves are made.
export const VALUE = [0, 100, 320, 330, 500, 900, 0];
const PHASE = [0, 0, 1, 1, 2, 4, 0];
export const FULL_PHASE = 24;

/** Distance of a square from the middle of the board, 0 to 6. */
export function edge(sq: number) {
  const f = sq & 7;
  const r = sq >> 4;
  return (f < 4 ? 3 - f : f - 4) + (r < 4 ? 3 - r : r - 4);
}

const PAWN_MID = [0, 0, 2, 8, 16, 28, 50, 0];
const PAWN_END = [0, 0, 4, 12, 26, 48, 85, 0];

function place(kind: number, sq: number, end: boolean) {
  const f = sq & 7;
  const r = sq >> 4;
  const e = edge(sq);
  const middle = f === 3 || f === 4;
  switch (kind) {
    case PAWN:
      if (end) return PAWN_END[r];
      if (middle) return r === 1 ? -12 : r <= 4 ? 10 + (r - 2) * 8 : PAWN_MID[r];
      if (f === 2 || f === 5) return r === 3 ? 10 : r > 3 ? PAWN_MID[r] - 4 : 0;
      return r > 3 ? PAWN_MID[r] - 8 : r === 3 ? -6 : 0;
    case KNIGHT:
      return 18 - e * 9 - (r === 0 && !end ? 10 : 0);
    case BISHOP:
      return 10 - e * 4 - (r === 0 && !end ? 10 : 0) + (e >= 5 ? -6 : 0);
    case ROOK:
      return (r === 6 ? 18 : 0) + (!end && middle ? 8 : 0) + (!end && r === 0 && f === 2 ? 5 : 0);
    case QUEEN:
      return 6 - e * 3 - (!end && r > 2 && r < 6 ? 8 : 0);
    default:
      if (end) return 24 - e * 10;
      if (r > 1) return -40 - r * 10;
      if (r === 1) return -18;
      return f === 6 || f === 1 ? 24 : f === 7 || f === 2 ? 14 : f === 0 ? 10 : 0;
  }
}

// Tables indexed by piece * 128 + square, signed from white's side.
const MID: number[] = [];
const END: number[] = [];
const HASH: number[] = [];
const HASH2: number[] = [];
let seed = 0x2545f491;
function noise() {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed | 0;
}
for (let p = 0; p < 16; p++) {
  const kind = p & 7;
  const sign = p & 8 ? -1 : 1;
  for (let sq = 0; sq < 128; sq++) {
    const live = kind >= PAWN && kind <= KING && !(sq & 0x88);
    const at = p & 8 ? sq ^ 0x70 : sq;
    MID.push(live ? sign * (VALUE[kind] + place(kind, at, false)) : 0);
    END.push(live ? sign * (VALUE[kind] + place(kind, at, true)) : 0);
    HASH.push(live ? noise() : 0);
    HASH2.push(live ? noise() : 0);
  }
}
const SIDE_HASH = noise();
const EXTRA: number[] = [];
for (let i = 0; i < 24; i++) EXTRA.push(noise());

interface Undo {
  move: number;
  taken: number;
  castle: number;
  ep: number;
  half: number;
  hash: number;
  hash2: number;
  mid: number;
  end: number;
  phase: number;
  slot: number;
}

/** A mutable position with make and unmake. */
export class Position {
  /** Each square holds a piece's kind, plus 8 for black, or 0 when empty. */
  board: number[] = [];
  side = WHITE;
  castle = 0;
  /** The square a pawn skipped on the last move, or -1. */
  ep = -1;
  /** Half-moves since the last capture or pawn move. */
  half = 0;
  full = 1;
  kings = [4, 116];
  /** Squares of each side's pieces, and each square's index in that list. */
  list: number[][] = [[], []];
  slot: number[] = [];
  hash = 0;
  hash2 = 0;
  mid = 0;
  end = 0;
  phase = 0;
  /** Count of each piece, indexed like `board` values. */
  count: number[] = [];
  stack: Undo[] = [];
  ply = 0;

  constructor(fen = START) {
    for (let i = 0; i < 128; i++) {
      this.board.push(0);
      this.slot.push(0);
    }
    for (let i = 0; i < 16; i++) this.count.push(0);
    const [rows, side, castle = '-', ep = '-', half = '0', full = '1'] = fen.trim().split(/\s+/);
    let r = 7;
    let f = 0;
    for (let i = 0; i < rows.length; i++) {
      const c = rows[i];
      if (c === '/') {
        r--;
        f = 0;
      } else if (c >= '1' && c <= '8') f += Number(c);
      else {
        const lower = c.toLowerCase();
        const kind = LETTERS.indexOf(lower);
        if (kind < 1 || f > 7 || r < 0) throw new Error('Invalid position');
        const p = kind | (c === lower ? 8 : 0);
        const sq = square(f++, r);
        this.put(p, sq);
        this.slot[sq] = this.list[p >> 3].push(sq) - 1;
        if (kind === KING) this.kings[p >> 3] = sq;
      }
    }
    if (side === 'b') {
      this.side = BLACK;
      this.hash ^= SIDE_HASH;
    }
    for (let i = 0; i < 4; i++) if (castle.includes('KQkq'[i])) this.castle |= 1 << i;
    this.ep = ep === '-' ? -1 : squareAt(ep);
    this.half = Number(half) || 0;
    this.full = Number(full) || 1;
  }

  private put(p: number, sq: number) {
    const k = (p << 7) | sq;
    this.board[sq] = p;
    this.hash ^= HASH[k];
    this.hash2 ^= HASH2[k];
    this.mid += MID[k];
    this.end += END[k];
    this.phase += PHASE[p & 7];
    this.count[p]++;
  }

  private lift(p: number, sq: number) {
    const k = (p << 7) | sq;
    this.board[sq] = 0;
    this.hash ^= HASH[k];
    this.hash2 ^= HASH2[k];
    this.mid -= MID[k];
    this.end -= END[k];
    this.phase -= PHASE[p & 7];
    this.count[p]--;
  }

  fen() {
    let out = '';
    for (let r = 7; r >= 0; r--) {
      let gap = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[r * 16 + f];
        if (!p) {
          gap++;
          continue;
        }
        if (gap) out += gap;
        gap = 0;
        out += p & 8 ? LETTERS[p & 7] : LETTERS[p].toUpperCase();
      }
      if (gap) out += gap;
      if (r) out += '/';
    }
    let castle = '';
    for (let i = 0; i < 4; i++) if (this.castle & (1 << i)) castle += 'KQkq'[i];
    const ep = this.ep < 0 ? '-' : squareName(this.ep);
    return `${out} ${this.side ? 'b' : 'w'} ${castle || '-'} ${ep} ${this.half} ${this.full}`;
  }

  /** Whether `by` attacks `sq`. */
  attacked(sq: number, by: number) {
    const b = this.board;
    const list = this.list[by];
    const fwd = by ? -16 : 16;
    for (let i = 0; i < list.length; i++) {
      const from = list[i];
      const kind = b[from] & 7;
      const d = sq - from;
      if (kind === PAWN) {
        if (d === fwd - 1 || d === fwd + 1) return true;
        continue;
      }
      if (!(REACH[d + 119] & (1 << kind))) continue;
      if (kind === KNIGHT || kind === KING) return true;
      const step = LINE[d + 119];
      let t = from + step;
      while (t !== sq && !b[t]) t += step;
      if (t === sq) return true;
    }
    return false;
  }

  inCheck() {
    return this.attacked(this.kings[this.side], this.side ^ 1);
  }

  /** Whether the move just made left its mover's king safe. */
  safe() {
    return !this.attacked(this.kings[this.side ^ 1], this.side);
  }

  /** Moves that follow piece movement but may leave the king in check. */
  generate(capturesOnly = false): number[] {
    const out: number[] = [];
    const b = this.board;
    const side = this.side;
    const c = side << 3;
    const fwd = side ? -16 : 16;
    const home = side ? 6 : 1;
    const last = side ? 0 : 7;
    const list = this.list[side];
    for (let n = 0; n < list.length; n++) {
      const sq = list[n];
      const kind = b[sq] & 7;
      if (kind === PAWN) {
        const r = sq >> 4;
        const to = sq + fwd;
        const top = to >> 4 === last;
        if (!b[to] && (top || !capturesOnly)) {
          if (top) {
            out.push(pack(sq, to, QUEEN));
            if (!capturesOnly)
              out.push(pack(sq, to, KNIGHT), pack(sq, to, ROOK), pack(sq, to, BISHOP));
          } else {
            out.push(sq | (to << 7));
            if (r === home && !b[to + fwd]) out.push(pack(sq, to + fwd, 0, DOUBLE));
          }
        }
        for (let d = -1; d <= 1; d += 2) {
          const t = to + d;
          if (t & 0x88) continue;
          const q = b[t];
          if (q && (q & 8) !== c) {
            if (top) {
              out.push(pack(sq, t, QUEEN));
              if (!capturesOnly)
                out.push(pack(sq, t, KNIGHT), pack(sq, t, ROOK), pack(sq, t, BISHOP));
            } else out.push(sq | (t << 7));
          } else if (t === this.ep) out.push(pack(sq, t, 0, PASSANT));
        }
      } else {
        const steps = STEPS[kind];
        const slide = kind !== KNIGHT && kind !== KING;
        if (capturesOnly && !slide) {
          for (let i = 0; i < 8; i++) {
            const t = sq + steps[i];
            if (!(t & 0x88) && b[t] && (b[t] & 8) !== c) out.push(sq | (t << 7));
          }
          continue;
        }
        for (let i = 0; i < steps.length; i++) {
          const d = steps[i];
          let t = sq + d;
          while (!(t & 0x88)) {
            const q = b[t];
            if (q) {
              if ((q & 8) !== c) out.push(sq | (t << 7));
              break;
            }
            if (!capturesOnly) out.push(sq | (t << 7));
            if (!slide) break;
            t += d;
          }
        }
      }
    }
    if (!capturesOnly && this.castle) {
      const k = side ? 116 : 4;
      const rights = this.castle >> (side * 2);
      const them = side ^ 1;
      if (
        rights & 1 &&
        b[k + 3] === (c | ROOK) &&
        !b[k + 1] &&
        !b[k + 2] &&
        !this.attacked(k, them) &&
        !this.attacked(k + 1, them) &&
        !this.attacked(k + 2, them)
      )
        out.push(pack(k, k + 2, 0, CASTLE));
      if (
        rights & 2 &&
        b[k - 4] === (c | ROOK) &&
        !b[k - 1] &&
        !b[k - 2] &&
        !b[k - 3] &&
        !this.attacked(k, them) &&
        !this.attacked(k - 1, them) &&
        !this.attacked(k - 2, them)
      )
        out.push(pack(k, k - 2, 0, CASTLE));
    }
    return out;
  }

  make(m: number) {
    const b = this.board;
    const from = m & 127;
    const to = (m >> 7) & 127;
    const promo = (m >> 14) & 7;
    const flag = m >> 17;
    const p = b[from];
    const side = this.side;
    const at = flag === PASSANT ? to + (side ? 16 : -16) : to;
    const taken = b[at];
    let u = this.stack[this.ply];
    if (!u) {
      u = {
        move: 0,
        taken: 0,
        castle: 0,
        ep: 0,
        half: 0,
        hash: 0,
        hash2: 0,
        mid: 0,
        end: 0,
        phase: 0,
        slot: 0,
      };
      this.stack.push(u);
    }
    this.ply++;
    u.move = m;
    u.taken = taken;
    u.castle = this.castle;
    u.ep = this.ep;
    u.half = this.half;
    u.hash = this.hash;
    u.hash2 = this.hash2;
    u.mid = this.mid;
    u.end = this.end;
    u.phase = this.phase;

    const slot = this.slot;
    const mine = this.list[side];
    if (taken) {
      this.lift(taken, at);
      const theirs = this.list[side ^ 1];
      const i = slot[at];
      const end = theirs.pop()!;
      if (i < theirs.length) {
        theirs[i] = end;
        slot[end] = i;
      }
      u.slot = i;
    }
    this.lift(p, from);
    this.put(promo ? promo | (side << 3) : p, to);
    slot[to] = slot[from];
    mine[slot[to]] = to;
    if ((p & 7) === KING) {
      this.kings[side] = to;
      if (flag === CASTLE) {
        const rook = ROOK | (side << 3);
        const was = to > from ? from + 3 : from - 4;
        const now = to > from ? from + 1 : from - 1;
        this.lift(rook, was);
        this.put(rook, now);
        slot[now] = slot[was];
        mine[slot[now]] = now;
      }
    }
    this.castle &= KEEP[from] & KEEP[to];
    this.ep = flag === DOUBLE ? (from + to) >> 1 : -1;
    this.half = taken || (p & 7) === PAWN ? 0 : this.half + 1;
    if (side) this.full++;
    this.side = side ^ 1;
    this.hash ^= SIDE_HASH;
  }

  unmake() {
    const u = this.stack[--this.ply];
    const b = this.board;
    const m = u.move;
    const from = m & 127;
    const to = (m >> 7) & 127;
    const promo = (m >> 14) & 7;
    const flag = m >> 17;
    const side = this.side ^ 1;
    this.side = side;
    if (side) this.full--;
    const c = side << 3;
    let p = b[to];
    if (promo) {
      this.count[p]--;
      p = PAWN | c;
      this.count[p]++;
    }
    const slot = this.slot;
    const mine = this.list[side];
    b[from] = p;
    b[to] = 0;
    slot[from] = slot[to];
    mine[slot[from]] = from;
    if (u.taken) {
      const at = flag === PASSANT ? to + (side ? 16 : -16) : to;
      b[at] = u.taken;
      this.count[u.taken]++;
      const theirs = this.list[side ^ 1];
      const i = u.slot;
      if (i < theirs.length) {
        const moved = theirs[i];
        slot[moved] = theirs.length;
        theirs.push(moved);
        theirs[i] = at;
      } else theirs.push(at);
      slot[at] = i;
    }
    if ((p & 7) === KING) {
      this.kings[side] = from;
      if (flag === CASTLE) {
        const was = to > from ? from + 3 : from - 4;
        const now = to > from ? from + 1 : from - 1;
        b[now] = 0;
        b[was] = ROOK | c;
        slot[was] = slot[now];
        mine[slot[was]] = was;
      }
    }
    this.castle = u.castle;
    this.ep = u.ep;
    this.half = u.half;
    this.hash = u.hash;
    this.hash2 = u.hash2;
    this.mid = u.mid;
    this.end = u.end;
    this.phase = u.phase;
  }

  /** Passes the turn. Only the search uses this. */
  pass() {
    this.side ^= 1;
    this.hash ^= SIDE_HASH;
  }

  legal(): number[] {
    const all = this.generate();
    const out: number[] = [];
    for (let i = 0; i < all.length; i++) {
      this.make(all[i]);
      if (this.safe()) out.push(all[i]);
      this.unmake();
    }
    return out;
  }

  find(name: string) {
    for (const m of this.legal()) if (moveName(m) === name) return m;
    return 0;
  }

  /** A key for spotting repeated positions inside one search. */
  key() {
    return (this.hash ^ EXTRA[this.castle] ^ (this.ep < 0 ? 0 : EXTRA[16 + (this.ep & 7)])) | 0;
  }

  /** The exact identity of a position under the repetition rule. */
  identity() {
    const [rows, side, castle] = this.fen().split(' ');
    let ep = '-';
    if (this.ep >= 0) {
      const target = squareName(this.ep);
      for (const m of this.generate(true)) {
        if (m >> 17 !== PASSANT) continue;
        this.make(m);
        if (this.safe()) ep = target;
        this.unmake();
      }
    }
    return `${rows} ${side} ${castle} ${ep}`;
  }

  /** True when neither side has the material to checkmate. */
  bare() {
    const n = this.count;
    if (n[1] || n[9] || n[4] || n[12] || n[5] || n[13]) return false;
    const knights = n[2] + n[10];
    const bishops = n[3] + n[11];
    if (knights + bishops <= 1) return true;
    if (knights) return false;
    // Only bishops left: dead when they all stand on one color.
    let colors = 0;
    for (const list of this.list)
      for (const sq of list)
        if ((this.board[sq] & 7) === BISHOP) colors |= 1 << (((sq >> 4) + sq) & 1);
    return colors !== 3;
  }

  /** Whether `side` has anything besides pawns and its king. */
  hasPieces(side: number) {
    const c = side << 3;
    const n = this.count;
    return n[c | 2] + n[c | 3] + n[c | 4] + n[c | 5] > 0;
  }
}

/** Counts the leaf positions `depth` moves ahead. */
export function perft(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  const moves = pos.generate();
  let total = 0;
  for (let i = 0; i < moves.length; i++) {
    pos.make(moves[i]);
    if (pos.safe()) total += depth === 1 ? 1 : perft(pos, depth - 1);
    pos.unmake();
  }
  return total;
}

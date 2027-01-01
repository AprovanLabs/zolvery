// Chess rules and move generation on a 0x88 board, where a1 is 0 and a2 is 16.
// The generator is a copy of the one in games/chess, which keeps its own so
// that its rules digest stays the same. See docs/decisions/2027-01-01-shared-chess.md.

/** The opening position of chess as a FEN. */
export const CHESS_START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** A kind of chess piece. */
export type ChessKind = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king';
/** What a pawn may become. */
export type ChessPromotion = 'queen' | 'rook' | 'bishop' | 'knight';

/** A chess piece and whose it is. */
export interface ChessMan {
  kind: ChessKind;
  /** 0 for white, 1 for black. */
  side: number;
}

/** One legal chess move. Cells count along the rows of an 8 by 8 grid, a8 first. */
export interface ChessMove {
  /** From and to, with a letter for a promotion: `e2e4`, `e7e8q`. */
  name: string;
  from: number;
  to: number;
  /** The piece that moves. */
  kind: ChessKind;
  /** Whether it captures. */
  takes: boolean;
  /** Whether it castles. */
  castle: boolean;
  promote?: ChessPromotion;
}

const WHITE = 0;
const BLACK = 1;
const PAWN = 1;
const KNIGHT = 2;
const BISHOP = 3;
const ROOK = 4;
const QUEEN = 5;
const KING = 6;
const KINDS: ChessKind[] = ['pawn', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const FILES = 'abcdefgh';

const cellOf = (sq: number) => (7 - (sq >> 4)) * 8 + (sq & 7);
const squareOf = (cell: number) => (7 - (cell >> 3)) * 16 + (cell & 7);
const square = (file: number, rank: number) => rank * 16 + file;
const squareName = (sq: number) => FILES[sq & 7] + ((sq >> 4) + 1);
const squareAt = (name: string) => square(FILES.indexOf(name[0]), Number(name[1]) - 1);

// A move packs from, to, the promotion kind, and one flag into an integer.
const DOUBLE = 1;
const PASSANT = 2;
const CASTLE = 3;
const pack = (from: number, to: number, promo = 0, flag = 0) =>
  from | (to << 7) | (promo << 14) | (flag << 17);

const LETTERS = ' pnbrqk';
const moveName = (m: number) =>
  squareName(m & 127) + squareName((m >> 7) & 127) + ((m >> 14) & 7 ? LETTERS[(m >> 14) & 7] : '');

const KNIGHT_STEPS = [33, 31, 18, 14, -33, -31, -18, -14];
const DIAGONALS = [17, 15, -17, -15];
const STRAIGHTS = [16, 1, -16, -1];
const ALL = [16, 1, -16, -1, 17, 15, -17, -15];
const STEPS: number[][] = [[], [], KNIGHT_STEPS, DIAGONALS, STRAIGHTS, ALL, ALL];

// Built inside a function, so that a view which doesn't use it leaves it out.
function tables() {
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
      REACH[d * n + 119] =
        (1 << QUEEN) | (1 << (i < 4 ? ROOK : BISHOP)) | (n === 1 ? 1 << KING : 0);
    }
  }
  const KEEP: number[] = [];
  for (let i = 0; i < 128; i++) KEEP.push(15);
  KEEP[0] = 13;
  KEEP[4] = 12;
  KEEP[7] = 14;
  KEEP[112] = 7;
  KEEP[116] = 3;
  KEEP[119] = 11;

  const HASH: number[] = [];
  const HASH2: number[] = [];
  let seed = 0x2545f491;
  const noise = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed | 0;
  };
  for (let p = 0; p < 16; p++) {
    const kind = p & 7;
    for (let sq = 0; sq < 128; sq++) {
      const live = kind >= PAWN && kind <= KING && !(sq & 0x88);
      HASH.push(live ? noise() : 0);
      HASH2.push(live ? noise() : 0);
    }
  }
  return { LINE, REACH, KEEP, HASH, HASH2, SIDE_HASH: noise() };
}
const { LINE, REACH, KEEP, HASH, HASH2, SIDE_HASH } = tables();

/** The cell of a chess square named like `e4`, or -1. Cells count from a8. */
export function chessCell(name: string): number {
  return /^[a-h][1-8]$/.test(name) ? (8 - Number(name[1])) * 8 + FILES.indexOf(name[0]) : -1;
}

/** The name of a cell on a chessboard, such as `e4`. */
export const chessSquare = (cell: number): string => FILES[cell & 7] + (8 - (cell >> 3));

/**
 * A FEN tidied to its six fields, or null when it isn't a position that can
 * be played. Each side needs one king, pawns stay off the end ranks, and the
 * side that just moved can't be in check. Castling rights without their
 * pieces are dropped.
 */
export function readChessFen(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > 100) return null;
  const parts = text.trim().split(/\s+/);
  const [rows, side, castle = '-', ep = '-', half = '0', full = '1'] = parts;
  if (parts.length > 6 || (side !== 'w' && side !== 'b')) return null;
  if (!/^(-|K?Q?k?q?)$/.test(castle) || !/^(-|[a-h][36])$/.test(ep)) return null;
  if (!/^\d{1,3}$/.test(half) || !/^\d{1,4}$/.test(full)) return null;
  const ranks = rows.split('/');
  if (ranks.length !== 8) return null;
  let all = '';
  for (const rank of ranks) {
    if (!/^[pnbrqkPNBRQK1-8]{1,8}$/.test(rank)) return null;
    const row = rank.replace(/\d/g, (d) => '.'.repeat(Number(d)));
    if (row.length !== 8) return null;
    all += row;
  }
  const count = (c: string) => all.split(c).length - 1;
  if (count('K') !== 1 || count('k') !== 1 || count('P') > 8 || count('p') > 8) return null;
  if (/[pP]/.test(ranks[0] + ranks[7])) return null;
  if (all.replace(/[^A-Z]/g, '').length > 16 || all.replace(/[^a-z]/g, '').length > 16) {
    return null;
  }
  const keeps = (c: string, king: number, rook: number, k: string, r: string) =>
    castle.includes(c) && all[king] === k && all[rook] === r ? c : '';
  const rights =
    keeps('K', 60, 63, 'K', 'R') +
    keeps('Q', 60, 56, 'K', 'R') +
    keeps('k', 4, 7, 'k', 'r') +
    keeps('q', 4, 0, 'k', 'r');
  if (ep !== '-') {
    const at = chessCell(ep);
    const step = side === 'w' ? 8 : -8;
    if (ep[1] !== (side === 'w' ? '6' : '3')) return null;
    const behind = side === 'w' ? 'p' : 'P';
    if (all[at] !== '.' || all[at - step] !== '.' || all[at + step] !== behind) return null;
  }
  const pos = new Engine(
    `${rows} ${side} ${rights || '-'} ${ep} ${Number(half)} ${Math.max(1, Number(full))}`,
  );
  return pos.inCheck(pos.side ^ 1) ? null : pos.fen();
}

interface Undo {
  move: number;
  taken: number;
  castle: number;
  ep: number;
  half: number;
  hash: number;
  hash2: number;
  slot: number;
}

class Engine implements ChessPosition {
  /** Each 0x88 square (a1 is 0, a2 is 16) holds a piece's kind, plus 8 for black, or 0 when empty. */
  board: number[] = [];
  /** The side to move: 0 for white, 1 for black. */
  side = WHITE;
  /** Castling rights as bits: 1 white short, 2 white long, 4 black short, 8 black long. */
  castle = 0;
  /** The square a pawn skipped on the last move, or -1. */
  ep = -1;
  /** Half-moves since the last capture or pawn move. */
  half = 0;
  /** The number of the move being played. */
  full = 1;
  /** The 0x88 square of each king. */
  kings = [4, 116];
  /** Squares of each side's pieces, and each square's index in that list. */
  list: number[][] = [[], []];
  slot: number[] = [];
  /** A 32-bit hash of the pieces and the side to move. */
  hash = 0;
  hash2 = 0;
  /** Count of each piece, indexed like `board` values. */
  count: number[] = [];
  stack: Undo[] = [];
  ply = 0;

  /** Reads a FEN. Check text from outside with `readChessFen` first. */
  constructor(fen = CHESS_START) {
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
    this.count[p]++;
  }

  private lift(p: number, sq: number) {
    const k = (p << 7) | sq;
    this.board[sq] = 0;
    this.hash ^= HASH[k];
    this.hash2 ^= HASH2[k];
    this.count[p]--;
  }

  /** The position as a FEN. */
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

  /** Whether a side's king is attacked, by default the side to move. */
  inCheck(side = this.side) {
    return this.attacked(this.kings[side], side ^ 1);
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

  /** Plays a packed move. */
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

  /** Takes back the last packed move made. */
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
  }

  /** Legal moves, packed. */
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

  /** The packed legal move with this name, or 0. */
  find(name: string) {
    for (const m of this.legal()) if (moveName(m) === name) return m;
    return 0;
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

  /** The piece on a cell, a8 first, or null. */
  piece(cell: number): ChessMan | null {
    const p = this.board[squareOf(cell)];
    return p ? { kind: KINDS[p & 7], side: p >> 3 } : null;
  }

  /** The cell of a side's king, by default the side to move. */
  king(side = this.side): number {
    return cellOf(this.kings[side]);
  }

  /** The legal moves of the side to move. */
  moves(): ChessMove[] {
    return this.legal().map((m) => this.describe(m));
  }

  /** The legal move named like `e2e4` or `e7e8q`, or null. Safe for any input. */
  move(name: unknown): ChessMove | null {
    const m = typeof name === 'string' && name.length <= 5 ? this.find(name) : 0;
    return m ? this.describe(m) : null;
  }

  /** Plays a legal move. Returns false and changes nothing for any other. */
  play(move: string | ChessMove): boolean {
    const m = this.find(typeof move === 'string' ? move : move.name);
    if (m) this.make(m);
    return m !== 0;
  }

  /** Whether the side to move has a legal move. */
  canMove(): boolean {
    const all = this.generate();
    for (let i = 0; i < all.length; i++) {
      this.make(all[i]);
      const ok = this.safe();
      this.unmake();
      if (ok) return true;
    }
    return false;
  }

  /** Whether the side to move is checkmated. */
  mated(): boolean {
    return this.inCheck() && !this.canMove();
  }

  /** Whether the side to move has no legal move and isn't in check. */
  stalemated(): boolean {
    return !this.inCheck() && !this.canMove();
  }

  /** A packed move in plain form. Call it before making the move. */
  describe(m: number): ChessMove {
    const from = m & 127;
    const to = (m >> 7) & 127;
    const promo = (m >> 14) & 7;
    const flag = m >> 17;
    const out: ChessMove = {
      name: moveName(m),
      from: cellOf(from),
      to: cellOf(to),
      kind: KINDS[this.board[from] & 7],
      takes: this.board[to] !== 0 || flag === PASSANT,
      castle: flag === CASTLE,
    };
    if (promo) out.promote = KINDS[promo] as ChessPromotion;
    return out;
  }

  /** A legal move in standard notation, such as `Nxf7+`, `O-O`, or `e8=Q#`. Empty for any other. */
  notation(move: string | ChessMove): string {
    const m = this.find(typeof move === 'string' ? move : move.name);
    if (!m) return '';
    const from = m & 127;
    const to = (m >> 7) & 127;
    const promo = (m >> 14) & 7;
    const flag = m >> 17;
    const kind = this.board[from] & 7;
    const takes = this.board[to] !== 0 || flag === PASSANT;
    const a = squareName(from);
    const b = squareName(to);
    let text: string;
    if (flag === CASTLE) text = to > from ? 'O-O' : 'O-O-O';
    else if (kind === PAWN) {
      text = (takes ? `${a[0]}x` : '') + b + (promo ? `=${LETTERS[promo].toUpperCase()}` : '');
    } else {
      let clash = false;
      let file = false;
      let rank = false;
      for (const o of this.legal()) {
        const f = o & 127;
        if (f === from || ((o >> 7) & 127) !== to || (this.board[f] & 7) !== kind) continue;
        clash = true;
        if ((f & 7) === (from & 7)) file = true;
        if (f >> 4 === from >> 4) rank = true;
      }
      const which = !clash ? '' : !file ? a[0] : !rank ? a[1] : a;
      text = LETTERS[kind].toUpperCase() + which + (takes ? 'x' : '') + b;
    }
    this.make(m);
    if (this.inCheck()) text += this.canMove() ? '+' : '#';
    this.unmake();
    return text;
  }

  undo() {
    if (this.ply) this.unmake();
  }

  mates(): ChessMove[] {
    return this.mating(Infinity).map((m) => this.describe(m));
  }

  mating(limit: number): number[] {
    const out: number[] = [];
    const all = this.generate();
    for (let i = 0; i < all.length; i++) {
      this.make(all[i]);
      if (this.safe() && this.mated()) out.push(all[i]);
      this.unmake();
      if (out.length >= limit) break;
    }
    return out;
  }

  forcing(depth: number, { limit = Infinity, nodes = 20000 } = {}): ChessMove[] | null {
    const left = { nodes };
    const found = this.force(depth, limit, left);
    return left.nodes < 0 ? null : found.map((m) => this.describe(m));
  }

  force(depth: number, limit: number, left: { nodes: number }): number[] {
    const out: number[] = [];
    if (depth < 1) return out;
    const all = this.generate();
    for (let i = 0; i < all.length; i++) {
      this.make(all[i]);
      if (--left.nodes < 0) {
        this.unmake();
        return out;
      }
      if (this.safe() && (this.mated() || (depth > 1 && this.holds(depth - 1, left))))
        out.push(all[i]);
      this.unmake();
      if (left.nodes < 0 || out.length >= limit) break;
    }
    return out;
  }

  /** Whether every reply still allows a forced mate. */
  holds(depth: number, left: { nodes: number }): boolean {
    const all = this.generate();
    let any = false;
    for (let i = 0; i < all.length; i++) {
      this.make(all[i]);
      if (!this.safe()) {
        this.unmake();
        continue;
      }
      any = true;
      const ok = this.force(depth, 1, left).length > 0;
      this.unmake();
      if (!ok) return false;
    }
    return any;
  }
}

/**
 * A chess position to read and play on. Keep its `fen()` in state. Cells
 * count along the rows of an 8 by 8 grid, a8 first. Sides are 0 for white
 * and 1 for black.
 */
export interface ChessPosition {
  /** The side to move. */
  readonly side: number;
  /** Half-moves since the last capture or pawn move. */
  readonly half: number;
  /** The number of the move being played. */
  readonly full: number;
  /** The position as a FEN. */
  fen(): string;
  /** The piece on a cell, or null. */
  piece(cell: number): ChessMan | null;
  /** The cell of a side's king, by default the side to move. */
  king(side?: number): number;
  /** The legal moves of the side to move. */
  moves(): ChessMove[];
  /** The legal move named like `e2e4` or `e7e8q`, or null. Safe for any input. */
  move(name: unknown): ChessMove | null;
  /** Plays a legal move. Returns false and changes nothing for any other. */
  play(move: string | ChessMove): boolean;
  /** Takes back the last move played. */
  undo(): void;
  /** Whether a side's king is attacked, by default the side to move. */
  inCheck(side?: number): boolean;
  /** Whether the side to move is checkmated. */
  mated(): boolean;
  /** Whether the side to move has no legal move and isn't in check. */
  stalemated(): boolean;
  /** True when neither side has the material to checkmate. */
  bare(): boolean;
  /** The same text for positions that count as repeated. */
  identity(): string;
  /** A legal move in standard notation, such as `Nxf7+` or `e8=Q#`. Empty for any other. */
  notation(move: string | ChessMove): string;
  /** Every legal move that checkmates at once. */
  mates(): ChessMove[];
  /**
   * Moves that force checkmate within `depth` of the mover's own moves, at
   * most `limit` of them. Returns null when `nodes` positions weren't enough
   * to tell. Keep `depth` at 2 or less inside rules.
   */
  forcing(depth: number, options?: { limit?: number; nodes?: number }): ChessMove[] | null;
}

/** Reads a FEN, or starts from the opening position. Check text from outside with `readChessFen` first. */
export function chessPosition(fen = CHESS_START): ChessPosition {
  return new Engine(fen);
}

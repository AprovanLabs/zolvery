// One match as plain data, with the rules on repetition and draws.
import {
  bare,
  CANNON,
  CHARIOT,
  canMove,
  crossed,
  fromOf,
  GENERAL,
  generate,
  HORSE,
  inCheck,
  legal,
  make,
  parse,
  reach,
  SOLDIER,
  START,
  safe,
  toOf,
  unmake,
} from './board';

/** Rough worth of each kind, in soldiers. */
export const POINTS = [0, 1, 2, 2, 4, 4, 9, 0];
/** Plies without a capture, and in all, before a draw. */
export const QUIET = 120;
export const LONGEST = 400;

export type Fault = 'checking' | 'chasing';
export type Ending =
  | 'checkmate'
  | 'stalemate'
  | 'resigned'
  | Fault
  | 'repeated'
  | 'quiet'
  | 'bare'
  | 'long'
  | 'agreed';

export interface State {
  board: number[];
  /** 0 for Red, 1 for Black. */
  side: number;
  /** The seat that plays Red. */
  red: number;
  plies: number;
  /** Moves since the last capture. */
  trail: number[];
  /** A fingerprint of each position along `trail`, this one last. */
  seen: number[];
  last: number | null;
  /** Moves refused now because they would repeat checks or chases forever. */
  banned: number[];
  fault: Fault | null;
  /** A draw offer from the side to move. */
  offer: 'open' | 'declined' | null;
  end: { winner: number | null; why: Ending } | null;
}

export const seatOf = (s: State, side: number) => (side ? 1 - s.red : s.red);
export const actor = (s: State) => {
  const seat = seatOf(s, s.side);
  return s.offer === 'open' ? 1 - seat : seat;
};

export function fingerprint(b: number[], side: number) {
  let x = 0x811c9dc5 ^ side;
  let y = 0x9747b28c ^ side;
  for (let i = 0; i < 90; i++) {
    x = Math.imul(x ^ b[i], 0x01000193);
    y = Math.imul(y ^ (b[i] + i), 0x5bd1e995);
    y ^= y >>> 15;
  }
  return (x >>> 0) * 1048576 + (y & 0xfffff);
}

/** Captures `side` could legally make onto `at`. */
function takers(b: number[], side: number, at: number) {
  const king = b.indexOf(GENERAL | (side << 3));
  return generate(b, side, true).filter((m) => toOf(m) === at && safe(b, m, king));
}

/**
 * Threats `side` makes that count as chasing, as [attacker, target] pairs of
 * piece identities. `ids` names the piece on each point.
 */
function threats(b: number[], side: number, ids: number[]) {
  const out: number[] = [];
  const king = b.indexOf(GENERAL | (side << 3));
  for (const m of generate(b, side, true)) {
    const from = fromOf(m);
    const to = toOf(m);
    const a = b[from] & 7;
    const t = b[to] & 7;
    if (a === GENERAL || a === SOLDIER || t === GENERAL) continue;
    if (t === SOLDIER && !crossed(to, side ^ 1)) continue;
    if (!safe(b, m, king)) continue;
    // Offering an even trade is no chase.
    if (a === t && reach(b, to, [], true).some((r) => toOf(r) === from)) continue;
    const cheaper = (a === HORSE || a === CANNON) && t === CHARIOT;
    if (!cheaper) {
      const q = make(b, m);
      const guarded = takers(b, side ^ 1, to).length > 0;
      unmake(b, m, q);
      if (guarded) continue;
    }
    out.push(ids[from] * 128 + ids[to]);
  }
  return out;
}

/**
 * Who is at fault in the cycle that ends with the last of `trail`, whose
 * moves led to the positions in `seen`. `b` and `side` are the position now.
 */
function judge(b: number[], side: number, trail: number[], seen: number[]) {
  const end = seen.length - 1;
  const start = seen.indexOf(seen[end]);
  const moves = trail.slice(start);
  const board = b.slice();
  for (let k = moves.length - 1; k >= 0; k--) unmake(board, moves[k]);
  // The cycle has an even length, so `side` made its first move.
  const checks = [true, true];
  for (let k = 0; k < moves.length; k++) {
    const who = (side + k) & 1;
    make(board, moves[k]);
    if (checks[who] && !inCheck(board, who ^ 1)) checks[who] = false;
  }
  if (checks[0] || checks[1])
    return checks[0] && checks[1] ? null : { side: checks[0] ? 0 : 1, fault: 'checking' as Fault };

  for (let k = moves.length - 1; k >= 0; k--) unmake(board, moves[k]);
  const ids = board.map((_, i) => i);
  const chased: (number[] | null)[] = [null, null];
  for (let k = 0; k < moves.length; k++) {
    const who = (side + k) & 1;
    const m = moves[k];
    const before = chased[who]?.length === 0 ? null : threats(board, who, ids);
    make(board, m);
    ids[toOf(m)] = ids[fromOf(m)];
    if (!before) continue;
    const now = threats(board, who, ids)
      .filter((t) => !before.includes(t))
      .map((t) => t & 127);
    const had = chased[who];
    chased[who] = had ? had.filter((t) => now.includes(t)) : now;
    if (chased[0]?.length === 0 && chased[1]?.length === 0) return null;
  }
  const red = !!chased[0]?.length;
  const black = !!chased[1]?.length;
  return red === black ? null : { side: red ? 0 : 1, fault: 'chasing' as Fault };
}

const times = (seen: number[], id: number) => {
  let n = 0;
  for (const x of seen) if (x === id) n++;
  return n;
};

/** The fault `s.side` would commit by playing `m`, if any. */
function offence(s: State, m: number, twice: Set<number>): Fault | null {
  const b = s.board;
  if (b[toOf(m)]) return null;
  make(b, m);
  const id = fingerprint(b, s.side ^ 1);
  let fault: Fault | null = null;
  const n = times(s.seen, id);
  if (n) {
    const trail = [...s.trail, m];
    const seen = [...s.seen, id];
    const mine = () => {
      const v = judge(b, s.side ^ 1, trail, seen);
      return v && v.side === s.side ? v.fault : null;
    };
    if (n >= 2) fault = mine();
    // The reply would complete the cycle.
    else
      for (const r of legal(b, s.side ^ 1)) {
        if (b[toOf(r)]) continue;
        make(b, r);
        const next = fingerprint(b, s.side);
        if (twice.has(next)) {
          trail.push(r);
          seen.push(next);
          const v = judge(b, s.side, trail, seen);
          trail.pop();
          seen.pop();
          if (v && v.side === s.side) fault = v.fault;
        }
        unmake(b, r);
        if (fault) break;
      }
  }
  unmake(b, m);
  return fault;
}

function settle(s: State) {
  s.banned = [];
  s.fault = null;
  s.offer = null;
  const other = seatOf(s, s.side ^ 1);
  if (!canMove(s.board, s.side)) {
    s.end = { winner: other, why: inCheck(s.board, s.side) ? 'checkmate' : 'stalemate' };
    return;
  }
  if (bare(s.board)) s.end = { winner: null, why: 'bare' };
  else if (times(s.seen, s.seen[s.seen.length - 1]) >= 3) {
    const v = judge(s.board, s.side, s.trail, s.seen);
    s.end = v ? { winner: seatOf(s, v.side ^ 1), why: v.fault } : { winner: null, why: 'repeated' };
  } else if (s.trail.length >= QUIET) s.end = { winner: null, why: 'quiet' };
  else if (s.plies >= LONGEST) s.end = { winner: null, why: 'long' };
  if (s.end) return;

  const twice = new Set<number>();
  s.seen.forEach((id, k) => {
    if (s.seen.indexOf(id) < k) twice.add(id);
  });
  if (!twice.size) return;
  const moves = legal(s.board, s.side);
  for (const m of moves) {
    const fault = offence(s, m, twice);
    if (fault) {
      s.banned.push(m);
      s.fault = fault;
    }
  }
  if (s.fault && s.banned.length === moves.length) s.end = { winner: other, why: s.fault };
}

export function newMatch(red = 0, fen = START): State {
  const { board, side } = parse(fen);
  const s: State = {
    board,
    side,
    red,
    plies: 0,
    trail: [],
    seen: [fingerprint(board, side)],
    last: null,
    banned: [],
    fault: null,
    offer: null,
    end: null,
  };
  settle(s);
  return s;
}

/** Moves allowed now. */
export const allowed = (s: State) => legal(s.board, s.side).filter((m) => !s.banned.includes(m));

/** Plays a move known to be allowed. */
export function advance(s: State, m: number) {
  const q = make(s.board, m);
  s.side ^= 1;
  s.plies++;
  s.last = m;
  const id = fingerprint(s.board, s.side);
  if (q) {
    s.trail = [];
    s.seen = [id];
  } else {
    s.trail.push(m);
    s.seen.push(id);
  }
  settle(s);
}

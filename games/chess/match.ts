// One match of chess as plain data: the position, who plays white, and how it ends.
import { Position, START } from './chess';

export type Ending =
  | 'checkmate'
  | 'resigned'
  | 'stalemate'
  | 'material'
  | 'repetition'
  | 'fifty'
  | 'fivefold'
  | 'seventyfive'
  | 'agreed';

export type Claim = 'repetition' | 'fifty';

export interface State {
  fen: string;
  /** The seat that plays white. */
  white: number;
  /** Identities of the positions since the last capture or pawn move, this one last. */
  seen: string[];
  /** The latest move, such as `e2e4`. */
  last: string | null;
  /** A draw offer from the side to move: waiting for an answer, or turned down. */
  offer: 'open' | 'declined' | null;
  /** A draw the side to move may claim. */
  claim: Claim | null;
  end: { winner: number | null; why: Ending } | null;
}

export const ENDINGS: Record<Ending, string> = {
  checkmate: 'Checkmate.',
  resigned: 'resigned.',
  stalemate: 'Stalemate. No legal moves left.',
  material: 'Neither side has enough pieces to mate.',
  repetition: 'Threefold repetition.',
  fifty: 'Fifty moves without a capture or pawn move.',
  fivefold: 'The same position came up five times.',
  seventyfive: '75 moves without a capture or pawn move.',
  agreed: 'Both players agreed to a draw.',
};

export const seatOf = (s: State, side: number) => (side ? 1 - s.white : s.white);
const sideToMove = (s: State) => (s.fen.split(' ')[1] === 'b' ? 1 : 0);

/** The seat that acts now. */
export const actor = (s: State) => {
  const mover = seatOf(s, sideToMove(s));
  return s.offer === 'open' ? 1 - mover : mover;
};

const times = (seen: string[], id: string) => {
  let n = 0;
  for (const x of seen) if (x === id) n++;
  return n;
};

/** Whether the side to move may claim a draw now or on a move it is about to make. */
function claimable(pos: Position, seen: string[], moves: number[]): Claim | null {
  if (times(seen, seen[seen.length - 1]) >= 3) return 'repetition';
  if (pos.half >= 100) return 'fifty';
  const twice = new Set<string>();
  for (let i = 0; i < seen.length; i++) if (seen.indexOf(seen[i]) < i) twice.add(seen[i]);
  if (!twice.size && pos.half < 99) return null;
  let found: Claim | null = null;
  for (const m of moves) {
    pos.make(m);
    if (pos.half > 0) {
      if (twice.size && twice.has(pos.identity())) found = 'repetition';
      // A mating move ends the game instead.
      else if (pos.half >= 100 && (!pos.inCheck() || pos.legal().length)) found = 'fifty';
    }
    pos.unmake();
    if (found) break;
  }
  return found;
}

function settle(s: State, pos: Position) {
  const id = pos.identity();
  s.fen = pos.fen();
  s.seen = pos.half === 0 ? [id] : [...s.seen, id];
  s.offer = null;
  s.claim = null;
  const moves = pos.legal();
  if (!moves.length) {
    s.end = pos.inCheck()
      ? { winner: seatOf(s, pos.side ^ 1), why: 'checkmate' }
      : { winner: null, why: 'stalemate' };
  } else if (pos.bare()) s.end = { winner: null, why: 'material' };
  else if (times(s.seen, id) >= 5) s.end = { winner: null, why: 'fivefold' };
  else if (pos.half >= 150) s.end = { winner: null, why: 'seventyfive' };
  else s.claim = claimable(pos, s.seen, moves);
}

export function newMatch(white = 0, fen = START): State {
  const s: State = { fen, white, seen: [], last: null, offer: null, claim: null, end: null };
  settle(s, new Position(fen));
  return s;
}

export const isMoveName = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(v);

/** Plays a move named like `e2e4`. Returns false when it isn't legal. */
export function advance(s: State, name: string) {
  const pos = new Position(s.fen);
  const m = pos.find(name);
  if (!m) return false;
  pos.make(m);
  s.last = name;
  settle(s, pos);
  return true;
}

/** Search keys of the earlier positions in `seen`. */
export const earlier = (s: State) => s.seen.slice(0, -1).map((id) => new Position(id).key());

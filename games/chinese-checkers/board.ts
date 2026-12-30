import { hexGrid, type Jumps, jumps, type Seat } from 'zolvery';

export const G = hexGrid(4, 'star');
export const EMPTY = 0;
/** Rounds before the player furthest along wins. */
export const ROUNDS = 100;
/** Rounds after which a full goal wins even with rivals' marbles in it. */
export const GRACE = 30;

/** How far out toward corner `k` a cell lies. Corners run clockwise from the bottom. */
function out(k: number, r: number, c: number) {
  const v = k % 3 === 0 ? r : k % 3 === 1 ? -c : -r - c;
  return k < 3 ? v : -v;
}
/** How far a cell lies to the side of the line through corner `k`. */
function aside(k: number, r: number, c: number) {
  return Math.abs(k % 3 === 0 ? 2 * c + r : k % 3 === 1 ? 2 * r + c : r - c);
}

const SIX = [0, 1, 2, 3, 4, 5];
/** `OUT[k][i]` is 8 at the tip of corner `k` and -8 at the opposite tip. */
export const OUT = SIX.map((k) => G.fill((_, r, c) => out(k, r, c)));
export const ASIDE = SIX.map((k) => G.fill((_, r, c) => aside(k, r, c)));
/** The corner each cell is in, or -1 in the middle. */
export const CORNER = G.fill((i) => SIX.find((k) => OUT[k][i] > 4) ?? -1);
export const CORNERS = SIX.map((k) =>
  G.cells.filter((i) => CORNER[i] === k).sort((a, b) => OUT[k][b] - OUT[k][a] || a - b),
);
export const opposite = (k: number) => (k + 3) % 6;

const SEATING: Record<number, number[]> = {
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 3, 4],
  6: SIX,
};

const made = new Map<number, Jumps>();
/** Moves for a piece that started in corner `k`. */
export function movesFrom(k: number, long: boolean): Jumps {
  const key = k + (long ? 6 : 0);
  let j = made.get(key);
  if (!j) {
    const goal = opposite(k);
    j = jumps(G, { long, stop: (i) => CORNER[i] < 0 || CORNER[i] === k || CORNER[i] === goal });
    made.set(key, j);
  }
  return j;
}

export interface State {
  /** 0 for an empty hole, otherwise the owner's seat plus one. */
  board: number[];
  /** The corner each seat started in. */
  corners: number[];
  /** Marbles each player has. */
  each: number;
  long: boolean;
  turn: Seat;
  /** Turns taken so far, passes included. */
  turns: number;
  /** Moves of the last round, oldest first. */
  recent: { seat: Seat; path: number[] }[];
  over: '' | 'home' | 'limit';
  winners: Seat[];
}

export function start(seats: number, long = false, each = 10): State {
  const corners = SEATING[seats].slice();
  const board = G.fill(EMPTY);
  corners.forEach((k, seat) => {
    for (const i of CORNERS[k].slice(0, each)) board[i] = seat + 1;
  });
  return {
    board,
    corners,
    each,
    long,
    turn: 0,
    turns: 0,
    recent: [],
    over: '',
    winners: [],
  };
}

export const rulesOf = (s: State, seat: Seat) => movesFrom(s.corners[seat], s.long);

export function piecesOf(board: readonly number[], seat: Seat) {
  const out: number[] = [];
  for (let i = 0; i < board.length; i++) if (board[i] === seat + 1) out.push(i);
  return out;
}

/** How many of a seat's pieces are in its goal. */
export function home(s: State, seat: Seat) {
  let n = 0;
  for (const i of CORNERS[opposite(s.corners[seat])]) if (s.board[i] === seat + 1) n++;
  return n;
}

/** Steps a seat's pieces still need to fill its goal. */
export function left(s: State, seat: Seat) {
  const k = opposite(s.corners[seat]);
  let n = 0;
  for (const i of piecesOf(s.board, seat)) n += 8 - OUT[k][i];
  // The nearest holes that hold them all.
  for (const i of CORNERS[k].slice(CORNERS[k].length - s.each)) n -= 8 - OUT[k][i];
  return Math.max(0, n);
}

export const late = (s: State) => s.turns >= GRACE * s.corners.length;

/**
 * A seat has won when all its pieces are in its goal. Late in the game a
 * full goal holding at least one of them is enough, so nobody can block by
 * staying put.
 */
export function arrived(
  board: readonly number[],
  k: number,
  seat: Seat,
  pieces: number,
  late: boolean,
) {
  let mine = 0;
  let full = true;
  const goal = CORNERS[opposite(k)];
  for (let j = 0; j < goal.length; j++) {
    const v = board[goal[j]];
    if (v === seat + 1) mine++;
    else if (v === EMPTY) full = false;
  }
  return mine === pieces || (late && full && mine > 0);
}

export function canMove(s: State, seat: Seat) {
  const j = rulesOf(s, seat);
  for (let i = 0; i < s.board.length; i++)
    if (s.board[i] === seat + 1 && j.reach(s.board, i).length) return true;
  return false;
}

function close(s: State) {
  const rest = s.corners.map((_, seat) => left(s, seat));
  const best = Math.min(...rest);
  s.over = 'limit';
  s.winners = rest.flatMap((n, seat) => (n === best ? [seat] : []));
}

/** Plays a legal move and hands the turn to the next seat that can move. */
export function advance(s: State, path: number[]) {
  const seat = s.turn;
  const n = s.corners.length;
  s.board[path[0]] = EMPTY;
  s.board[path[path.length - 1]] = seat + 1;
  s.recent = [...s.recent.filter((m) => m.seat !== seat).slice(1 - n), { seat, path }];
  s.turns++;
  const mixed = late(s);
  for (let k = 0; k < (mixed ? n : 1); k++) {
    const who = (seat + k) % n;
    if (arrived(s.board, s.corners[who], who, s.each, mixed)) {
      s.over = 'home';
      s.winners = [who];
      return;
    }
  }
  for (let k = 1; k <= n; k++) {
    if (s.turns >= ROUNDS * n) break;
    const next = (seat + k) % n;
    if (canMove(s, next)) {
      s.turn = next;
      return;
    }
    s.turns++;
  }
  close(s);
}

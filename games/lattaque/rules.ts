import {
  flood,
  generate,
  grid,
  type Landform,
  makeLandforms,
  type Random,
  type Result,
  refuse,
  routes,
  type SymmetryKind,
} from 'zolvery';

export const SIZE = 6;
export const G = grid(SIZE);

export const TRAP = 7;
export const FLAG = 8;
/** A piece whose rank this viewer can't see. */
export const HIDDEN = 9;

/** Each side's pieces. */
export const ARMY = [6, 5, 4, 3, 2, 1, TRAP, TRAP, FLAG];

/** Moves, counting both sides, without a fight before the game stops. */
export const QUIET_LIMIT = 40;

export const NEAR = G.cells.map((i) => G.neighbors(i));

/** A cell of water, which no piece can enter. */
export const LAKE = -1;

/** Steps between two cells around the lakes, at `a * 36 + b`. */
export function distances(board: readonly number[]): number[] {
  const out: number[] = [];
  const open = (i: number) => board[i] !== LAKE;
  for (const a of G.cells) {
    const far = open(a) ? routes(G, a, { open }).steps : null;
    for (const b of G.cells) out.push(far ? far[b] : -1);
  }
  return out;
}

// A cell holds 0, `LAKE`, or a rank plus 16 for seat 1.
export const piece = (seat: number, rank: number) => seat * 16 + rank;
export const sideOf = (p: number) => p >> 4;
export const rankOf = (p: number) => p & 15;
export const walks = (rank: number) => rank >= 1 && rank <= 6;

/** 1 when the attacker wins, -1 when the defender wins, 0 when both fall. */
export function fight(a: number, d: number) {
  if (d === FLAG) return 1;
  if (d === TRAP) return -1;
  if (a === 1 && d === 6) return 1;
  return a > d ? 1 : a < d ? -1 : 0;
}

/** Rows from `seat`'s own edge. */
export const depth = (seat: number, i: number) => (seat === 0 ? SIZE - 1 - G.row(i) : G.row(i));

/** The twelve home squares as `seat` sees them: the front row, then the back row. */
export const HOME = [0, 1].map((seat) =>
  Array.from({ length: 12 }, (_, k) => (seat === 0 ? 24 + k : 11 - k)),
);

/** Ranks on the twelve home squares, or 0. */
export type Layout = number[];

export interface Step {
  from: number;
  to: number;
}

export interface Last extends Step {
  by: number;
  /** Ranks of attacker and defender when the move was a fight. */
  fight: [number, number] | null;
}

export interface State {
  board: number[];
  /** 1 where both players know the rank. */
  shown: number[];
  /** How many moves the piece on each cell has made. */
  steps: number[];
  /** Ranks each side has lost. */
  lost: number[][];
  ready: boolean[];
  turn: number;
  quiet: number;
  /** The latest moves, newest last. */
  recent: Last[];
  over: 'flag' | 'stuck' | 'quiet' | null;
  winner: number;
}

export type View = State;

export function checkLayout(l: unknown): Layout {
  if (!Array.isArray(l) || l.length !== 12) refuse('Arrange your pieces in your two rows');
  const left = ARMY.slice();
  for (let k = 0; k < 12; k++) {
    if (l[k] === 0) continue;
    const at = left.indexOf(l[k]);
    if (at < 0) refuse('Use each of your nine pieces once');
    if (l[k] === FLAG && k < 6) refuse('The flag goes in the back row');
    left.splice(at, 1);
  }
  if (left.length) refuse('Place all nine pieces');
  if (walled(l)) refuse('Leave a way to your flag past the traps');
  return l.slice();
}

/** True when traps cut the flag off from the middle of the board. */
export function walled(l: Layout) {
  const open = (i: number) => i < 24 || l[i - 24] !== TRAP;
  return !flood(G, 24 + l.indexOf(FLAG), open).some((i) => i < 24);
}

const nearHome = (k: number) =>
  [k - 6, k + 6, k % 6 ? k - 1 : -1, k % 6 < 5 ? k + 1 : -1].filter((j) => j >= 0 && j < 12);

/** A shuffled layout. `care` is how often the flag gets guards. */
export function shuffleLayout(random: Chance, care = 0.9): Layout {
  let l = scatter(random, care);
  while (walled(l)) l = scatter(random, care);
  return l;
}

type Chance = Pick<Random, 'next' | 'int' | 'shuffle'>;

function scatter(random: Chance, care: number) {
  const l: Layout = Array(12).fill(0);
  const flag = random.int(6, 11);
  l[flag] = FLAG;
  const rest = random.shuffle(ARMY.filter((r) => r !== FLAG));
  const put = (k: number, r: number) => {
    l[k] = r;
    rest.splice(rest.indexOf(r), 1);
  };
  for (const k of random.shuffle(nearHome(flag))) {
    if (random.next() >= care) continue;
    l[k] = TRAP;
    const trap = rest.includes(TRAP) && !walled(l) && random.next() < care;
    put(k, trap ? TRAP : (rest.find((r) => r >= 3 && r <= 6) ?? rest[0]));
  }
  // Decoys in the back row keep the flag's place uncertain.
  const back = random.shuffle([6, 7, 8, 9, 10, 11]).filter((k) => !l[k]);
  const want = random.int(2, 4) - l.slice(6).filter(Boolean).length;
  for (let n = 0; n < want && n < back.length; n++) put(back[n], rest[0]);
  const free = random.shuffle(l.flatMap((r, k) => (r ? [] : [k])));
  free.sort((a, b) => (a < 6 ? 0 : 1) - (b < 6 ? 0 : 1));
  rest.forEach((r, n) => {
    l[free[n]] = r;
  });
  return l;
}

export function place(s: State, seat: number, l: Layout) {
  HOME[seat].forEach((i, k) => {
    s.board[i] = l[k] ? piece(seat, l[k]) : 0;
  });
}

export const layoutOf = (board: number[], seat: number): Layout =>
  HOME[seat].map((i) => rankOf(board[i]));

// Two squares of water bend the way across without stalling the game.
const LAKES: [SymmetryKind, Landform<number>][] = [
  ['up-down', { kind: LAKE, size: 2, middle: true }],
  ['half-turn', { kind: LAKE, size: 1 }],
];

/** One or two lakes in the two middle rows, fair to both sides. */
export function makeLakes(random: Random): number[] {
  return generate(random, {
    tries: 10,
    make: (r) => {
      const [symmetry, lake] = r.pick(LAKES);
      return (
        makeLandforms(r, G, {
          ground: 0,
          symmetry,
          // The outer columns stay open, so traps alone decide whether a flag is walled in.
          inset: 1,
          fits: (i) => G.row(i) === 2 || G.row(i) === 3,
          forms: [lake],
        })?.tiles ?? null
      );
    },
    fallback: () => G.fill((i) => ([14, 20].includes(i) ? LAKE : 0)),
  });
}

export function start(random: Random): State {
  const s: State = {
    board: makeLakes(random),
    shown: G.fill(0),
    steps: G.fill(0),
    lost: [[], []],
    ready: [false, false],
    turn: 0,
    quiet: 0,
    recent: [],
    over: null,
    winner: -1,
  };
  place(s, 0, shuffleLayout(random));
  place(s, 1, shuffleLayout(random));
  return s;
}

export const waiting = (s: State) =>
  s.ready[0] && s.ready[1] ? s.turn : [0, 1].filter((i) => !s.ready[i]);

export function deploy(s: State, seat: number, l: unknown) {
  if (s.ready[seat]) refuse('Your army is already in place');
  place(s, seat, checkLayout(l));
  s.ready[seat] = true;
}

export function legalMoves(board: number[], seat: number): Step[] {
  const out: Step[] = [];
  for (let i = 0; i < 36; i++) {
    const p = board[i];
    if (p <= 0 || sideOf(p) !== seat || !walks(rankOf(p))) continue;
    for (const j of NEAR[i])
      if (!board[j] || (board[j] > 0 && sideOf(board[j]) !== seat)) out.push({ from: i, to: j });
  }
  return out;
}

/** Numbered pieces each side has left, which anyone can count from the losses. */
export const soldiers = (lost: number[][]) => lost.map((l) => 6 - l.filter((r) => walks(r)).length);

/** Plays a move on a bare board and returns the outcome of the fight, or 2 for a quiet move. */
export function apply(board: number[], from: number, to: number) {
  const a = board[from];
  const d = board[to];
  board[from] = 0;
  if (!d) {
    board[to] = a;
    return 2;
  }
  const o = fight(rankOf(a), rankOf(d));
  if (o > 0) board[to] = a;
  else if (o === 0) board[to] = 0;
  return o;
}

export function advance(s: State, seat: number, m: Step) {
  if (!s.ready[0] || !s.ready[1]) refuse('Wait until both armies are in place');
  if (!m || typeof m !== 'object' || !G.isCell(m.from) || !G.isCell(m.to))
    refuse('Pick a piece and where it goes');
  const { from, to } = m;
  const a = s.board[from];
  const d = s.board[to];
  if (a <= 0 || sideOf(a) !== seat) refuse('Pick one of your pieces');
  if (!walks(rankOf(a))) refuse(rankOf(a) === FLAG ? 'The flag never moves' : 'Traps never move');
  if (!NEAR[from].includes(to)) refuse('Move one square up, down, left, or right');
  if (d === LAKE) refuse('No piece can enter a lake');
  if (d && sideOf(d) === seat) refuse('One of your pieces is already there');

  const o = apply(s.board, from, to);
  const steps = s.steps[from] + 1;
  const shown = s.shown[from];
  s.steps[from] = 0;
  s.shown[from] = 0;
  s.recent = [
    ...s.recent.slice(-1),
    { by: seat, from, to, fight: d ? [rankOf(a), rankOf(d)] : null },
  ];
  if (o === 2) {
    s.steps[to] = steps;
    s.shown[to] = shown;
    s.quiet++;
  } else {
    s.quiet = 0;
    if (o <= 0) s.lost[seat].push(rankOf(a));
    if (o >= 0) s.lost[1 - seat].push(rankOf(d));
    if (o > 0) s.steps[to] = steps;
    if (o === 0) s.steps[to] = 0;
    s.shown[to] = o === 0 ? 0 : 1;
  }
  const end = (over: State['over'], winner: number) => {
    s.over = over;
    s.winner = winner;
  };
  if (d && rankOf(d) === FLAG) return end('flag', seat);
  s.turn = 1 - seat;
  if (!legalMoves(s.board, s.turn).length) return end('stuck', seat);
  if (s.quiet >= QUIET_LIMIT) end('quiet', -1);
}

export function look(s: State, seat: number | null): View {
  if (s.over) return s;
  const placing = !s.ready[0] || !s.ready[1];
  const board = s.board.map((p, i) => {
    if (p <= 0 || sideOf(p) === seat || s.shown[i]) return p;
    return placing ? 0 : piece(sideOf(p), HIDDEN);
  });
  return { ...s, board };
}

export function outcome(s: State): Result | null {
  if (s.over === 'flag') return { winners: [s.winner], label: 'Captured the flag' };
  if (s.over === 'stuck')
    return { winners: [s.winner], label: 'Left the other army without a move' };
  if (s.over === 'quiet') return { winners: [], label: 'Draw after 20 moves each without a fight' };
  return null;
}

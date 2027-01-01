// The rules of Checkmate in Two. One first move forces checkmate, the
// computer answers with the stored reply, and any mating move then wins.
import {
  type ChessPosition,
  chessCell,
  chessPosition,
  dayNumber,
  type PuzzleBank,
  type Result,
  readChessFen,
  refuse,
  type Strength,
} from 'zolvery';

export const TRIES = 3;
/** Monday to Sunday: gentler puzzles open the week. */
const WEEK: Strength[] = ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'];

/** The puzzle for a day. Each level runs through its puzzles before any repeats. */
export function forDay(from: PuzzleBank, day: string): string {
  const n = dayNumber(day) + 3; // 1970-01-01 was a Thursday.
  const week = Math.floor(n / 7);
  const at = n - week * 7;
  const level = WEEK[at];
  const days = WEEK.filter((l) => l === level).length;
  const i = week * days + WEEK.slice(0, at).filter((l) => l === level).length;
  const count = from.count(level);
  return from.get(level, ((i % count) + count) % count);
}

/** Days before any puzzle comes round again. */
export const distinctDays = (from: PuzzleBank) =>
  Math.min(
    ...WEEK.map((l) => Math.floor((from.count(l) * 7) / WEEK.filter((x) => x === l).length)),
  );

// Text form: the first four fields of a FEN, optionally the opponent's move
// that led there, then `=` and the three moves of the solution.

export interface Puzzle {
  /** Four fields of a FEN. */
  fen: string;
  /** The move that led to this position, or null. */
  lead: string | null;
}

const NAME = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
export const SHAPE = 'Give a FEN, then = and three moves, as in "<FEN>=e2e4 e7e5 d1h5"';

export function readPuzzle(text: string): Puzzle {
  if (text.length > 120) throw new Error(SHAPE);
  const parts = text.trim().split(/\s+/);
  const lead = NAME.test(parts[parts.length - 1]) ? parts.pop()! : null;
  const fen = readChessFen(parts.join(' '));
  if (!fen) throw new Error(`That isn't a legal chess position. ${SHAPE}`);
  return { fen: fen.split(' ').slice(0, 4).join(' '), lead };
}

export const writePuzzle = (p: Puzzle) => (p.lead ? `${p.fen} ${p.lead}` : p.fen);

/** Whether three moves are legal and end in checkmate. */
export function solves(p: Puzzle, line: readonly string[]): boolean {
  if (line.length !== 3) return false;
  const pos = chessPosition(p.fen);
  for (const m of line) if (!pos.play(m)) return false;
  return pos.mated();
}

export interface State {
  fen: string;
  lead: string | null;
  /** The solution: first move, reply, and a mating move. */
  line: string[];
  /** Moves played so far. */
  played: string[];
  /** Tries spent on wrong moves and hints. */
  spent: number;
  /** Wrong moves tried in this position. */
  missed: string[];
  /** The wrong move just tried. */
  miss: string | null;
  /** The square of the piece a hint points to. */
  hint: string | null;
  end: 'solved' | 'out' | 'quit' | null;
}

export type View = Omit<State, 'line'> & { line: string[] | null };

export function start(p: Puzzle, line: readonly string[]): State {
  return {
    ...p,
    line: line.slice(),
    played: [],
    spent: 0,
    missed: [],
    miss: null,
    hint: null,
    end: null,
  };
}

export function positionOf(fen: string, played: readonly string[]): ChessPosition {
  const pos = chessPosition(fen);
  for (const m of played) pos.play(m);
  return pos;
}

export function play(s: State, name: unknown) {
  if (typeof name !== 'string' || !NAME.test(name)) refuse('Give a move such as e2e4');
  const pos = positionOf(s.fen, s.played);
  if (!pos.play(name)) refuse("That move isn't allowed");
  if (s.missed.includes(name)) refuse('You already tried that move');
  const first = s.played.length === 0;
  if (first ? name === s.line[0] : pos.mated()) {
    s.miss = null;
    s.missed = [];
    s.hint = null;
    if (first) s.played = [name, s.line[1]];
    else {
      s.played.push(name);
      s.end = 'solved';
    }
    return;
  }
  s.miss = name;
  s.missed.push(name);
  if (++s.spent >= TRIES) s.end = 'out';
}

export const canHint = (s: Pick<State, 'hint' | 'spent' | 'end'>) =>
  !s.end && !s.hint && s.spent < TRIES - 1;

export function hint(s: State) {
  if (s.hint) refuse('The piece to move is already marked');
  if (!canHint(s)) refuse('A hint costs a try, and this is your last one');
  s.hint = s.line[s.played.length].slice(0, 2);
  s.spent++;
  s.miss = null;
}

export function quit(s: State) {
  s.miss = null;
  s.end = 'quit';
}

export function view({ line, ...seen }: State): View {
  return { ...seen, line: seen.end ? line : null };
}

export function outcome(s: State): Result | null {
  if (s.end === 'out') return { winners: [], label: 'Out of tries' };
  if (s.end === 'quit') return { winners: [], label: 'Gave up' };
  if (s.end !== 'solved') return null;
  return {
    winners: [0],
    label: s.spent ? `Solved in ${s.spent + 1} tries` : 'Solved on the first try',
  };
}

/** The moves to show on the board, which run on to the solution after a loss. */
export const shownLine = (v: View) => (v.end && v.end !== 'solved' && v.line ? v.line : v.played);

export const sideOf = (fen: string) => (fen.split(' ')[1] === 'b' ? 1 : 0);
export const endsOf = (name: string) => [chessCell(name.slice(0, 2)), chessCell(name.slice(2, 4))];

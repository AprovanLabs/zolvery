import { Board, defineGame, Grid, refuse, Seats, seatColor, type ViewProps } from 'zolvery';
import './style.css';

type Cell = number | null;
interface State {
  cells: Cell[];
  turn: number;
  line: number[] | null;
  full: boolean;
}

// Rows, columns, then diagonals. The first completed line is the one recorded.
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
const MARKS = ['X', 'O'];

const empty = (): Cell[] => Array(9).fill(null);
const lineOf = (cells: Cell[]) =>
  LINES.find(([a, b, c]) => cells[a] !== null && cells[a] === cells[b] && cells[a] === cells[c]) ??
  null;
const open = (cells: Cell[]) => cells.flatMap((c, i) => (c === null ? [i] : []));

function wins(cells: Cell[], i: number, seat: number) {
  cells[i] = seat;
  const won = lineOf(cells) !== null;
  cells[i] = null;
  return won;
}

/** Best outcome for `me` with `seat` to move, preferring quick wins. */
function search(
  cells: Cell[],
  seat: number,
  me: number,
  depth: number,
  memo: Map<string, number>,
): number {
  const key = cells.join() + seat;
  const known = memo.get(key);
  if (known !== undefined) return known;
  const free = open(cells);
  let best = free.length ? (seat === me ? -99 : 99) : 0;
  for (const i of free) {
    let score = seat === me ? 10 - depth : depth - 10;
    if (!wins(cells, i, seat)) {
      cells[i] = seat;
      score = search(cells, 1 - seat, me, depth + 1, memo);
      cells[i] = null;
    }
    best = seat === me ? Math.max(best, score) : Math.min(best, score);
  }
  memo.set(key, best);
  return best;
}

export const game = defineGame({
  name: 'Tic Tac Toe',
  description: 'Two seats, nine cells, three in a line.',
  seats: 2,
  settings: {
    tie: {
      type: 'choice',
      label: 'A tie',
      description: 'Going on after a tie empties the board and lets the other player start.',
      default: 'end',
      options: [
        { value: 'end', label: 'The match ends' },
        { value: 'restart', label: 'Clear the board and go on' },
      ],
    },
  },
  setup: (): State => ({ cells: empty(), turn: 0, line: null, full: false }),
  turn: (s) => s.turn,
  moves: {
    mark(s, cell: number, { seat, settings }) {
      if (!Number.isInteger(cell) || cell < 0 || cell > 8) refuse('Pick a cell on the board');
      if (s.cells[cell] !== null) refuse('That cell is taken');
      s.cells[cell] = seat;
      s.line = lineOf(s.cells);
      if (s.line) return;
      if (!open(s.cells).length) {
        if (settings.tie === 'end') {
          s.full = true;
          return;
        }
        s.cells = empty();
      }
      s.turn = 1 - seat;
    },
  },
  end: (s) => (s.line ? { winners: [s.cells[s.line[0]]!] } : s.full ? { winners: [] } : null),
  bot(s, { seat, strength, random }) {
    const cells = s.cells.slice();
    const free = open(cells);
    const win = free.find((i) => wins(cells, i, seat));
    if (win !== undefined) return ['mark', win];
    if (strength === 'easy') return ['mark', random.pick(free)];
    const block = free.find((i) => wins(cells, i, 1 - seat));
    if (block !== undefined) return ['mark', block];
    if (strength === 'medium') return ['mark', random.pick(free)];
    if (free.length === 9) return ['mark', random.pick([0, 2, 4, 6, 8])];
    const memo = new Map<string, number>();
    const scores = free.map((i) => {
      cells[i] = seat;
      const score = search(cells, 1 - seat, seat, 1, memo);
      cells[i] = null;
      return score;
    });
    const top = Math.max(...scores);
    return ['mark', random.pick(free.filter((_, k) => scores[k] === top))];
  },
  boards: {
    wins: {
      title: 'Wins this week',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans === 2,
      score: (_, f) => (f.won ? 1 : 0),
    },
  },
});

function Mark({ seat }: { seat: number }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" data-piece={seat}>
      {seat === 0 ? <path d="M28 28 72 72M72 28 28 72" /> : <circle cx="50" cy="50" r="24" />}
    </svg>
  );
}

export default function View({ state, move, myTurn }: ViewProps<typeof game>) {
  return (
    <Board fill width={420}>
      <Seats scores={MARKS} />
      <Grid columns={3} gap={10} className="ttt">
        {state.cells.map((c, i) => {
          const won = state.line?.includes(i);
          return (
            <button
              key={i}
              type="button"
              className="ttt-cell"
              data-place={i}
              data-won={won || undefined}
              data-lost={(state.line && !won) || undefined}
              style={c === null ? undefined : { background: seatColor(c) }}
              aria-label={`Row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}, ${c === null ? 'empty' : MARKS[c]}`}
              aria-disabled={!myTurn || c !== null}
              onClick={() => myTurn && c === null && move('mark', i)}
            >
              {c !== null && <Mark seat={c} />}
            </button>
          );
        })}
      </Grid>
    </Board>
  );
}

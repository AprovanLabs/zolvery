import {
  Board,
  bestOf,
  defineGame,
  EdgeBoard,
  edgeGrid,
  Figure,
  refuse,
  Seats,
  Status,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';

const g = edgeGrid(4);

// Lines and boxes hold 0 when free, or the owner's seat plus 1.
const count = (boxes: number[], seat: number) => boxes.filter((b) => b === seat + 1).length;

// How many boxes the other player could grab in a row.
function giveaway(lines: number[]) {
  const next = lines.slice();
  let taken = 0;
  for (let pass = 0; pass < g.size; pass++) {
    const cell = g.cells.find((c) => g.drawn(next, c) === 3);
    if (cell === undefined) break;
    const edge = g.sides(cell).find((e) => !next[e])!;
    taken += g.closes(next, edge).length;
    next[edge] = 1;
  }
  return taken;
}

export const game = defineGame({
  name: 'Dots and Boxes',
  description: 'Draw lines, close boxes, and claim more of the sixteen than your rival.',
  seats: 2,
  setup: () => ({
    lines: g.fillEdges(0),
    boxes: g.fill(0),
    turn: 0,
    last: -1,
    again: false,
  }),
  turn: (s) => s.turn,
  moves: {
    draw(s, edge: number, { seat }) {
      if (!g.isEdge(edge)) refuse('Pick a line');
      if (s.lines[edge]) refuse('That line is already drawn');
      const closed = g.closes(s.lines, edge);
      s.lines[edge] = seat + 1;
      for (const c of closed) s.boxes[c] = seat + 1;
      s.last = edge;
      s.again = closed.length > 0;
      if (!s.again) s.turn = 1 - seat;
    },
  },
  end: (s) => {
    if (s.boxes.some((b) => !b)) return null;
    const a = count(s.boxes, 0);
    const b = count(s.boxes, 1);
    return {
      winners: a === b ? [] : [a > b ? 0 : 1],
      label: a === b ? 'A draw, 8 boxes each' : `Won ${Math.max(a, b)} to ${Math.min(a, b)}`,
    };
  },
  bot: (s, { random, strength }) => {
    const free = g.edges.filter((e) => !s.lines[e]);
    if (strength === 'easy' && random.next() < 0.3) return ['draw', random.pick(free)];
    const score = (e: number) => {
      const closed = g.closes(s.lines, e).length;
      if (closed) return 100 + closed;
      const after = s.lines.slice();
      after[e] = 1;
      return -giveaway(after);
    };
    return ['draw', bestOf(free, score, random)!];
  },
});

export default function View({ state, move, myTurn, turn, result }: ViewProps<typeof game>) {
  const send = useSend();
  const table = useTable();
  const active = turn[0] ?? 0;
  return (
    <Board width={420} accent="sky">
      <Seats scores={[count(state.boxes, 0), count(state.boxes, 1)]} />
      <EdgeBoard
        grid={g}
        dots
        guides
        maxCell={80}
        label="Dots and Boxes board"
        aim={myTurn ? active : null}
        edge={(e) => ({
          seat: state.lines[e] ? state.lines[e] - 1 : undefined,
          last: e === state.last,
          disabled: !!state.lines[e],
        })}
        cell={(i) => {
          const owner = state.boxes[i] - 1;
          if (owner < 0) return { label: `Open box ${g.name(i)}` };
          return {
            seat: owner,
            label: `Box ${g.name(i)}, ${table.name(owner)}`,
            content: <Figure name={owner ? 'square' : 'star'} seat={owner} />,
          };
        }}
        onEdge={myTurn ? (e) => send(() => move('draw', e)) : undefined}
      />
      <Status done={!!result} turn={!result && active}>
        {result
          ? result.label
          : `${state.again ? 'Box closed, go again! ' : ''}${
              myTurn ? `${table.turnOf(active)} Draw a line.` : table.waiting
            }`}
      </Status>
    </Board>
  );
}

import { useRef, useState } from 'react';
import {
  Board,
  bestOf,
  defineGame,
  EdgeBoard,
  edgeGrid,
  Figure,
  Meter,
  refuse,
  Seats,
  Stat,
  Stats,
  Status,
  useBoardMotion,
  useConfirm,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import './style.css';

const g = edgeGrid(7);
const FENCES = 6;
const LIMIT = 50;
const GOAL_ROW = [0, 6];

// A fence covers the tapped line and the one beside it.
const PAIR = g.edges.map((e) => {
  if (g.rim(e)) return -1;
  const [r, c] = g.edgeAt(e);
  const flat = g.flat(e);
  const n = flat ? c : r;
  const m = n < 6 ? n + 1 : n - 1;
  return g.edges.find((f) => {
    const [fr, fc] = g.edgeAt(f);
    return g.flat(f) === flat && fr === (flat ? r : m) && fc === (flat ? m : c);
  })!;
});

const LINKS = g.cells.map((c) => g.neighbors(c).map((n) => [n, g.between(c, n)]));

interface State {
  pos: number[];
  fences: number[];
  left: number[];
  turn: number;
  plies: number;
  last: number[];
  path: number[];
}

// The shortest way from a square to a seat's carrots, or null if fenced off.
function way(fences: number[], from: number, seat: number) {
  const back = g.cells.map(() => -1);
  back[from] = from;
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    let c = queue[i];
    if (g.row(c) === GOAL_ROW[seat]) {
      const edges: number[] = [];
      while (c !== from) {
        edges.push(g.between(c, back[c]));
        c = back[c];
      }
      return edges;
    }
    for (const [n, e] of LINKS[c]) {
      if (fences[e] || back[n] >= 0) continue;
      back[n] = c;
      queue.push(n);
    }
  }
  return null;
}

function hops(s: State, seat: number) {
  const other = s.pos[1 - seat];
  const open = (c: number) => LINKS[c].filter(([, e]) => !s.fences[e]).map(([n]) => n);
  const from = s.pos[seat];
  const out: number[] = [];
  for (const n of open(from)) {
    if (n !== other) {
      out.push(n);
      continue;
    }
    const beyond = g.at(2 * g.row(n) - g.row(from), 2 * g.col(n) - g.col(from));
    const around = open(n).filter((c) => c !== from);
    out.push(...(around.includes(beyond) ? [beyond] : around));
  }
  return out;
}

// The fences after building at `e`, or null when that isn't allowed.
function build(s: State, seat: number, e: number) {
  const f = PAIR[e];
  if (!s.left[seat] || f < 0 || s.fences[e] || s.fences[f]) return null;
  const next = s.fences.slice();
  next[e] = next[f] = seat + 1;
  return way(next, s.pos[0], 0) && way(next, s.pos[1], 1) ? next : null;
}

const distance = (s: State, seat: number) => way(s.fences, s.pos[seat], seat)!.length;

export const game = defineGame({
  name: 'Hedge Hoppers',
  description: 'Race your rabbit to the carrots and fence your rival in.',
  seats: 2,
  setup: (): State => ({
    pos: [g.at(6, 3), g.at(0, 3)],
    fences: g.fillEdges(0),
    left: [FENCES, FENCES],
    turn: 0,
    plies: 0,
    last: [],
    path: [],
  }),
  turn: (s) => s.turn,
  moves: {
    hop(s, to: number, { seat }) {
      if (!hops(s, seat).includes(to)) refuse('Your rabbit can’t hop there');
      s.path = [s.pos[seat], to];
      s.pos[seat] = to;
      s.last = [];
      s.turn = 1 - seat;
      s.plies++;
    },
    fence(s, e: number, { seat }) {
      if (!g.isEdge(e)) refuse('Pick a line');
      const next = build(s, seat, e);
      if (!next) refuse('A fence can’t go there');
      s.fences = next;
      s.left[seat]--;
      s.last = [e, PAIR[e]];
      s.path = [];
      s.turn = 1 - seat;
      s.plies++;
    },
  },
  end: (s) => {
    for (const seat of [0, 1])
      if (g.row(s.pos[seat]) === GOAL_ROW[seat])
        return { winners: [seat], label: 'A rabbit reached the carrots' };
    if (s.plies < LIMIT) return null;
    const a = distance(s, 0);
    const b = distance(s, 1);
    if (a === b) return { winners: [], label: 'Night fell with both equally close' };
    return { winners: [a < b ? 0 : 1], label: 'Night fell and the closer rabbit won' };
  },
  bot: (s, { seat, strength, random }) => {
    const other = 1 - seat;
    const mine = distance(s, seat);
    const path = way(s.fences, s.pos[other], other)!;
    const theirs = path.length;
    const noise = strength === 'easy' ? 2.5 : strength === 'medium' ? 0.8 : 0.05;
    const options: { move: ['hop' | 'fence', number]; score: number }[] = [];
    for (const to of hops(s, seat)) {
      const d = way(s.fences, to, seat)!.length;
      options.push({ move: ['hop', to], score: d === 0 ? 1000 : mine - d + random.next() * noise });
    }
    const near = g.edges.filter((e) => PAIR[e] >= 0 && (path.includes(e) || path.includes(PAIR[e])));
    for (const e of near) {
      const fences = build(s, seat, e);
      if (!fences) continue;
      const slow = way(fences, s.pos[other], other)!.length - theirs;
      const cost = way(fences, s.pos[seat], seat)!.length - mine;
      const urgent = theirs <= 1 && slow > 0 ? 20 : 0;
      options.push({ move: ['fence', e], score: slow - cost - 0.8 + urgent + random.next() * noise });
    }
    return bestOf(options, (o) => o.score, random)!.move;
  },
});

export default function View({ state, move, myTurn, me, turn, result }: ViewProps<typeof game>) {
  const table = useTable();
  const ref = useRef<HTMLDivElement>(null);
  const [aim, setAim] = useState<number | null>(null);
  const seat = turn[0] ?? 0;
  const fence = useConfirm((e: number) => move('fence', e), state.plies);
  const pick = myTurn ? (fence.held ?? aim) : null;
  const preview = pick !== null && build(state, seat, pick) ? [pick, PAIR[pick]] : [];
  const targets = myTurn && !result ? hops(state, seat) : [];
  useBoardMotion(ref, state.path.length ? [state.path] : []);
  useSound(state.plies, () => 'place');

  return (
    <Board width={440} accent="stone" material="wood">
      <Seats
        scores={[0, 1].map((s) => distance(state, s))}
        notes={[0, 1].map((s) => (
          <Meter key={s} label="Fences left" hideLabel value={state.left[s]} max={FENCES} seat={s} />
        ))}
      />
      <Stats>
        <Stat label="Turns until night" value={LIMIT - state.plies} figure="moon" />
      </Stats>
      <div ref={ref} className="z-grow garden">
        <EdgeBoard
          grid={g}
          label="Garden"
          maxCell={58}
          guides
          dots
          onEdge={myTurn ? fence.press : undefined}
          onAim={setAim}
          edge={(e) => {
            const owner = state.fences[e];
            return {
              on: !!owner,
              seat: owner ? owner - 1 : undefined,
              last: state.last.includes(e),
              hint: preview.includes(e),
              disabled: !myTurn || !build(state, seat, e),
              label: `${owner ? 'Fence' : 'Line'} ${g.edgeName(e)}`,
            };
          }}
          cell={(i) => {
            const rabbit = state.pos.indexOf(i);
            const goal = GOAL_ROW.indexOf(g.row(i));
            const can = targets.includes(i);
            const inside = (
              <span className="sq" data-place={i}>
                {rabbit >= 0 ? (
                  <span data-piece={`rabbit${rabbit}`}>
                    <Figure name="rabbit" seat={rabbit} />
                  </span>
                ) : goal >= 0 ? (
                  <Figure name="carrot" />
                ) : null}
              </span>
            );
            const what = rabbit >= 0 ? `Rabbit ${rabbit + 1}` : goal >= 0 ? `Carrots for rabbit ${goal + 1}` : 'Grass';
            return {
              seat: goal >= 0 ? goal : undefined,
              label: `${what}, ${g.name(i)}`,
              content: can ? (
                <button className="hop" aria-label={`Hop to ${g.name(i)}`} onClick={() => move('hop', i)}>
                  {inside}
                </button>
              ) : (
                inside
              ),
            };
          }}
        />
      </div>
      <Status turn={myTurn ? me : false} done={!!result}>
        {result
          ? result.label
          : !myTurn
            ? table.waiting
            : fence.held !== null
              ? 'Tap that line again to build.'
              : 'Hop to a circle, or tap a line to fence.'}
      </Status>
    </Board>
  );
}

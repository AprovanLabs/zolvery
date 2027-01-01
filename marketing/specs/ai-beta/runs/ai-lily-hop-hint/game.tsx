import {
  Board,
  Controls,
  defineGame,
  Grid,
  grid,
  HintButton,
  ORTHO,
  refuse,
  Stat,
  Stats,
  seatColor,
  ToolButton,
  useDraft,
  useMove,
  useSend,
  type ViewProps,
} from 'zolvery';

const g = grid(6);
const RAYS = g.cells.map((c) => ORTHO.map((d) => g.ray(c, d)));

// Where a frog can land: the next pad each way, or the one beyond if the other frog is there.
function landings(water: boolean[], from: number, other: number) {
  const out: number[] = [];
  for (const ray of RAYS[from]!) {
    for (const c of ray) {
      if (!water[c] && c !== other) {
        out.push(c);
        break;
      }
    }
  }
  return out;
}

const waterMap = (pads: number[]) => {
  const water = g.fill(true);
  for (const p of pads) water[p] = false;
  return water;
};

// Shortest route to the flower. A move is coded as frog * 36 + landing cell.
function solve(pads: number[], start: number[], flower: number, alone = false) {
  const water = waterMap(pads);
  const queue = [{ a: start[0]!, b: start[1]!, hops: 0, first: -1 }];
  const seen: Record<number, boolean> = { [start[0]! * 36 + start[1]!]: true };
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i]!;
    if (n.a === flower) return n;
    for (let f = 0; f < (alone ? 1 : 2); f++) {
      for (const to of landings(water, f ? n.b : n.a, f ? n.a : n.b)) {
        const a = f ? n.a : to;
        const b = f ? to : n.b;
        if (seen[a * 36 + b]) continue;
        seen[a * 36 + b] = true;
        queue.push({ a, b, hops: n.hops + 1, first: n.first < 0 ? f * 36 + to : n.first });
      }
    }
  }
  return null;
}

export const game = defineGame({
  name: 'Lily Hop',
  description: 'Hop across the lily pads and reach the flower in as few hops as you can.',
  daily: {},
  setup: ({ random }) => {
    // A safe little pond, used only if no better one turns up.
    let best = { pads: [30, 35, 5, 18], start: [30, 18], flower: 5, par: 2 };
    let bestScore = 0;
    for (let t = 0; t < 40 && bestScore < 105; t++) {
      const pads = random.shuffle(g.cells).slice(0, 14);
      const start = [pads[0]!, pads[1]!];
      const flower = pads[2]!;
      const found = solve(pads, start, flower);
      if (!found || found.hops < 2 || found.hops > 10) continue;
      const solo = solve(pads, start, flower, true);
      const needsFriend = !solo || solo.hops > found.hops;
      const score = (needsFriend ? 100 : 0) + Math.min(found.hops, 7);
      if (score > bestScore) {
        bestScore = score;
        best = { pads, start, flower, par: found.hops };
      }
    }
    return { ...best, frogs: best.start.slice(), history: [] as number[][] };
  },
  moves: {
    hop(s, code: number) {
      if (!Number.isInteger(code) || code < 0 || code >= 72) refuse('Pick a lily pad');
      const f = Math.floor(code / 36);
      const to = code % 36;
      if (!landings(waterMap(s.pads), s.frogs[f]!, s.frogs[1 - f]!).includes(to))
        refuse('That frog cannot hop there');
      s.history.push(s.frogs.slice());
      s.frogs[f] = to;
    },
    undo(s) {
      const back = s.history.pop();
      if (!back) refuse('Nothing to undo');
      s.frogs = back;
    },
    reset(s) {
      s.frogs = s.start.slice();
      s.history = [];
    },
  },
  end: (s) =>
    s.frogs[0] === s.flower
      ? { winners: [0], label: `Reached the flower in ${s.history.length} hops` }
      : null,
  bot: (v) => {
    const found = solve(v.pads, v.frogs, v.flower);
    return found && found.first >= 0 ? ['hop', found.first] : ['reset'];
  },
  boards: {
    today: {
      title: 'Fewest hops',
      period: 'day',
      keep: 'first',
      score: (s) => (s.frogs[0] === s.flower ? s.history.length : null),
      order: 'asc',
      tiebreak: 'time',
    },
  },
});

const art = {
  viewBox: '0 0 48 48',
  width: '100%',
  height: '100%',
  stroke: 'var(--z-ink)',
  strokeWidth: 2.8,
  strokeLinejoin: 'round',
  strokeLinecap: 'round',
} as const;

function Pond({ flower, frog }: { flower: boolean; frog: number }) {
  return (
    <svg {...art} aria-hidden="true">
      <path d="M24 25L37 7A21 21 0 1 0 44 16Z" fill="var(--z-good)" />
      {flower && frog < 0 && (
        <g fill="#ff9ec4">
          {[[24, 14], [34, 22], [30, 33], [18, 33], [14, 22]].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="7" />
          ))}
          <circle cx="24" cy="25" r="6" fill="var(--z-hold)" />
        </g>
      )}
      {frog >= 0 && (
        <g className="z-appear">
          <ellipse cx="24" cy="29" rx="15" ry="12" fill={seatColor(frog ? 3 : 1)} />
          <circle cx="16" cy="17" r="6" fill="#fff" />
          <circle cx="32" cy="17" r="6" fill="#fff" />
          <circle cx="16" cy="17" r="1.5" fill="var(--z-ink)" />
          <circle cx="32" cy="17" r="1.5" fill="var(--z-ink)" />
          <path d="M17 31Q24 36 31 31" fill="none" />
        </g>
      )}
    </svg>
  );
}

export default function View({ state, move, myTurn, result }: ViewProps<typeof game>) {
  const send = useSend();
  const [showHint, setShowHint] = useDraft(false);
  const hint = showHint ? solve(state.pads, state.frogs, state.flower) : null;
  const hintFrom = hint && hint.first >= 0 ? state.frogs[Math.floor(hint.first / 36)] : -1;
  const hintTo = hint && hint.first >= 0 ? hint.first % 36 : -1;
  const water = waterMap(state.pads);
  const moves = state.frogs.flatMap((from, f) =>
    landings(water, from, state.frogs[1 - f]!).map((to) => ({ from, to, code: f * 36 + to })),
  );
  const sel = useMove(myTurn ? moves : [], (m) => send(() => move('hop', m.code)));
  return (
    <Board width={420} accent="leaf">
      <Stats>
        <Stat label="Hops" value={state.history.length} big />
        <Stat label="Best possible" value={state.par} figure="flower" />
      </Stats>
      <Grid
        columns={6}
        look="framed"
        label="Pond"
        motion={false}
        onCell={myTurn ? sel.pick : undefined}
        cell={(i) => {
          const frog = state.frogs.indexOf(i);
          const flower = i === state.flower;
          const what =
            frog === 0 ? 'Orange frog' : frog === 1 ? 'Purple frog' : flower ? 'Flower' : water[i] ? 'Water' : 'Lily pad';
          const look = sel.cell(i);
          return {
            ...look,
            label: `${what}, ${g.name(i)}${i === hintFrom ? ', suggested frog' : i === hintTo ? ', suggested landing' : ''}`,
            color: 'var(--z-soft)',
            mark: look.mark || (i === hintTo ? 'dot' : undefined),
            tone: look.selected || look.mark || i === hintFrom || i === hintTo ? 'hold' : undefined,
            content: water[i] ? null : <Pond flower={flower} frog={frog} />,
          };
        }}
      />
      <Controls
        status={
          result
            ? state.history.length <= state.par
              ? 'A perfect route!'
              : 'You reached the flower!'
            : showHint && hintFrom !== -1
              ? 'Hop the highlighted frog to the highlighted pad.'
              : sel.from === null
              ? 'Get the orange frog to the flower. Tap a frog.'
              : 'Tap a yellow pad to hop.'
        }
      >
        <HintButton onClick={() => setShowHint(true)}>Show next hop</HintButton>
        <ToolButton tool="undo" disabled={!state.history.length} onClick={() => send(() => move('undo'))} />
        <ToolButton tool="reset" disabled={!state.history.length} onClick={() => send(() => move('reset'))} />
      </Controls>
    </Board>
  );
}

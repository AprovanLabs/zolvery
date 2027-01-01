import { useState } from 'react';
import {
  Board,
  defineGame,
  Figure,
  Grid,
  grid,
  refuse,
  Stat,
  Stats,
  Status,
  useConfirm,
  useSend,
  type ViewProps,
} from 'zolvery';

const g = grid(6);
const LIMIT = 12;

type Moth = { at: number; size: number };
type Night = { rocks: number[]; moths: Moth[]; used: number[] };

// Where a moth at `from` ends up when a lantern is lit at `lamp`.
function fly(from: number, lamp: number, rocks: number[]) {
  const to = g.at(
    g.row(from) + Math.sign(g.row(lamp) - g.row(from)),
    g.col(from) + Math.sign(g.col(lamp) - g.col(from)),
  );
  return rocks.includes(to) ? from : to;
}

function swarm(n: Night, lamp: number): Moth[] {
  const out: Moth[] = [];
  for (const m of n.moths) {
    const at = fly(m.at, lamp, n.rocks);
    const there = out.find((o) => o.at === at);
    if (there) there.size += m.size;
    else out.push({ at, size: m.size });
  }
  return out;
}

const spread = (moths: Moth[]) =>
  moths.reduce(
    (sum, a, i) => sum + 100 + moths.slice(i + 1).reduce((t, b) => t + g.distance(a.at, b.at), 0),
    0,
  );

const open = (n: Night, i: number) => !n.rocks.includes(i) && !n.used.includes(i);

// A steady helper: the lantern that draws the moths closest together.
function guide(n: Night) {
  let best = -1;
  let low = Infinity;
  for (const i of g.cells) {
    if (!open(n, i)) continue;
    const score = spread(swarm(n, i));
    if (score < low) {
      low = score;
      best = i;
    }
  }
  return best;
}

function solveLength(start: Night) {
  const n = { ...start, used: [] as number[] };
  while (n.moths.length > 1 && n.used.length < LIMIT) {
    const lamp = guide(n);
    n.moths = swarm(n, lamp);
    n.used.push(lamp);
  }
  return n.moths.length === 1 ? n.used.length : 0;
}

export const game = defineGame({
  name: 'Moth Lantern',
  description: 'Light lanterns to lure every moth into one fluttering cluster.',
  daily: {},
  setup: ({ random }) => {
    const base = { used: [] as number[], paths: [] as number[][] };
    for (let t = 0; t < 20; t++) {
      const cells = random.shuffle(g.cells);
      const rocks = cells.slice(0, 7);
      const moths = cells.slice(7, 13).map((at) => ({ at, size: 1 }));
      const par = solveLength({ rocks, moths, used: [] });
      if (par >= 4) return { ...base, rocks, moths, par };
    }
    return {
      ...base,
      rocks: [] as number[],
      moths: [0, 14, 35].map((at) => ({ at, size: 1 })),
      par: solveLength({ rocks: [], moths: [0, 14, 35].map((at) => ({ at, size: 1 })), used: [] }),
    };
  },
  moves: {
    light(s, lamp: number) {
      if (!g.isCell(lamp)) refuse('Pick a tile');
      if (!open(s, lamp)) refuse('No lantern can go there');
      s.paths = s.moths
        .map((m) => [m.at, fly(m.at, lamp, s.rocks)])
        .filter(([a, b]) => a !== b);
      s.moths = swarm(s, lamp);
      s.used.push(lamp);
    },
  },
  end: (s) => {
    if (s.moths.length === 1) return { winners: [0], label: `Gathered with ${s.used.length} lanterns` };
    return s.used.length >= LIMIT ? { winners: [], label: 'Out of lanterns' } : null;
  },
  bot: (v) => ['light', guide(v)],
  boards: {
    today: {
      title: 'Fewest lanterns today',
      score: (s, { won }) => (won ? s.used.length : null),
      tiebreak: 'time',
      order: 'asc',
      period: 'day',
      keep: 'first',
    },
  },
});

function MothArt() {
  return (
    <svg viewBox="0 0 48 48" width="85%" height="85%" aria-hidden="true">
      <g stroke="var(--z-ink)" strokeWidth={2.8} strokeLinejoin="round" strokeLinecap="round">
        <path d="M24 18C14 4 2 9 5 20c2 7 10 8 19 4C33 28 41 27 43 20 46 9 34 4 24 18Z" fill="var(--z-accent)" />
        <path d="M23 26C13 24 7 33 12 39c5 5 11-2 12-9 1 7 7 14 12 9 5-6-1-15-11-13Z" fill="#fff" />
        <path d="M24 17v18M22 14l-5-8M26 14l5-8" fill="none" />
      </g>
    </svg>
  );
}

export default function View({ state, move, myTurn, result }: ViewProps<typeof game>) {
  const send = useSend();
  const [hover, setHover] = useState<number | null>(null);
  const confirm = useConfirm((i: number) => send(() => move('light', i)));
  const aim = confirm.held ?? hover;
  const next = myTurn && aim !== null && open(state, aim) ? swarm(state, aim) : [];
  const lamp = state.used.at(-1);

  return (
    <Board accent="lilac" width={420}>
      <Stats>
        <Stat label="Lanterns" value={`${state.used.length}/${LIMIT}`} figure="bulb" />
        <Stat label="Par" value={state.par} />
        <Stat label="Clusters" value={state.moths.length} />
      </Stats>
      <Grid
        columns={6}
        look="framed"
        label="Garden at night"
        paths={state.paths}
        onAim={setHover}
        onCell={myTurn ? (i) => open(state, i) && confirm.press(i) : undefined}
        cell={(i) => {
          const moth = state.moths.find((m) => m.at === i);
          const rock = state.rocks.includes(i);
          const used = state.used.includes(i);
          const landing = next.some((m) => m.at === i);
          const what = moth ? `${moth.size} moths` : rock ? 'Rock' : used ? 'Burnt spot' : 'Grass';
          return {
            label: `${g.name(i)}: ${what}${landing ? ', moths would land here' : ''}`,
            content: moth ? (
              <MothArt />
            ) : rock ? (
              <Figure name="rock" />
            ) : i === lamp ? (
              <Figure name="bulb" />
            ) : null,
            piece: moth ? 'moth' : false,
            note: moth && moth.size > 1 ? String(moth.size) : undefined,
            tone: i === confirm.held ? 'hold' : landing ? 'soft' : used ? 'used' : undefined,
            mark: landing && !moth ? 'dot' : undefined,
            last: i === lamp,
            won: !!result && !!result.winners.length && !!moth,
            disabled: rock || used,
          };
        }}
      />
      <Status done={!!result}>
        {result
          ? result.label
          : confirm.held !== null
            ? 'Tap again to light it.'
            : 'Light a tile. Every moth flies one step toward it.'}
      </Status>
    </Board>
  );
}

import type { CSSProperties } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  Seats,
  Status,
  seatColor,
  Tower,
  useDraft,
  useMove,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  canClimb,
  g,
  type Move,
  movesOf,
  NEAR,
  outcome,
  owner,
  reachedTop,
  SIZE,
  start,
  step,
  TOP,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Leave a Step',
  description: 'Every square you leave rises. Climb to the top before your rival does.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: (s) => s.turn,
  moves: {
    step(s, m: Move, { seat }) {
      step(s, seat, m);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => ['step', choose(s, strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

/** Higher blocks are darker, and the winning one is green. */
const SHADES = ['#ffffff', '#dcdce2', '#a4a4b0', 'var(--z-good)'];
const BLOCKS = [0, 1, 2, 3, 4].map((n) => SHADES.slice(0, n).map((color) => ({ color })));

/** Each seat's climber has a head of its own shape. */
function Climber({ seat, small }: { seat: number; small?: boolean }) {
  return (
    <svg
      className={small ? 's-climber s-small' : 's-climber'}
      data-piece={small ? undefined : `climber${seat}`}
      viewBox="0 0 40 44"
      style={{ '--seat': seatColor(seat) } as CSSProperties}
      aria-hidden="true"
    >
      <path d="M7 41c0-5 3-7 6-9 2-3 3-6 3-10h8c0 4 1 7 3 10 3 2 6 4 6 9z" />
      {seat === 0 ? (
        <circle cx="20" cy="12.5" r="10.5" />
      ) : (
        <rect x="10" y="2.5" width="20" height="19.5" rx="4" />
      )}
      <path d="M12 23h16" />
    </svg>
  );
}

const where = (level: number) => (level ? `level ${level}` : 'the ground');

export default function View({ state, move, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { levels, pieces, turn, last, made, winner } = state;
  const list = table.active ? movesOf(state) : [];
  const go = (m: Move) => send(() => move('step', { from: m.from, to: m.to }));
  const sel = useMove(list, go);
  const [aim, setAim] = useDraft<number | null>(null);
  const [drag, setDrag] = useDraft<number | null>(null);

  // With only one piece free, it is chosen already.
  const only = list.length && list.every((m) => m.from === list[0].from) ? list[0].from : null;
  const from = drag ?? sel.from ?? only;
  const targets = list.filter((m) => m.from === from).map((m) => m.to);
  const movable = (i: number) => list.some((m) => m.from === i);

  const press = (i: number) => {
    if (from !== null && targets.includes(i)) go({ from, to: i });
    else sel.pick(i);
  };
  const onDrag = (a: number, b: number, done: boolean) => {
    if (!movable(a)) return;
    setDrag(done ? null : a);
    setAim(done ? null : b);
    if (done && list.some((m) => m.from === a && m.to === b)) go({ from: a, to: b });
  };

  const top = reachedTop(state);
  const cell = (i: number): Cell => {
    const level = levels[i];
    const k = pieces.indexOf(i);
    const seat = k < 0 ? null : owner(k);
    const target = targets.includes(i);
    const high = from !== null && k < 0 && NEAR[from].includes(i) && !canClimb(levels, from, i);
    const words = [g.name(i)];
    if (seat !== null) words.push(`${table.whose(seat)} piece`);
    words.push(level ? `level ${level}` : 'ground');
    if (target) words.push(level === TOP ? 'step here to win' : 'step here');
    else if (movable(i)) words.push('can move');
    else if (high) words.push('too high');
    return {
      label: words.join(', '),
      selected: i === from || undefined,
      disabled: !target && !movable(i),
      last: !!last && (last.from === i || last.to === i),
      won: winner !== null && (top ? last!.to === i : seat === winner),
      className: [
        's-cell',
        `s-l${level}`,
        target && level === TOP && 's-win',
        last?.from === i && 's-rose',
        winner !== null && !top && seat === 1 - winner && 's-stuck',
      ]
        .filter(Boolean)
        .join(' '),
      content: (
        <Tower ground shape="square" layers={BLOCKS[level]} count>
          {seat !== null ? (
            <Climber seat={seat} />
          ) : target ? (
            <i className="s-dot" />
          ) : high ? (
            <i className="s-no" />
          ) : null}
        </Tower>
      ),
    };
  };

  const highest = [0, 1].map((s) => Math.max(levels[pieces[s * 2]], levels[pieces[s * 2 + 1]]));
  const canWin = list.some((m) => levels[m.to] === TOP);

  let hint: string;
  if (winner !== null)
    hint = top
      ? `${table.say(winner, 'reached', 'reached')} level ${TOP}.`
      : `${table.say(1 - winner, 'have', 'has')} no moves left.`;
  else if (result) hint = 'The match ended early.';
  else if (!table.active) hint = table.waiting;
  else if (from !== null && aim !== null && targets.includes(aim)) {
    const [a, b] = [levels[from], levels[aim]];
    hint =
      b === TOP
        ? `Climb to level ${TOP} and win.`
        : `${b > a ? 'Climb' : b < a ? 'Drop' : 'Step'} to ${where(b)}. Leave level ${a + 1} behind.`;
  } else if (canWin) hint = `${table.turnOf(turn)} Climb to level ${TOP} to win.`;
  else if (from !== null) hint = 'Choose where to step.';
  else if (made < 2) hint = `${table.turnOf(turn)} Pick a piece. The square it leaves will rise.`;
  else hint = `${table.turnOf(turn)} Pick a piece to move.`;

  return (
    <Board accent="stone" width={500} className="leave-a-step">
      <Seats
        notes={highest.map((h, s) => (
          <span key={s} className="s-note">
            <Climber seat={s} small />
            Level {h} of {TOP}
          </span>
        ))}
      />
      <Grid
        columns={SIZE}
        look="framed"
        gap={4}
        aspect={0.92}
        maxCell={84}
        label="Board"
        flip={table.bottom === 1}
        cell={cell}
        paths={last ? [[last.from, last.to]] : []}
        onCell={press}
        onDrag={onDrag}
        onAim={setAim}
        onKey={(k) => {
          if (k !== 'Escape' || sel.from === null) return false;
          sel.clear();
          return true;
        }}
      />
      <Status className="s-hint" turn={table.active && turn} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}

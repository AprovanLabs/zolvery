import {
  Board,
  type Cell,
  defineGame,
  Grid,
  Seats,
  Status,
  seatColor,
  Token,
  type Trail,
  useDraft,
  useKeepFocus,
  useKeys,
  useMove,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  g,
  legal,
  type Move,
  outcome,
  PIECES,
  play,
  QUICK,
  QUIET_LIMIT,
  start,
  winner,
} from './board';
import { choose } from './bot';
import { courseOf, LINES, RIM, SHAPE } from './shape';
import './style.css';

export const game = defineGame({
  name: 'Surakarta',
  description: 'Race around the corner loops to capture in this strategy game from Java.',
  seats: 2,
  settings: {
    length: {
      type: 'choice',
      label: 'Captures to win',
      options: [
        { value: 'quick', label: '6' },
        { value: 'classic', label: 'All 12' },
      ],
      default: 'quick',
    },
  },
  setup: ({ settings }) => start(settings.length === 'classic' ? PIECES : QUICK),
  turn: (s) => s.turn,
  moves: {
    move(s, m: { from: number; to: number }) {
      play(s, m);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => {
    const [from, to] = choose(s, strength, random);
    return ['move', { from, to }];
  },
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

const Ground = () => (
  <>
    <path className="sk-rim" d={RIM} />
    <path className="sk-line" d={LINES[1]} />
    <path className="sk-line" d={LINES[0]} />
  </>
);

const ending = (over: string, goal: number, level: boolean) => {
  if (over === 'taken')
    return goal === PIECES ? 'Every piece is captured.' : `${goal} pieces captured.`;
  if (over === 'stuck') return 'No moves left.';
  const why = over === 'repeat' ? 'Same position three times.' : 'No capture for 20 moves each.';
  return `${why} ${level ? 'A draw.' : 'More captures wins.'}`;
};

export default function View({ state, move, result, seq }: ViewProps<typeof game>) {
  const { board, turn, taken, goal, last, quiet, over } = state;
  const table = useTable();
  const send = useSend();
  const [aim, setAim] = useDraft<number | null>(null);
  const [why, setWhy] = useDraft('');
  useKeepFocus(table.active && seq);

  const open = table.active ? legal(board, turn) : [];
  const sel = useMove(open, (m) => send(() => move('move', { from: m.from, to: m.to })));
  const hunts = open.filter((m) => m.run);
  const here = hunts.filter((m) => m.from === sel.from);
  const aimed = here.find((m) => m.to === aim);
  useKeys((k) => {
    if (k !== 'Escape' || sel.from === null) return;
    sel.clear();
    return true;
  });

  const press = (i: number) => {
    setWhy('');
    if (board[i] === turn + 1 && !open.some((m) => m.from === i)) {
      sel.clear();
      return setWhy('That piece is boxed in.');
    }
    // Pressing an enemy first picks up the piece that can capture it.
    if (board[i] === 2 - turn && !sel.targets.includes(i)) {
      const taker = hunts.find((m) => m.to === i);
      if (taker) sel.pick(taker.from);
      return;
    }
    sel.pick(i);
  };

  const prev = 1 - turn;
  const course = last ? courseOf(last) : [];
  const trail: (number[] | Trail)[] = [];
  const route = (m: Move, width: number, strong: boolean) => {
    const cells = courseOf(m);
    if (strong) trail.push({ cells, color: 'var(--z-ink)', width: width + 0.08 });
    trail.push({ cells, color: seatColor(turn), width, arrow: strong, inset: strong ? 0.42 : 0 });
  };
  if (sel.from !== null) {
    for (const m of here) if (m !== aimed) route(m, aimed ? 0.1 : 0.18, !aimed);
    if (aimed) route(aimed, 0.22, true);
  } else if (last?.run) {
    trail.push({ cells: course, color: seatColor(prev), width: 0.16 });
  }

  const news = last?.run ? `${table.say(prev, 'captured', 'captured')} a piece. ` : '';
  const lead = table.shared ? `${table.turnOf(turn)} ` : '';
  let hint: string;
  if (over) hint = ending(over, goal, winner(state) < 0);
  else if (result) hint = 'The match ended early.';
  else if (!table.active) hint = table.waiting;
  else if (why) hint = why;
  else if (sel.from !== null)
    hint = here.length ? 'Capture a ringed piece, or step.' : 'Choose where to step.';
  else if (!last) hint = `${lead}Capture ${goal} pieces by going around loops.`;
  else if (quiet >= QUIET_LIMIT - 10)
    hint = `${lead}The game ends after ${QUIET_LIMIT - quiet} more ${QUIET_LIMIT - quiet === 1 ? 'move' : 'moves'} without a capture.`;
  else if (hunts.length) hint = `${news || lead}Pick a marked piece to capture.`;
  else hint = `${news}${table.turnOf(turn)}`;

  const cell = (i: number): Cell => {
    const p = board[i];
    const target = sel.targets.includes(i);
    const own = table.active && p === turn + 1;
    const ready = sel.from === null && hunts.some((m) => m.from === i);
    const prey = p === 2 - turn && hunts.some((m) => m.to === i);
    const words = [g.name(i), p ? `${table.whose(p - 1)} piece` : 'empty'];
    if (target) words.push(p ? 'capture here' : 'move here');
    else if (ready) words.push('can capture');
    else if (prey) words.push('can be captured');
    return {
      label: words.join(', '),
      selected: i === sel.from || undefined,
      disabled: !(target || own || prey),
      mark: target ? (p ? 'ring' : 'dot') : undefined,
      tone: ready ? 'hold' : undefined,
      last: !over && (last?.to === i || last?.from === i),
      won: over === 'taken' && last?.to === i,
      piece: p || false,
      content: p ? <Token seat={p - 1} marked /> : null,
    };
  };

  return (
    <Board accent="sand" width={520} className="surakarta">
      <Seats
        scores={taken.map((n, s) => (
          <span key={s} className="sk-score">
            <Token seat={s} marked size={22} label="Captured" />
            {n}/{goal}
          </span>
        ))}
      />
      <Grid
        className="sk-board"
        label="Board"
        places={SHAPE}
        ground={<Ground />}
        look="pegs"
        maxCell={52}
        flip={table.bottom === 1}
        motion="glide"
        trail={trail}
        paths={last ? [course] : []}
        cell={cell}
        onCell={press}
        onAim={setAim}
      />
      <Status turn={table.active && turn} done={!!result} error={!!why && table.active}>
        {hint}
      </Status>
    </Board>
  );
}

import { useMemo } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Grid,
  type Jump,
  refuse,
  Seats,
  Status,
  Token,
  useDraft,
  useMove,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  advance,
  CORNER,
  EMPTY,
  G,
  home,
  opposite,
  piecesOf,
  ROUNDS,
  rulesOf,
  start,
} from './board';
import { choose } from './bot';
import './style.css';

export const game = defineGame({
  name: 'Chinese Checkers',
  description: 'Hop your marbles across the star before anyone else.',
  seats: [2, 6],
  settings: {
    marbles: {
      type: 'choice',
      label: 'Marbles',
      options: [
        { value: '10', label: '10 each' },
        { value: '6', label: '6 each' },
      ],
      default: '10',
    },
    jumps: {
      type: 'choice',
      label: 'Jumps',
      description:
        'Long jumps let you jump a distant marble and land as far beyond it as you started before it.',
      options: [
        { value: 'classic', label: 'Classic' },
        { value: 'long', label: 'Long jumps' },
      ],
      default: 'classic',
    },
  },
  setup: ({ seats, settings }) =>
    start(seats, settings.jumps === 'long', settings.marbles === '6' ? 6 : 10),
  turn: (s) => s.turn,
  moves: {
    move(s, m: { from: number; to: number }) {
      if (!m || typeof m !== 'object' || !G.isCell(m.from) || !G.isCell(m.to))
        refuse('Pick a marble and where it goes');
      if (s.board[m.from] !== s.turn + 1) refuse('Pick one of your own marbles');
      if (s.board[m.to] !== EMPTY) refuse('That hole is taken');
      const path = rulesOf(s, s.turn).path(s.board, m.from, m.to);
      if (!path) refuse("That marble can't get there");
      advance(s, path);
    },
  },
  end: (s) => {
    if (s.over === 'home') {
      const w = s.winners[0];
      const n = home(s, w);
      return {
        winners: s.winners,
        label: n === s.each ? `All ${n} marbles home` : 'Filled every open hole in the goal',
      };
    }
    if (s.over === 'limit')
      return {
        winners: s.winners,
        label:
          s.winners.length > 1
            ? `Level after ${ROUNDS} rounds`
            : `Furthest along after ${ROUNDS} rounds`,
      };
    return null;
  },
  bot: (s, { seat, strength, random }) => {
    const path = choose(s, seat, strength, random);
    return ['move', { from: path[0], to: path[path.length - 1] }];
  },
  boards: {
    wins: {
      title: 'Wins this week',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const NONE: Jump[] = [];

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { board, corners, turn, each } = state;
  const active = table.active;
  const n = corners.length;

  const moves = useMemo(
    () =>
      active ? piecesOf(board, turn).flatMap((i) => rulesOf(state, turn).moves(board, i)) : NONE,
    [active, state, board, turn],
  );
  const sel = useMove(moves, ({ from, to }) => send(() => move('move', { from, to })));
  const [aim, setAim] = useDraft<number | null>(null);
  const aimed =
    sel.from === null ? undefined : moves.find((m) => m.from === sel.from && m.to === aim);

  const last = state.recent[state.recent.length - 1]?.path;
  const trail = aimed ? aimed.path : sel.from === null ? last : undefined;
  const goalOf = corners.map(opposite);
  const winner = result && state.over === 'home' ? state.winners[0] : -1;

  const cell = (i: number): Cell => {
    const c = sel.cell(i);
    const owner = board[i] - 1;
    const k = CORNER[i];
    const racer = k < 0 ? -1 : goalOf.indexOf(k);
    const what = owner < 0 ? 'empty' : `${table.whose(owner)} marble`;
    const whose = racer < 0 ? '' : table.whose(racer);
    const where = racer < 0 ? '' : `, in ${whose === 'Your' ? 'your' : whose} goal`;
    const go = c.mark ? ', move here' : '';
    return {
      ...c,
      seat: racer < 0 ? undefined : racer,
      last: sel.from === null && !!last && i === last[last.length - 1],
      won: owner >= 0 && owner === winner,
      label: `${G.name(i)}, ${what}${where}${go}`,
      content: owner < 0 ? null : <Token seat={owner} marked />,
    };
  };

  const roundsLeft = ROUNDS - Math.floor(state.turns / n);
  let hint: string;
  if (result) {
    if (state.over === '') hint = 'The match ended early.';
    else if (state.winners.length > 1) hint = 'Neck and neck.';
    else if (state.over === 'limit')
      hint = `${table.say(state.winners[0], 'were', 'was')} furthest along.`;
    else hint = `${table.say(state.winners[0], 'made', 'made')} it across.`;
  } else if (!active) hint = table.waiting;
  else if (aimed && aimed.path.length > 2) hint = `${aimed.path.length - 1} jumps.`;
  else if (sel.from !== null) hint = 'Choose where to go.';
  else if (roundsLeft <= 10)
    hint = `${table.turnOf(turn)} ${roundsLeft} ${roundsLeft === 1 ? 'round' : 'rounds'} left.`;
  else if (state.turns < n) hint = `${table.turnOf(turn)} Race to the far corner.`;
  else hint = `${table.turnOf(turn)} Choose a marble.`;

  return (
    <Board accent="sand" width={760} className={`cc cc-${n}`}>
      <Seats
        compact={n > 2}
        label="Players"
        scores={corners.map((_, s) => (
          <span key={s} className="cc-score">
            <Token seat={s} marked />
            <span role="img" aria-label={`${home(state, s)} of ${each} home`}>
              {home(state, s)}
              <small>/{each}</small>
            </span>
          </span>
        ))}
      />
      <Grid
        hex={G}
        look="pegs"
        label="Board"
        maxCell={40}
        turn={-corners[table.bottom]}
        cell={cell}
        paths={last ? [last] : undefined}
        trail={trail ? [trail] : undefined}
        onCell={sel.pick}
        onAim={setAim}
        onKey={(key) => {
          if (key !== 'Escape' || sel.from === null) return false;
          sel.clear();
          return true;
        }}
      />
      <Status turn={active ? turn : null} done={!!result}>
        {hint}
      </Status>
    </Board>
  );
}

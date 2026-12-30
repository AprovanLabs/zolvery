import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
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
  apply,
  closes,
  count,
  EMPTY,
  type Ending,
  flies,
  G,
  isPoint,
  LINKS,
  millsAt,
  type Play,
  QUIET_LIMIT,
  start,
  steps,
  takeable,
} from './board';
import { choose } from './bot';

export const game = defineGame({
  name: "Nine Men's Morris",
  description: 'Line up three pieces to take one from your opponent.',
  seats: 2,
  setup: () => start(),
  turn: (s) => s.turn,
  moves: {
    play(s, m: Play) {
      if (!m || typeof m !== 'object' || !isPoint(m.to) || (m.from !== -1 && !isPoint(m.from)))
        refuse('Pick a point on the board');
      const { from, to } = m;
      const take = m.take ?? -1;
      if (s.board[to] !== EMPTY) refuse('That point is taken');
      if (s.hand[s.turn] > 0 && from >= 0) refuse('Place all your pieces first');
      if (!steps(s.board, s.hand, s.turn).some((x) => x.from === from && x.to === to))
        refuse('Move one of your pieces along a line');
      if (closes(s.board, from, to, s.turn)) {
        if (!takeable(s.board, 1 - s.turn).includes(take))
          refuse('Take a piece outside a mill when you can');
      } else if (take !== -1) refuse('Make a mill to take a piece');
      advance(s, { from, to, take });
    },
  },
  end: (s) => {
    if (s.over === 'two' || s.over === 'stuck') return { winners: [s.turn] };
    if (s.over === 'repeat') return { winners: [], label: 'Draw by repetition' };
    if (s.over === 'quiet')
      return { winners: [], label: 'Draw after 50 moves each without a capture' };
    return null;
  },
  bot: (s, { strength, random }) => ['play', choose(s, strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans === 2 && f.won,
      score: () => 1,
    },
  },
});

type Step = { from: number; to: number };

const ENDINGS: Record<Exclude<Ending, 'two' | 'stuck'>, string> = {
  repeat: 'The same position came up three times.',
  quiet: 'Fifty moves each without a capture.',
};

export default function View({ state, result, move }: ViewProps<typeof game>) {
  const { turn, hand, last, over, seen } = state;
  const table = useTable();
  const send = useSend();
  const [draft, setDraft] = useDraft<Step | null>(null);
  const pending = table.active ? draft : null;
  const placing = hand[turn] > 0;
  const flying = flies(state.board, hand, turn);
  const open = table.active && !pending ? steps(state.board, hand, turn) : [];

  const go = (m: Step) => {
    if (closes(state.board.slice(), m.from, m.to, turn)) setDraft(m);
    else send(() => move('play', { ...m, take: -1 }));
  };
  const sel = useMove(placing ? [] : open, go);

  const board = pending ? apply(state.board.slice(), { ...pending, take: -1 }, turn) : state.board;
  const victims = pending ? takeable(board, 1 - turn) : [];
  const recent = pending ?? last;
  const shown = pending ?? (last && last.take >= 0 ? last : null);
  const lit = shown ? millsAt(board, shown.to) : [];

  const press = (i: number) => {
    if (pending) send(() => move('play', { ...pending, take: i }));
    else if (placing) go({ from: -1, to: i });
    else sel.pick(i);
  };

  const quiet = seen.length - 1;
  const mover = over === 'two' || over === 'stuck' ? turn : 1 - turn;
  let hint: string;
  if (over === 'two') hint = `${table.say(1 - turn, 'have', 'has')} too few pieces to make a mill.`;
  else if (over === 'stuck') hint = `${table.say(1 - turn, 'are', 'is')} blocked in.`;
  else if (over) hint = ENDINGS[over];
  else if (result) hint = 'The game is over.';
  else if (!table.active) hint = table.waiting;
  else if (pending) hint = 'A mill! Choose a piece to take.';
  else if (sel.from !== null) hint = flying ? 'Fly to any open point.' : 'Choose where to move.';
  else if (quiet >= QUIET_LIMIT - 20)
    hint = `Draw after ${QUIET_LIMIT - quiet} more moves without a capture.`;
  else if (last && last.take >= 0)
    hint = `${table.say(mover, 'made', 'made')} a mill. ${table.turnOf(turn)}`;
  else if (placing) hint = `${table.turnOf(turn)} Place a piece.`;
  else if (flying) hint = `${table.turnOf(turn)} Fly a piece to any open point.`;
  else hint = `${table.turnOf(turn)} Move a piece along a line.`;

  const left = hand.map((n, seat) => (pending && seat === turn && placing ? n - 1 : n));
  const anyLeft = hand[0] + hand[1] > 0;

  return (
    <Board accent="sand">
      <Seats
        scores={[0, 1].map((seat) => count(board, seat) + left[seat])}
        notes={[0, 1].map((seat) =>
          anyLeft ? `${left[seat]} to place` : flies(board, hand, seat) ? 'Can fly' : 'Pieces left',
        )}
      />
      <Grid
        columns={7}
        points={LINKS}
        look="pegs"
        trail={lit}
        maxCell={80}
        label="Board"
        paths={recent && recent.from >= 0 ? [[recent.from, recent.to]] : []}
        onCell={press}
        onKey={(k) => {
          if (k !== 'Escape') return false;
          if (pending) setDraft(null);
          else if (sel.from !== null) sel.clear();
          else return false;
          return true;
        }}
        cell={(i): Cell => {
          if (!isPoint(i)) return { hidden: true };
          const mill = lit.some((m) => m.includes(i));
          const p = board[i];
          let pick: Cell;
          if (pending) {
            const can = victims.includes(i);
            pick = { disabled: !can, mark: can ? 'ring' : undefined };
          } else if (placing) {
            const can = open.some((m) => m.to === i);
            pick = { disabled: !can, mark: can ? 'dot' : undefined };
          } else pick = sel.cell(i);
          const words = [G.name(i), p ? `${table.whose(p - 1)} piece` : 'empty'];
          if (pending && !pick.disabled) words.push('take');
          else if (pick.mark) words.push(placing ? 'place here' : 'move here');
          return {
            ...pick,
            label: words.join(', '),
            last: !!recent && (recent.to === i || recent.from === i) && pick.mark !== 'ring',
            tone: mill ? 'good' : undefined,
            won: !!pending && mill,
            content: p ? <Token seat={p - 1} marked /> : null,
          };
        }}
      />
      <Status turn={table.active && turn} done={!!result}>
        {hint}
      </Status>
      {pending && <Button onClick={() => setDraft(null)}>Take back move</Button>}
    </Board>
  );
}

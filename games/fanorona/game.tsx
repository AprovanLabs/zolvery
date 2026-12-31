import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  Row,
  Seats,
  Status,
  Token,
  useDraft,
  useKeepFocus,
  useKeys,
  useMove,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  legal,
  outcome,
  type Play,
  QUIET_LIMIT,
  type Step,
  shape,
  start,
  step,
  stop,
  WIDTHS,
} from './board';
import { choose } from './bot';
import './style.css';

export const game = defineGame({
  name: 'Fanorona',
  description:
    'Capture whole lines by moving toward or away from them in this game from Madagascar.',
  seats: 2,
  settings: {
    board: {
      type: 'choice',
      label: 'Board',
      options: [
        { value: 'small', label: '5 × 5' },
        { value: 'full', label: '9 × 5' },
      ],
      default: 'small',
    },
  },
  setup: ({ settings }) => start(WIDTHS[String(settings.board)] ?? 5),
  turn: (s) => s.turn,
  moves: {
    step(s, m: Step) {
      step(s, m);
    },
    stop(s) {
      stop(s);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => {
    const m = choose(s, strength, random);
    return m ? ['step', { from: m.from, to: m.to, take: m.take }] : ['stop'];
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

const ENDINGS = {
  '': '',
  taken: 'Every piece is captured.',
  stuck: 'No moves left.',
  quiet: 'No capture for 20 moves each.',
  repeat: 'The same position came up three times.',
};

export default function View({ state, move, result, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const { cols, board, turn, chain, path, taken, quiet, over } = state;
  const sh = shape(cols);
  const { g } = sh;
  const open = table.active ? legal(sh, board, turn, chain) : [];
  const hunting = !!open[0]?.take;
  const [both, setBoth] = useDraft<Play[] | null>(null);
  const [aim, setAim] = useDraft<number | null>(null);
  const [why, setWhy] = useDraft('');
  useKeepFocus(table.active && seq);

  const go = (m: Play) => send(() => move('step', { from: m.from, to: m.to, take: m.take }));
  const sel = useMove(chain ? [] : open, go, setBoth);
  const from = chain ? (open.length ? chain.path[chain.path.length - 1] : null) : sel.from;
  const here = from === null ? [] : open.filter((m) => m.from === from);
  const targets = here.map((m) => m.to);

  /** The one capture that takes the piece on `i`, when only one does. */
  const taker = (i: number) => {
    const list = (both ?? here).filter((m) => m.taken.includes(i));
    return list.length === 1 ? list[0] : null;
  };
  const aimed =
    aim === null || from === null
      ? []
      : (taker(aim)?.taken ??
        (both ? [] : here.filter((m) => m.to === aim).flatMap((m) => m.taken)));
  const offered = both ? both.flatMap((m) => m.taken) : [];

  const clear = () => {
    setBoth(null);
    sel.clear();
  };
  const press = (i: number) => {
    setWhy('');
    const t = taker(i);
    if (t) return go(t);
    if (both) return clear();
    if (chain) {
      const hits = here.filter((m) => m.to === i);
      if (hits.length > 1) setBoth(hits);
      else if (hits.length) go(hits[0]);
      return;
    }
    if (board[i] === turn + 1 && !open.some((m) => m.from === i)) {
      sel.clear();
      return setWhy(
        hunting ? 'That piece cannot capture. Choose a marked one.' : 'That piece is boxed in.',
      );
    }
    sel.pick(i);
  };
  useKeys((k) => {
    if (k !== 'Escape' || (sel.from === null && !both)) return;
    clear();
    return true;
  });

  const prev = chain ? turn : 1 - turn;
  const news = taken.length ? `${table.say(prev, 'captured', 'captured')} ${taken.length}. ` : '';
  let hint: string;
  if (over) hint = ENDINGS[over];
  else if (result) hint = 'The match ended early.';
  else if (!table.active) hint = table.waiting;
  else if (why) hint = why;
  else if (both) hint = 'Both ways capture. Choose which pieces to take.';
  else if (chain) hint = `Captured ${taken.length}. Keep going or end your turn.`;
  else if (from !== null)
    hint = hunting ? 'Choose where to move, or a piece to capture.' : 'Choose where to move.';
  else if (!path.length)
    hint = `${table.turnOf(turn)} Move toward or away from a line to capture it.`;
  else if (quiet >= QUIET_LIMIT - 10)
    hint = `Draw after ${QUIET_LIMIT - quiet} more moves without a capture.`;
  else if (hunting) hint = `${news}${table.say(turn, 'must', 'must')} capture.`;
  else hint = `${news}${table.turnOf(turn)}`;

  const count = [0, 0];
  for (const p of board) if (p) count[p - 1]++;

  const cell = (i: number): Cell => {
    const p = board[i];
    const target = !both && targets.includes(i);
    const can = !chain && !both && open.some((m) => m.from === i);
    const prey = aimed.includes(i);
    const choice = offered.includes(i);
    const words = [g.name(i), p ? `${table.whose(p - 1)} piece` : 'empty'];
    if (target) words.push(hunting ? 'capture here' : 'move here');
    else if (can && hunting) words.push('can capture');
    else if (choice) words.push('choose to capture');
    else if (p && taker(i)) words.push('capture this');
    const own = table.active && !chain && !both && p === turn + 1;
    const won = (over === 'taken' || over === 'stuck') && p === 2 - turn;
    return {
      label: words.join(', '),
      selected: i === from || undefined,
      disabled: !(target || can || own || (p && taker(i))),
      mark: target ? (hunting ? 'ring' : 'dot') : undefined,
      tone: prey || choice ? 'bad' : can && hunting && from === null ? 'hold' : undefined,
      dim: prey,
      last: !chain && !over && i === path[path.length - 1],
      won,
      piece: p || false,
      content: p ? <Token seat={p - 1} marked /> : null,
    };
  };

  const label = (m: Play) => `${m.take === 'a' ? 'Ahead' : 'Behind'}: take ${m.taken.length}`;

  return (
    <Board accent="stone" width={cols > 5 ? 760 : 500} className="fanorona">
      <Seats
        scores={count.map((n, s) => (
          <span key={s} className="fn-count">
            <Token seat={s} marked size={22} label="Pieces left" />
            {n}
          </span>
        ))}
      />
      <Grid
        columns={cols}
        rows={5}
        points={g.links}
        look="pegs"
        maxCell={cols > 5 ? 84 : 96}
        flip={table.bottom === 1}
        label="Board"
        trail={path.length ? [path] : []}
        paths={path.length ? [path.slice(-2)] : []}
        cell={cell}
        onCell={press}
        onAim={setAim}
      />
      <div className="fn-foot">
        <Status turn={table.active && turn} done={!!result} error={!!why && table.active}>
          {hint}
        </Status>
        {both && table.active && (
          <Row>
            {both.map((m) => (
              <Button
                key={m.take}
                onClick={() => go(m)}
                onPointerEnter={() => setAim(m.taken[0])}
                onFocus={() => setAim(m.taken[0])}
                onPointerLeave={() => setAim(null)}
              >
                {label(m)}
              </Button>
            ))}
          </Row>
        )}
        {chain && table.active && !both && (
          <Button primary onClick={() => send(() => move('stop'))}>
            End turn
          </Button>
        )}
      </div>
    </Board>
  );
}

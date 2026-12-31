import { useRef, useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Figure,
  Grid,
  puzzleBank,
  SheetControls,
  SheetHeader,
  stepPuzzle,
  useSteps,
  type ViewProps,
} from 'zolvery';
import {
  after,
  done,
  help,
  match,
  moves,
  type Pair,
  type Puzzle,
  pair,
  problem,
  reach,
  solver,
  why,
} from './pairs';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles twins-and-tens` generates these.
const puzzles = puzzleBank(bank);
const { read, solve } = solver(bank);

export const game = defineGame(
  stepPuzzle<Puzzle, Pair>({
    name: 'Twins and Tens',
    description: 'Clear the grid by pairing equal numbers or numbers that add to ten.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    read,
    distinct: 400,
    solve,
    problem,
    done,
    help,
  }),
);

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const board = after(s, s.steps);
  const [held, setHeld] = useState({ at: -1, n: 0 });
  const now = useRef(held);
  const hold = (at: number) => {
    now.current = { at, n: play.now().length };
    setHeld(now.current);
  };
  const sel = live && held.n === s.steps.length ? held.at : -1;

  const join = (a: number, b: number) => {
    const b2 = after(s, play.now());
    const no = why(s, b2, a, b);
    if (no) return no;
    hold(-1);
    play.add(pair(a, b));
    return '';
  };

  const press = (i: number) => {
    const b = after(s, play.now());
    if (!live || !b[i]) return;
    const a = now.current.n === play.now().length ? now.current.at : -1;
    play.say(null);
    if (a === i) return hold(-1);
    if (a < 0) return hold(i);
    const no = join(a, i);
    if (!no) return;
    // A matching number out of reach is worth explaining. Any other starts over.
    if (match(b[a], b[i])) play.say(`${no}.`);
    hold(i);
  };

  const drag = (from: number, to: number, end: boolean) => {
    if (!end || from === to) return;
    const b = after(s, play.now());
    if (!b[from] || !b[to]) return;
    const no = join(from, to);
    if (no) play.say(`${no}.`);
  };

  const partners = new Set(
    sel >= 0 && s.level === 'easy'
      ? reach(s, board, sel).filter((j) => match(board[sel], board[j]))
      : [],
  );
  const last = s.steps[s.steps.length - 1];
  const stuck = live && !moves(s, board).length;
  const total = s.nums.length / 2;

  const cell = (i: number): Cell => {
    const v = board[i];
    const where = `Row ${Math.floor(i / s.cols) + 1}, column ${(i % s.cols) + 1}`;
    if (!v)
      return {
        label: `${where}, cleared`,
        disabled: true,
        className: last?.includes(i) ? 't-gone t-last' : 't-gone',
      };
    return {
      label: `${where}, ${v}${partners.has(i) ? ', pairs with the chosen number' : ''}`,
      content: v,
      selected: i === sel,
      tone: partners.has(i) ? 'accent' : undefined,
    };
  };

  let status = 'Pair equal numbers, or two that add to 10.';
  if (stuck) status = 'No pairs left. Undo a few and try another order.';
  else if (sel >= 0) {
    const v = board[sel];
    status = `Now pick ${v === 5 ? 'another 5' : `${v} or ${10 - v}`} in a clear line from this one.`;
  } else if (last) status = 'Pairs can reach across cleared spaces.';

  return (
    <Board accent="rose" width={460} className="twins">
      <SheetHeader sheet={play} label="Pairs" value={s.steps.length} max={total} />
      {result?.winners.length ? (
        <div className="t-clear z-rise">
          <Figure name="star" />
          <b>All clear</b>
        </div>
      ) : (
        <Grid
          columns={s.cols}
          rows={s.rows}
          look="raised"
          gap={6}
          maxCell={Math.round(400 / s.cols)}
          label="Number grid"
          motion="place"
          cell={cell}
          {...(live ? { onCell: press, onDrag: drag } : {})}
        />
      )}
      <SheetControls sheet={play} status={status} />
    </Board>
  );
}

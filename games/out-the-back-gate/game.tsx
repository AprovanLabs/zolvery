import { useState } from 'react';
import {
  BlockBoard,
  type BlockLook,
  Board,
  Button,
  defineGame,
  Figure,
  puzzleBank,
  SheetControls,
  Stat,
  Stats,
  stepPuzzle,
  useSteps,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  answers,
  type Bar,
  done,
  g,
  help,
  MOST,
  moves,
  now,
  problem,
  ROWS,
  room,
  slide,
  type Yard,
} from './yard';
import './style.css';

// `pnpm puzzles out-the-back-gate` generates these.
const puzzles = puzzleBank(bank);
const stored = answers(bank);

export const game = defineGame(
  stepPuzzle<Yard, number>({
    name: 'Out the Back Gate',
    description: 'Slide the crates aside and roll the cart out through the back gate.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    distinct: puzzles.count('medium'),
    read: stored.read,
    solve: stored.solve,
    problem,
    done,
    help,
    fewest: 'Fewest moves',
    label: (s) =>
      `Out in ${moves(s.steps.length)}${s.steps.length <= s.par ? ', the fewest possible' : ''}`,
  }),
);

const CART: BlockLook = {
  label: 'Cart',
  className: 'obg-cart',
  art: <Figure art="arrow" still at={[0.12, 0.62, 0.76]} />,
};

const crates = new Map<string, BlockLook>();
function crate({ len, across }: Bar): BlockLook {
  const key = `${len}${across}`;
  let look = crates.get(key);
  if (!look) {
    const end = len - 0.3;
    look = {
      label: len === 3 ? 'Long crate' : 'Crate',
      color: 'var(--z-wood)',
      className: 'obg-crate',
      art: (
        <path
          className="obg-grain"
          d={`M0.3 0.4H${end}M0.3 0.6H${end}`}
          transform={across ? undefined : 'matrix(0 1 1 0 0 0)'}
        />
      ),
    };
    crates.set(key, look);
  }
  return look;
}

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { par, steps } = s;
  const r = room(s.board);
  const blocks = now(s, steps);
  const lane = g.col(r.bars[0].at);
  const n = steps.length;
  const over = blocks[0].at < 0;
  const open = live && !over && n < MOST;
  const clear = !over && r.track.blocking(blocks.map((b) => b.at)) === 0;
  const [held, setHeld] = useState<number | null>(null);

  let status = 'Slide the crates aside to clear a way for the cart.';
  if (over) status = `${moves(n - par)} over par. Finish, or undo and try a shorter way.`;
  else if (n >= MOST) status = 'That is a lot of moves. Undo a few or start over.';
  else if (clear) status = 'The way is clear. Slide the cart out through the gate.';
  else if (held !== null) status = 'Tap a dot to slide it there.';
  else if (n >= par) status = `Par is ${par}. Keep going, or undo and try again.`;
  else if (n) status = 'Each block slides only along its length.';

  return (
    <Board accent="leaf" width={460} className="obg">
      <Stats>
        <Stat label="Moves" value={n} />
        <Stat label="Par" value={par} />
      </Stats>
      <BlockBoard
        label="Back yard"
        layout={r.layout}
        blocks={blocks}
        maxCell={76}
        look={(i) => (i ? crate(r.bars[i]) : CART)}
        onMove={open ? (m) => play.set(slide(s, play.now(), m)) : undefined}
        onSelect={setHeld}
        floor={
          <rect
            className={result || over ? 'obg-lane obg-out' : 'obg-lane'}
            x={lane + 0.1}
            y={-0.12}
            width={0.8}
            height={(over ? ROWS - 0.1 : g.row(blocks[0].at) + 0.4) + 0.12}
          />
        }
      />
      <SheetControls sheet={play} status={status} reset>
        {over && (
          <Button primary onClick={play.finish}>
            Finish
          </Button>
        )}
      </SheetControls>
    </Board>
  );
}

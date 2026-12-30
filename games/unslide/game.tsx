import { useState } from 'react';
import {
  Board,
  type Cell,
  defineGame,
  Figure,
  Grid,
  onlySolution,
  puzzleBank,
  SheetControls,
  SheetHeader,
  stepPuzzle,
  Token,
  type Trail,
  turnBoard,
  turnOfDay,
  useSteps,
  type ViewProps,
} from 'zolvery';
import {
  bare,
  finished,
  help,
  options,
  type Pond,
  type Pull,
  places,
  problem,
  pulled,
  read,
  search,
  shapeOf,
} from './ice';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles unslide` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  stepPuzzle<Pond, Pull>({
    name: 'Unslide',
    description: 'Every stone slid once. Rewind the slides to find where they all began.',
    make(level, random, day) {
      const text = puzzles.pick(level, random, day);
      const n = Math.round(Math.sqrt(text.length));
      return turnBoard(text.split(''), n, n, turnOfDay(random, day)).join('');
    },
    read,
    solve: (p) => onlySolution(search({ ...p, steps: [] }, 2, 3000)),
    problem,
    done: finished,
    help,
  }),
);

const squares = (n: number) => `${n} ${n === 1 ? 'square' : 'squares'}`;

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { steps, stops, far, marks, rocks } = s;
  const g = shapeOf(s.size);
  const at = places(s);
  const open = live ? options(s) : [];
  const missing = bare(s);

  const key = JSON.stringify(steps);
  const [held, hold] = useState<{ k: number; key: string } | null>(null);
  const [aim, setAim] = useState<Pull | null>(null);
  const picked = live && held?.key === key ? held.k : -1;
  const targets = open.filter(([k]) => k === picked).map(([, to]) => to);

  const stuck = live && steps.length < stops.length && !open.length;
  const short = live && missing.length > stops.length - steps.length;

  const pull = (p: Pull) => {
    hold(null);
    play.add(p);
  };

  const press = (i: number) => {
    if (targets.includes(i)) return pull([picked, i]);
    const k = at.indexOf(i);
    hold(null);
    play.say(null);
    if (k < 0 || k === picked) return;
    const done = steps.findIndex(([j]) => j === k);
    if (done >= 0) return play.keep(done);
    if (open.some(([j]) => j === k)) hold({ k, key });
    else play.say("That stone can't go back yet. Try another one first.");
  };

  /** The rewind a drag from `from` toward `to` points at. */
  const aimed = (from: number, to: number): Pull | null => {
    const k = at.indexOf(from);
    if (k < 0 || from === to) return null;
    const dr = g.row(to) - g.row(from);
    const dc = g.col(to) - g.col(from);
    const way = Math.abs(dr) > Math.abs(dc) ? [Math.sign(dr), 0] : [0, Math.sign(dc)];
    return (
      open.find(
        ([j, t]) =>
          j === k &&
          Math.sign(g.row(t) - g.row(from)) === way[0] &&
          Math.sign(g.col(t) - g.col(from)) === way[1],
      ) ?? null
    );
  };
  const drag = (from: number, to: number, done: boolean) => {
    const p = aimed(from, to);
    if (!done) {
      setAim(p);
      const k = at.indexOf(from);
      if (k >= 0 && open.some(([j]) => j === k)) hold({ k, key });
      return;
    }
    setAim(null);
    if (p) pull(p);
  };

  const trail: Trail[] = steps.map(([k, to]) => ({
    cells: [stops[k], to],
    width: 0.34,
    color: result ? 'var(--z-good)' : 'var(--u-track)',
  }));
  for (const to of targets) {
    const on = aim?.[1] === to;
    trail.push({
      cells: [at[picked], to],
      width: on ? 0.2 : 0.12,
      color: 'var(--z-deep)',
    });
  }

  const cell = (i: number): Cell => {
    const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    if (rocks.includes(i)) {
      return {
        label: `${where}, rock`,
        content: <Figure name="rock" />,
        piece: false,
        className: 'u-rock',
      };
    }
    const k = at.indexOf(i);
    const mark = marks.includes(i);
    if (k >= 0) {
      const back = pulled(s, k);
      const free = open.some(([j]) => j === k);
      return {
        label: `${where}, stone ${far[k]}${back ? ', back at its start' : ''}${mark ? ', on a mark' : ''}`,
        content: (
          <Token
            color={back ? 'var(--z-paper)' : 'var(--z-accent)'}
            className={back ? 'u-back' : live && !free ? 'u-wait' : undefined}
          >
            {far[k]}
          </Token>
        ),
        piece: `s${k}`,
        selected: k === picked || undefined,
        won: !!result,
      };
    }
    const target = targets.includes(i);
    const left = steps.some(([j]) => stops[j] === i);
    return {
      label: `${where}, ${mark ? 'start mark' : 'ice'}${target ? ', can go here' : ''}`,
      content: mark ? <span className="u-mark" /> : left ? <span className="u-left" /> : null,
      piece: false,
      mark: target ? 'dot' : undefined,
      tone: target ? 'hold' : undefined,
      className: short && mark ? 'u-short' : undefined,
    };
  };

  let status = '';
  if (picked >= 0) {
    status = `It slid ${squares(far[picked])} before hitting something. Pick where it came from.`;
  } else if (short) {
    status =
      steps.length === stops.length
        ? 'A stone must have started on each ring. Take back a move.'
        : 'Too few stones left to cover every ring. Take back a move.';
  } else if (stuck) status = 'No stone can go back from here. Take back a move.';
  else if (!steps.length) {
    status = marks.length
      ? 'Pull each stone back the number of squares it slid. A ring marks a start.'
      : 'Pull each stone back the number of squares it slid, away from what stopped it.';
  } else status = 'Pull stones away from what stopped them: an edge, a rock, or a stone.';

  return (
    <Board width={480} accent="sky" className="unslide">
      <SheetHeader
        sheet={play}
        label="Rewound"
        value={steps.length}
        max={stops.length}
        figure="disc"
      />
      <Grid
        columns={g.cols}
        label="Pond"
        maxCell={Math.ceil(456 / g.cols)}
        cell={cell}
        trail={trail}
        {...(live ? { onCell: press, onDrag: drag } : {})}
      />
      <SheetControls sheet={play} status={status} />
    </Board>
  );
}

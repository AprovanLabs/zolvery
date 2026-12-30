import { useRef } from 'react';
import {
  Board,
  type Cell,
  type Dir,
  defineGame,
  Figure,
  Grid,
  onlySolution,
  puzzleBank,
  SheetControls,
  SheetHeader,
  stepPuzzle,
  turnBoard,
  turnOfDay,
  useSteps,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import {
  broken,
  clueAt,
  count,
  finished,
  help,
  pathOf,
  picked,
  problem,
  read,
  search,
  shapeOf,
  type Woods,
} from './trail';
import './style.css';

// `pnpm puzzles tallywalk` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  stepPuzzle<Woods, number>({
    name: 'Tallywalk',
    description: 'Walk every square home. Each number counts the mushrooms you have picked.',
    make(level, random, day) {
      const map = puzzles.pick(level, random, day);
      const n = shapeOf(map).rows;
      return turnBoard(map.split(''), n, n, turnOfDay(random, day)).join('');
    },
    read,
    solve: ({ map }) => onlySolution(search(map, 2, 3000)),
    problem,
    done: finished,
    help,
  }),
);

const ARROWS: Record<string, Dir> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
const many = (n: number) => `${n} ${n === 1 ? 'mushroom' : 'mushrooms'}`;

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { map, steps } = s;
  const path = pathOf(s);
  const start = path[0];
  const g = shapeOf(map);
  const stroke = useRef(0);

  const head = path[path.length - 1];
  const basket = picked(map, steps);
  const all = count(map, '*');
  const bad = broken(s);
  const order = new Map(path.map((c, k) => [c, k]));

  const tip = () => {
    const p = play.now();
    return p.length ? p[p.length - 1] : start;
  };
  const walked = (i: number) => i === start || play.now().includes(i);
  const backTo = (i: number) => play.keep(play.now().indexOf(i) + 1);

  /** Steps that carry the path straight on to `i`, or null. */
  const reach = (i: number): number[] | null => {
    const h = tip();
    if (g.row(h) !== g.row(i) && g.col(h) !== g.col(i)) return null;
    const run = g.line(h, i)!.slice(1);
    return run.every((c) => map[c] !== '#' && !walked(c)) ? run : null;
  };
  const why = (i: number) => `${problem({ map, steps: play.now() }, i)}.`;

  const press = (i: number) => {
    if (walked(i)) return backTo(i);
    const run = reach(i);
    if (run) play.add(...run);
    else play.say(why(i));
  };

  const paint = (to: number, from: number, id: number) => {
    const p = play.now();
    const h = tip();
    if (to === from && id !== stroke.current) {
      stroke.current = id;
      if (walked(from)) backTo(from);
      else {
        const run = reach(from);
        if (run?.length === 1) play.add(from);
      }
      return;
    }
    if (to === h) return;
    if (p.length && to === (p.length > 1 ? p[p.length - 2] : start)) return play.undo();
    if (walked(to) || map[to] === '#') return;
    const run = reach(to);
    if (run) return play.add(...run);
    // A quick diagonal skips a square. Take whichever way round is open.
    const dr = g.row(to) - g.row(h);
    const dc = g.col(to) - g.col(h);
    if (Math.abs(dr) === 1 && Math.abs(dc) === 1) {
      const ways = [g.step(h, [dr, 0]), g.step(h, [0, dc])].filter(
        (c) => map[c] !== '#' && !walked(c),
      );
      if (ways.length === 1) play.add(ways[0], to);
    }
  };

  const key = (k: string) => {
    const d = ARROWS[k];
    if (!d) return false;
    const i = g.step(tip(), d);
    if (i < 0) return true;
    const p = play.now();
    if (p.length && i === (p.length > 1 ? p[p.length - 2] : start)) play.undo();
    else if (!walked(i)) {
      if (map[i] === '#') play.say(why(i));
      else play.add(i);
    }
    return true;
  };

  const cell = (i: number): Cell => {
    const what = map[i];
    const clue = clueAt(map, i);
    const k = order.get(i);
    const on = k !== undefined;
    const wrong = bad.includes(i);
    const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const name =
      what === 'S'
        ? 'start'
        : what === 'H'
          ? 'home'
          : what === '*'
            ? 'mushroom'
            : what === '#'
              ? 'tree'
              : clue >= 0
                ? `number ${clue}`
                : 'open';
    const label = `${where}, ${name}${on ? `, step ${k + 1}` : ''}${wrong ? ', wrong count' : ''}`;
    let content = null;
    if (what === 'S') content = <Figure name="flag" color="var(--z-gold)" />;
    else if (what === 'H') content = <Figure name="house" color="var(--z-seat-1)" />;
    else if (what === '*') content = <Figure name="mushroom" className={on ? 't-picked' : ''} />;
    else if (what === '#') content = <Figure name="tree" />;
    else if (clue >= 0)
      content = (
        <span className="t-clue" data-is={wrong ? 'bad' : on ? 'good' : undefined}>
          {clue}
        </span>
      );
    return {
      label,
      content,
      piece: false,
      color: what === '#' ? 'color-mix(in srgb, var(--z-deep) 38%, white)' : undefined,
      className: live && i === head ? 't-cell t-head' : 't-cell',
      selected: false,
    };
  };

  let status = '';
  if (live) {
    const first = bad[0];
    if (first !== undefined) {
      const c = clueAt(map, first);
      const k = order.get(first);
      status =
        k === undefined
          ? `You have ${many(basket)}, but a ${c} is still ahead.`
          : `That ${c} needs ${many(c)}. You had ${picked(map, steps.slice(0, k))}.`;
    } else if (map[head] === 'H') status = 'You got home early. Walk every square first.';
    else if (path.length === 1)
      status =
        'Drag from the flag through every square to the house. Numbers count mushrooms picked.';
    else status = 'Each number is how many mushrooms you hold when you get there.';
  }

  return (
    <Board width={480} accent="leaf" className="tally">
      <SheetHeader sheet={play} label="Mushrooms" value={basket} max={all} figure="mushroom" />
      <Grid
        columns={g.cols}
        label="Woods"
        maxCell={Math.ceil(456 / g.cols)}
        cell={cell}
        trail={[
          {
            cells: path,
            width: 0.42,
            color: result?.winners.length ? 'var(--z-good)' : 'var(--z-accent)',
          },
        ]}
        {...(live ? { cursor: head, onCell: press, onPaint: paint, onKey: key } : {})}
      />
      <SheetControls sheet={play} status={status} />
    </Board>
  );
}

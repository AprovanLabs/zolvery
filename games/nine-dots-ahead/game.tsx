import { useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  type Places,
  puzzleBank,
  SheetControls,
  Stat,
  Stats,
  sharedSteps,
  stepPuzzle,
  Token,
  type Trail,
  turnOfDay,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { Cross, Ground } from './art';
import {
  type Course,
  choices,
  colOf,
  H,
  isFinish,
  LIMIT,
  mirror,
  problem,
  rowOf,
  search,
  solver,
  spotAfter,
  W,
} from './course';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles nine-dots-ahead` lays out these courses and solves them.
export const courses = puzzleBank(bank);

const { read, solve } = solver(bank);

const moves = (n: number) => `${n} ${n === 1 ? 'move' : 'moves'}`;
const crossed = (s: { steps: number[] }) =>
  s.steps.length > 0 && isFinish(s.steps[s.steps.length - 1]);

export const game = defineGame(
  stepPuzzle<Course, number>({
    name: 'Nine Dots Ahead',
    description:
      'Each move carries on from your last. Build speed, brake for bends, and finish in the fewest moves.',
    make(level, random, day) {
      const text = courses.pick(level, random, day);
      return turnOfDay(random, day) & 2 ? mirror(text) : text;
    },
    read,
    solve,
    distinct: courses.count('medium'),
    problem: (s, to) => problem(s, s.steps, to),
    done: crossed,
    help(s) {
      const same = sharedSteps(s.steps, s.solution);
      if (same === s.steps.length) return s.solution.slice(0, same + 1);
      // Carry on from here when that is still as short as it gets.
      const left = s.solution.length - s.steps.length;
      const on =
        left > 0 && !crossed(s) ? search(s.map, spotAfter(s.start, s.steps), left, 400).run : null;
      return on ? [...s.steps, on[0]] : s.solution.slice(0, same + 1);
    },
    fewest: 'Fewest moves',
    label: (s) =>
      `Finished in ${moves(s.steps.length)}${s.steps.length <= s.par ? ', a perfect run' : ''}`,
  }),
);

const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
/** Every dot of the course, one unit apart. */
const DOTS: Places = {
  width: W,
  height: H,
  at: Array.from({ length: W * H }, (_, i) => [colOf(i) + 0.5, rowOf(i) + 0.5] as const),
};

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { map, start, steps, par } = s;
  const here = spotAfter(start, steps);
  const over = crossed(s);
  const driving = live && !over && steps.length < LIMIT;
  const nine = driving ? choices(map, here) : [];
  const open = new Map<number, boolean>();
  const shut = new Set<number>();
  for (const c of nine) {
    const mid = !c.ar && !c.ac;
    if (c.to >= 0) open.set(c.to, mid || !!open.get(c.to));
    else if (
      c.r >= 0 &&
      c.r < H &&
      c.c >= 0 &&
      c.c < W &&
      (c.r !== rowOf(here.at) || c.c !== colOf(here.at))
    )
      shut.add(c.r * W + c.c);
  }

  const key = steps.join();
  const [aim, setAim] = useState<{ key: string; to: number } | null>(null);
  const [steer, setSteer] = useState<{ key: string; ar: number; ac: number } | null>(null);
  const steered =
    steer?.key === key ? nine.find((c) => c.ar === steer.ar && c.ac === steer.ac) : undefined;
  const aimed = steered ? steered.to : aim?.key === key ? aim.to : -1;

  const go = (to: number) => {
    if (problem(s, play.now(), to)) return;
    setAim(null);
    setSteer(null);
    play.add(to);
  };
  const press = (i: number) => {
    if (open.has(i)) return go(i);
    if (i === here.at) return;
    const back = i === start ? 0 : steps.lastIndexOf(i) + 1;
    if (back > 0 || i === start) return play.keep(back);
    if (shut.has(i)) play.say('That move leaves the road.');
  };

  const onKey = (k: string): boolean => {
    if (ARROWS[k] && !driving) return true;
    if (over) {
      if (k !== 'Enter' && k !== ' ') return false;
      play.finish();
      return true;
    }
    if (!driving) return k === 'Enter' || k === ' ';
    const d = ARROWS[k];
    if (d) {
      // The first press picks the dot that way; later ones move from there.
      const ar = clamp((steered?.ar ?? 0) + d[0]);
      const ac = clamp((steered?.ac ?? 0) + d[1]);
      setSteer({ key, ar, ac });
      play.say(null);
      return true;
    }
    if (k === 'Enter' || k === ' ') {
      const c = steered ?? nine[4];
      if (c.to >= 0) go(c.to);
      else play.say(steered ? 'That move leaves the road.' : 'Use the arrow keys to pick a dot.');
      return true;
    }
    if (k === 'Escape' && steered) {
      setSteer(null);
      return true;
    }
    return false;
  };

  const path = [start, ...steps];
  const trail: Trail[] = [];
  if (steps.length) {
    trail.push({ cells: path, width: 0.13, color: 'var(--z-ink)' });
    if (driving) trail.push({ cells: path.slice(-2), width: 0.15, color: 'var(--z-deep)' });
  }
  const mid = nine[4];
  if (mid && mid.to >= 0 && aimed < 0)
    trail.push({ cells: [here.at, mid.to], width: 0.09, color: 'var(--z-deep)', dashed: true });
  if (aimed >= 0 && open.has(aimed))
    trail.push({ cells: [here.at, aimed], width: 0.12, color: 'var(--z-deep)', dashed: true });

  const passed = new Set(path.slice(0, -1));
  const steerAt =
    steered && steered.r >= 0 && steered.r < H && steered.c >= 0 && steered.c < W
      ? steered.to >= 0
        ? steered.to
        : steered.r * W + steered.c
      : -1;

  const cell = (i: number): Cell => {
    const road = map[i] === '.';
    const where = `Row ${rowOf(i) + 1}, column ${colOf(i) + 1}`;
    const kind = !road ? 'nd-off' : isFinish(i) ? 'nd-road nd-end' : 'nd-road';
    const cls = `nd-cell ${kind}${i === steerAt ? ' nd-steer' : ''}`;
    if (i === here.at)
      return {
        label: `${where}, your racer`,
        className: cls,
        content: <Token color="var(--z-accent)" className="nd-racer" />,
        piece: 'racer',
        won: !!result,
        selected: false,
        disabled: true,
      };
    if (open.has(i))
      return {
        label: `${where}, ${isFinish(i) ? 'finish here' : 'move here'}${open.get(i) ? ', same speed' : ''}`,
        className: cls,
        content: <i className="nd-go" data-mid={open.get(i) || undefined} />,
        piece: false,
        selected: false,
      };
    if (passed.has(i))
      return {
        label: `${where}, ${i === start ? 'start' : 'your path'}, go back here`,
        className: cls,
        content: <i className={i === start ? 'nd-start' : 'nd-stop'} />,
        piece: false,
      };
    if (shut.has(i))
      return {
        label: `${where}, blocked`,
        className: cls,
        content: <Cross />,
        piece: false,
        selected: false,
      };
    return {
      label: `${where}, ${!road ? 'off the road' : isFinish(i) ? 'finish' : 'road'}`,
      className: cls,
      piece: false,
      selected: false,
      disabled: true,
    };
  };

  const n = steps.length;
  let status = '';
  if (over) status = `${n - par} over par. Finish, or go back and trim it.`;
  else if (n >= LIMIT) status = 'That run is too long. Go back and try again.';
  else if (!open.size) status = 'Nowhere to go. Undo and brake sooner.';
  else if (steered && steered.to < 0) status = 'That dot is blocked. Pick another.';
  else if (!n) status = 'Pick a dot to set off for the finish at the top.';
  else if (n === 1) status = 'The ring keeps your speed. Other dots change it.';
  else if (n >= par) status = `Par is ${par}. Keep going, or undo and try again.`;
  else status = 'Your speed carries over. Brake before bends.';

  return (
    <Board accent="clay" width={440} className="nine">
      <Stats className="nd-stats">
        <Stat label="Moves" value={n} tone="accent" />
        <Stat label="Par" value={par} />
        <Stat label="Speed" value={over ? '–' : Math.max(Math.abs(here.dr), Math.abs(here.dc))} />
      </Stats>
      <Grid
        label="Course"
        places={DOTS}
        ground={<Ground map={map} />}
        maxCell={27}
        className="nd-course"
        cell={cell}
        trail={trail}
        onCell={live ? press : undefined}
        onKey={live ? onKey : undefined}
        cursor={live ? (steerAt >= 0 ? steerAt : here.at) : undefined}
        onAim={driving ? (i) => setAim(i === null ? null : { key, to: i }) : undefined}
      />
      <SheetControls sheet={play} status={status}>
        {over && (
          <Button primary onClick={play.finish}>
            Finish
          </Button>
        )}
      </SheetControls>
    </Board>
  );
}

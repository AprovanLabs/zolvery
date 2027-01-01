import { useRef, useState } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  SheetControls,
  Stat,
  Stats,
  sharedSteps,
  stepPuzzle,
  type Trail,
  useSound,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { Gardener, Gate, Shears } from './art';
import { boardOf, cuts, type Hedge, help, LIMIT, makeHedge, problem, solve } from './hedge';
import './style.css';

const out = (s: { exit: number; steps: readonly number[] }) =>
  s.steps.length > 0 && s.steps[s.steps.length - 1] === s.exit;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export const game = defineGame(
  stepPuzzle<Hedge, number>({
    name: 'Blunt Shears',
    description:
      'Find the shortest way out of a hedge maze. Your old shears can cut only a few gaps.',
    make: (level, random) => makeHedge(level, random),
    distinct: 3650,
    solve,
    problem: (s, to) => problem(s, s.steps, to),
    done: out,
    help: (s) => help(s, s.steps, s.solution),
    fewest: 'Fewest steps',
    label: (s) =>
      `Out in ${count(s.steps.length, 'step')}${s.steps.length <= s.par ? ', the shortest way' : ''}`,
  }),
);

const SIDES = ['up', 'right', 'down', 'left'];

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { rows, cols, walls, start, exit, snips, par, steps } = s;
  const m = boardOf(s);
  const g = m.grid;

  const path = [start, ...steps];
  const here = path[path.length - 1];
  const cut = cuts(m, start, steps);
  const left = snips - cut.length;
  const over = out(s);
  const walking = live && !over && steps.length < LIMIT;
  useSound(cut.length, (was, now) => (now > was ? 'snap' : null));

  // The gardener follows the passages between where it stood and where it stands.
  const seen = useRef({ path, glide: [] as number[][] });
  if (seen.current.path.join() !== path.join()) {
    const was = seen.current.path;
    const k = sharedSteps(was, path);
    const glide = was
      .slice(k - 1)
      .reverse()
      .concat(path.slice(k));
    seen.current = { path, glide: [glide] };
  }

  const tip = () => {
    const p = play.now();
    return p.length ? p[p.length - 1] : start;
  };
  /** How many steps to keep to stand on `i` again, or -1. */
  const back = (i: number) =>
    i === start ? 0 : play.now().includes(i) ? play.now().indexOf(i) + 1 : -1;
  const snipsLeft = () => snips - cuts(m, start, play.now()).length;
  const canWalk = () => {
    const p = play.now();
    return live && !out({ exit, steps: p }) && p.length < LIMIT;
  };
  const snippable = (from: number, i: number, n: number) => n > 0 && m.walled(from, i);

  /** Ways on foot from `from` around the walk so far. */
  const waysFrom = (from: number, done: readonly number[]) => {
    const used = new Set(done);
    used.add(start);
    return m.routes(from, { open: (i) => !used.has(i), most: LIMIT - done.length });
  };
  const ways = waysFrom(here, steps);
  /** The way to `i`, unless it would pass through the gate. */
  const wayTo = (r: typeof ways, i: number) => {
    if (!(r.steps[i] > 0)) return null;
    const way = r.path(i)!.reverse().slice(1);
    const gate = way.indexOf(exit);
    return gate >= 0 && gate < way.length - 1 ? null : way;
  };

  const [aim, setAim] = useState<{ at: string; to: number } | null>(null);
  const now = steps.join();
  const aimed = aim?.at === now && walking ? aim.to : -1;

  const press = (i: number) => {
    const h = tip();
    if (i === h) return;
    const k = back(i);
    if (k >= 0) return play.keep(k);
    if (!canWalk()) return;
    if (snippable(h, i, snipsLeft())) return play.add(i);
    const way = wayTo(waysFrom(h, play.now()), i);
    if (way) return play.add(...way);
    play.say(
      snipsLeft() > 0
        ? 'Walk up to a hedge first, then tap across it to snip.'
        : 'No snips left. Follow the paths or go back.',
    );
  };

  const stroke = useRef({ id: 0, on: false });
  const paint = (to: number, from: number, id: number) => {
    if (stroke.current.id !== id) {
      stroke.current = { id, on: from === tip() || m.canStep(tip(), from) };
    }
    if (!stroke.current.on) return;
    const h = tip();
    if (to === h) return;
    const p = play.now();
    const k = back(to);
    if (k >= 0) {
      if (p.length - k <= 3) play.keep(k);
      return;
    }
    if (!canWalk()) return;
    // A drag follows the paths and forgives a clipped corner.
    const way = wayTo(m.routes(h, { open: (i) => back(i) < 0, most: 4 }), to);
    if (way) play.add(...way);
  };

  const steer = (i: number) => {
    const h = tip();
    // Keys pressed faster than the board redraws count from where it showed.
    if (i !== h && g.between(h, i) >= 0) press(i);
  };

  const shown = walls.slice();
  for (const e of cut) shown[e] = 0;
  const marked =
    walking && left > 0 ? g.neighbors(here).filter((i) => m.walled(here, i) && back(i) < 0) : [];

  const trail: Trail[] = [];
  if (steps.length)
    trail.push({
      cells: path,
      width: 0.28,
      color: result ? 'var(--z-good)' : 'var(--z-accent)',
    });
  const preview = aimed < 0 ? null : marked.includes(aimed) ? [aimed] : wayTo(ways, aimed);
  if (preview)
    trail.push({ cells: [here, ...preview], width: 0.1, color: 'var(--z-deep)', dashed: true });

  const order = new Map(path.map((c, k) => [c, k]));
  const cell = (i: number): Cell => {
    const open = g
      .sides(i)
      .flatMap((e, d) => (shown[e] ? [] : [SIDES[d]]))
      .join(' ');
    const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const base = { className: 'bs-cell', selected: false, piece: false as const };
    const tail = `, open ${open || 'nowhere'}`;
    if (i === here)
      return {
        ...base,
        label: `${where}, you${i === exit ? ' at the gate' : ''}${tail}`,
        content: <Gardener />,
        piece: 'gardener',
        won: !!result,
      };
    const k = order.get(i);
    if (k !== undefined)
      return {
        ...base,
        label: `${where}, ${i === start ? 'start' : `step ${k}`}${live ? ', go back here' : ''}${tail}`,
        content: i === start ? <i className="bs-start" /> : undefined,
      };
    const snip = marked.includes(i);
    const what = i === exit ? 'gate' : 'path';
    const act = !walking ? '' : snip ? ', snip through' : wayTo(ways, i) ? ', walk here' : '';
    return {
      ...base,
      className: snip ? 'bs-cell bs-snip' : 'bs-cell',
      label: `${where}, ${what}${act}${tail}`,
      content: i === exit ? <Gate /> : snip ? <Shears /> : undefined,
      disabled: !walking,
    };
  };

  const n = steps.length;
  let status = '';
  if (over) status = `${count(n - par, 'step')} over par. Finish, or go back and trim it.`;
  else if (n >= LIMIT) status = 'That walk is too long. Go back and try again.';
  else if (!n) status = `Reach the gate in ${par} steps. Tap across a hedge to snip through it.`;
  else if (n >= par) status = `Par is ${par}. Keep going, or go back and try again.`;
  else if (left > 0) status = 'Tap across a hedge to snip, or tap your path to go back.';
  else status = 'No snips left. Follow the paths to the gate.';

  return (
    <Board accent="leaf" width={480} className={cols > 8 ? 'shears bs-dense' : 'shears'}>
      <Stats>
        <Stat label="Steps" value={n} />
        <Stat label="Par" value={par} />
        <Stat
          label="Snips left"
          value={
            <span className="bs-left" role="img" aria-label={`${left} of ${snips}`}>
              {Array.from({ length: snips }, (_, k) => (
                <Shears key={k} spent={k >= left} />
              ))}
            </span>
          }
        />
      </Stats>
      <Grid
        label="Hedge maze"
        walls={{ rows, cols, walls: shown, marked: marked.map((i) => g.between(here, i)) }}
        maxCell={Math.ceil(380 / rows)}
        cell={cell}
        trail={trail}
        paths={seen.current.glide}
        {...(live
          ? {
              cursor: here,
              onCell: press,
              onPaint: paint,
              onCursor: steer,
              onAim: (i: number | null) => setAim(i === null ? null : { at: now, to: i }),
            }
          : {})}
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

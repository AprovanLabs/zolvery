import { type CSSProperties, useRef } from 'react';
import {
  Beside,
  Board,
  type Cell,
  type Dir,
  defineGame,
  Grid,
  ORTHO,
  playSound,
  puzzleBank,
  SheetControls,
  SheetHeader,
  type Sound,
  SteerPad,
  stepPuzzle,
  useRoom,
  useSound,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { Floor, floorName, guideFor, NAMES, Piece, Wind } from './art';
import { answers, done, help, MOST, now, problem, replay, stroll } from './play';
import bank from './puzzles.txt';
import { Walls } from './walls';
import {
  alive,
  CHUTE,
  covered,
  DOOR,
  FAN,
  FLOOR,
  FLOOR_TRICK,
  GATE,
  gatesOpen,
  LEVER,
  LOCK,
  PIECE_TRICK,
  PIT,
  PLATE,
  type Pos,
  type Room,
  room,
  step,
  TARGET,
  type Trace,
  type Trick,
  trace,
  WALL,
  won,
  type Yard,
} from './yard';
import './style.css';

// `pnpm puzzles odd-haul` makes these yards and checks that each needs its tricks.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  stepPuzzle<Yard, number>({
    name: 'Odd Haul',
    description: 'Push blocks onto targets with a new mix of odd tricks every day.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    distinct: puzzles.count('medium'),
    ...answers(bank),
    problem,
    done,
    help,
  }),
);

const SOUNDS: Partial<Record<Trick, Sound>> = {
  ice: 'glide',
  roller: 'rollAlong',
  pit: 'thunk',
  portal: 'whoosh',
  belt: 'slide',
  fan: 'swish',
  plate: 'clank',
  lever: 'crank',
  key: 'clink',
  crack: 'crack',
  spring: 'boing',
  hopper: 'jump',
  spinner: 'spin',
  swap: 'pop',
  glue: 'plop',
  magnet: 'clack',
  bomb: 'crash',
};

const dirOf = (d: Dir) => ORTHO.findIndex((o) => o[0] === d[0] && o[1] === d[1]);

/** Cuts a path where a piece went through a portal. */
function legs(r: Room, path: number[]): number[][] {
  const out: number[][] = [[path[0]]];
  for (let i = 1; i < path.length; i++) {
    if (r.portal[path[i - 1]] === path[i]) out.push([path[i]]);
    else out[out.length - 1].push(path[i]);
  }
  return out;
}

/** Cells in the wind of a fan. */
function windy(r: Room, p: Pos): Map<number, number> {
  const out = new Map<number, number>();
  for (const f of r.fans) {
    const d = r.floor[f] - FAN;
    for (let c = r.next[f * 4 + d]; c >= 0; c = r.next[c * 4 + d]) {
      const x = p.floor[c];
      if (x === WALL || x === LOCK || (x >= FAN && x < FAN + 4)) break;
      if ((x === GATE && !gatesOpen(r, p)) || (x === DOOR && !p.lever)) break;
      out.set(c, d);
      if (p.at.includes(c)) break;
    }
  }
  return out;
}

function blocked(r: Room, p: Pos, d: number): string | null {
  if (r.walkers > 1) return null;
  const c = r.next[p.at[0] * 4 + d];
  if (c < 0) return null;
  const f = p.floor[c];
  if (p.at.includes(c)) return null;
  if (f === PIT) return 'That pit needs a block to fill it.';
  if (f === GATE) return 'Hold the button down to open this.';
  if (f === DOOR) return 'The lever opens this door.';
  if (f === LOCK) return 'Find the key first.';
  if (f === CHUTE) return 'Only blocks fit through a chute.';
  return null;
}

export default function View({ move }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const space = useRoom();
  const { state: s, live } = play;
  const r = room(s);
  const all = replay(s, s.steps);
  const p = all[all.length - 1];
  const n = all.length - 1;
  const over = won(r, p);
  const got = covered(r, p);

  let last: Trace | null = null;
  if (n > 0) {
    last = trace(all[n - 1]);
    step(r, all[n - 1], s.steps[n - 1], last);
  }
  // Paths only describe a single step forward.
  const shown = useRef({ n, forward: false });
  if (shown.current.n !== n) shown.current = { n, forward: n === shown.current.n + 1 };
  const paths =
    last && shown.current.forward
      ? last.paths
          .flatMap((path) => legs(r, path))
          .filter((l) => l.length > 1)
          .reverse()
      : undefined;

  useSound(n, (was, is) => {
    if (is !== was + 1 || !last) return null;
    const heard = last.used.map(([t]) => SOUNDS[t]).find(Boolean);
    if (heard) return { sound: heard, force: 0.7 };
    return last.pushed ? { sound: 'push', force: 0.6 } : null;
  });
  useSound(got, (was, is) => is > was && !over && { sound: 'collect', force: 0.6 });

  const go = (d: number) => {
    const steps = play.now();
    const at = now(s, steps);
    if (won(r, at)) return;
    if (steps.length >= MOST) return play.say('Too many steps. Undo or start over.');
    if (step(r, at, d)) return play.add(d);
    playSound('knockLight', { force: 0.4 });
    play.say(blocked(r, at, d));
  };
  const steer = (d: Dir) => go(dirOf(d));

  const press = (c: number) => {
    const at = now(s, play.now());
    if (won(r, at)) return;
    const me = at.at[0];
    for (let d = 0; d < 4; d++) if (r.next[me * 4 + d] === c) return go(d);
    if (c === me) return;
    const way = stroll(r, at, c);
    if (way && play.now().length + way.length <= MOST) return play.add(...way);
    // Otherwise take one step that way.
    const dr = Math.floor(c / r.cols) - Math.floor(me / r.cols);
    const dc = (c % r.cols) - (me % r.cols);
    const v = dr < 0 ? 0 : 2;
    const h = dc < 0 ? 3 : 1;
    const ways = Math.abs(dr) > Math.abs(dc) ? [v, h] : [h, v];
    const ok = ways.filter((d) => (d % 2 ? dc : dr) !== 0);
    go(ok.find((d) => step(r, at, d)) ?? ok[0]);
  };

  const gates = gatesOpen(r, p);
  const wind = windy(r, p);
  const face = n > 0 ? s.steps[n - 1] : 2;

  const cell = (c: number): Cell => {
    const f = p.floor[c];
    const i = p.at.indexOf(c);
    const open = f === GATE || f === PLATE ? gates : f === DOOR || f === LEVER ? !!p.lever : false;
    const home = f === TARGET && i >= r.walkers;
    const what = [f === FLOOR && i >= 0 ? '' : floorName(f, open)];
    if (i >= 0) what.unshift(NAMES[r.kinds[i]]);
    if (wind.has(c)) what.push('windy');
    return {
      label: what.filter(Boolean).join(', '),
      className: f === WALL ? 'oh-cell oh-wall' : 'oh-cell',
      piece: i >= 0 ? `p${i}` : false,
      won: over && home,
      content: (
        <>
          {wind.has(c) && <Wind d={wind.get(c)!} />}
          <Floor f={f} open={open} />
          {i >= 0 && <Piece kind={r.kinds[i]} id={i} home={home} face={face} />}
        </>
      ),
    };
  };

  // Tricks in play, including any an uploaded yard forgot to list.
  const tricks = new Set<Trick>(r.tricks);
  for (const f of r.floor) if (FLOOR_TRICK[f]) tricks.add(FLOOR_TRICK[f]);
  for (const k of r.kinds) if (PIECE_TRICK[k]) tricks.add(PIECE_TRICK[k]);
  if (r.walkers > 1) tricks.add('echo');
  const active = new Set(shown.current.forward && last ? last.used.map(([t]) => t) : []);

  let status = `${n} ${n === 1 ? 'step' : 'steps'}`;
  if (alive(r, p) < r.targets.length) status = 'Too few blocks left. Undo or start over.';
  else if (!n) status = 'Swipe, tap, or use the arrows to move.';
  else if (p.keys) status += ' · You have the key';

  const guide = (
    <ul className="oh-guide" aria-label="Tricks in this puzzle">
      {[...tricks].map((t) => {
        const g = guideFor(t);
        return (
          <li key={t} data-on={active.has(t) || undefined}>
            <span className="oh-icons">
              {g.icons.map((icon, k) => (
                <span key={k}>{icon}</span>
              ))}
            </span>
            <span>
              <b>{g.name}</b> {g.says}
            </span>
          </li>
        );
      })}
    </ul>
  );

  // Leaves room for the tricks and controls beneath the yard when they stack.
  const fit = (tall: number) =>
    `${Math.max(34, Math.min(88, Math.floor(tall / r.rows), Math.floor(600 / r.cols))) * r.cols + 6}px`;
  const widths = {
    '--oh-stacked': fit(Math.max(240, space.height - 250 - tricks.size * 38)),
    '--oh-wide': fit(Math.max(360, space.height - 90)),
  } as CSSProperties;

  return (
    <Board accent="clay" width={960} fill={false} className="oddhaul">
      <Beside
        width={320}
        side={
          <>
            {guide}
            {live && <SteerPad onSteer={steer} />}
            <SheetControls sheet={play} status={status} reset />
          </>
        }
      >
        <div className="oh-yard" style={widths}>
          <SheetHeader sheet={play} label="Targets" value={got} max={r.targets.length} pips />
          <Grid
            columns={r.cols}
            rows={r.rows}
            label="Yard"
            maxCell={88}
            ground={<Walls floor={p.floor} cols={r.cols} />}
            motion="step"
            paths={paths}
            cell={cell}
            {...(live ? { cursor: p.at[0], onSteer: steer, onCell: press } : {})}
          />
        </div>
      </Beside>
    </Board>
  );
}

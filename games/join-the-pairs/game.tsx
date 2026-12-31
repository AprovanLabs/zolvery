import { useRef, useState } from 'react';
import {
  Board,
  type Cell,
  type Dir,
  defineGame,
  Grid,
  onlySolution,
  puzzleBank,
  SheetControls,
  SheetHeader,
  stepPuzzle,
  type Trail,
  turnBoard,
  turnOfDay,
  useSteps,
  type ViewProps,
} from 'zolvery';
import {
  endAt,
  endsOf,
  finished,
  help,
  isJoined,
  lay,
  type Pairs,
  type Path,
  pathsOf,
  problem,
  read,
  search,
  shapeOf,
} from './paths';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles join-the-pairs` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  stepPuzzle<Pairs, Path>({
    name: 'Join the Pairs',
    description: 'Join each pair of matching numbers with a path until the board is full.',
    make(level, random, day) {
      const map = puzzles.pick(level, random, day);
      const n = shapeOf(map).rows;
      return turnBoard(map.split(''), n, n, turnOfDay(random, day)).join('');
    },
    read,
    distinct: 400,
    solve: ({ map }) => onlySolution(search(map, 2, 1500)),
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

/** The path being drawn, over the paths as they were before it. */
interface Draft {
  base: Path[];
  path: Path;
  /** The stroke of a drag, or 0 for taps and keys. */
  stroke: number;
  /** Whether it has moved. Letting go of an untouched number keeps its path. */
  moved?: boolean;
}

const equal = (a: Path, b: Path) =>
  (a.length < 2 && b.length < 2) || (a.length === b.length && a.every((v, i) => v === b[i]));

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const { map } = s;
  const g = shapeOf(map);
  const ends = endsOf(map);
  const [at, setAt] = useState(ends[0][0]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const now = useRef<Draft | null>(null);
  const hold = (d: Draft | null) => {
    now.current = d;
    setDraft(d);
  };

  const settled = () => pathsOf({ map, steps: play.now() });
  const shown =
    draft && live
      ? draft.moved || draft.stroke || draft.path.length > 1
        ? lay(map, draft.base, draft.path)
        : draft.base
      : pathsOf(s);

  /** The path to carry on from square `i`, or null. */
  const grab = (base: Path[], i: number): Path | null => {
    if (endAt(map, i)) return [i];
    for (const p of base) {
      const k = p.indexOf(i);
      if (k > 0) return p.slice(0, k + 1);
    }
    return null;
  };

  /** `path` carried on to `i`, or why it can't go there. */
  const extend = (path: Path, i: number): Path | string => {
    const k = path.indexOf(i);
    if (k >= 0) return path.slice(0, k + 1);
    if (isJoined(map, path)) return 'That pair is joined';
    const head = path[path.length - 1];
    const dr = g.row(i) - g.row(head);
    const dc = g.col(i) - g.col(head);
    const pair = endAt(map, path[0]);
    const open = (j: number) => !path.includes(j) && (!endAt(map, j) || endAt(map, j) === pair);
    if (dr && dc) {
      if (Math.abs(dr) !== 1 || Math.abs(dc) !== 1) return 'Draw in a straight line';
      // A quick diagonal skips a square. Take whichever way round is open.
      for (const j of [g.step(head, [dr, 0]), g.step(head, [0, dc])])
        if (open(j) && !endAt(map, j) && open(i)) return [...path, j, i];
      return 'Draw in a straight line';
    }
    const run = g.line(head, i)!.slice(1);
    for (let r = 0; r < run.length; r++) {
      const j = run[r];
      if (!open(j))
        return path.includes(j) ? "A path can't cross itself" : 'Another number is in the way';
      if (endAt(map, j) && r < run.length - 1) return 'A path stops at its other end';
    }
    return [...path, ...run];
  };

  const commit = () => {
    const d = now.current;
    if (!d) return;
    hold(null);
    const was = d.base[endAt(map, d.path[0]) - 1];
    if (equal(was, d.path) || (!d.moved && d.path.length === 1)) return;
    const why = problem({ map, steps: play.now() }, d.path);
    if (why) play.say(`${why}.`);
    else play.add(d.path);
  };

  const paint = (to: number, from: number, stroke: number) => {
    let d = now.current;
    if (!d || d.stroke !== stroke) {
      commit();
      const base = settled();
      const path = grab(base, from);
      if (!path) return;
      d = { base, path, stroke };
      play.say(null);
      hold(d);
    }
    const next = extend(d.path, to);
    if (typeof next !== 'string') {
      hold({ ...d, path: next, moved: true });
      setAt(to);
    }
  };

  const release = (from: number, to: number, done: boolean) => {
    if (!done || !now.current?.stroke) return;
    // Letting go back where the drag began leaves the board as it was.
    if (from === to) hold(null);
    else commit();
  };

  const carry = (d: Draft, i: number) => {
    const next = extend(d.path, i);
    if (typeof next === 'string') return play.say(`${next}.`);
    play.say(null);
    hold({ ...d, path: next, moved: true });
    setAt(i);
    if (isJoined(map, next)) commit();
  };

  const press = (i: number) => {
    const d = now.current;
    setAt(i);
    if (d) {
      const head = d.path[d.path.length - 1];
      if (i === head) return commit();
      const e = endAt(map, i);
      if (!e || e === endAt(map, d.path[0])) {
        if (e || !grab(d.base, i) || typeof extend(d.path, i) !== 'string') return carry(d, i);
      }
      commit();
    }
    const base = settled();
    const path = grab(base, i);
    if (!path) return play.say('Start on a number.');
    play.say(null);
    hold({ base, path, stroke: 0 });
  };

  const key = (k: string) => {
    const d = now.current;
    if (/^[1-9]$/.test(k)) {
      const pair = ends[Number(k) - 1];
      if (!pair) return false;
      commit();
      const base = settled();
      const had = base[Number(k) - 1];
      const path = had.length > 1 && !isJoined(map, had) ? had : [pair[0]];
      hold({ base, path, stroke: 0 });
      setAt(path[path.length - 1]);
      return true;
    }
    if (!d) return false;
    if (/^[uUzZ]$/.test(k)) {
      hold(null);
      return true;
    }
    if (k === 'Escape') {
      commit();
      return true;
    }
    if (k === 'Backspace') {
      if (d.path.length > 1) carry(d, d.path[d.path.length - 2]);
      return true;
    }
    const dir = ARROWS[k];
    if (!dir) return false;
    const i = g.step(d.path[d.path.length - 1], dir);
    if (i >= 0) carry(d, i);
    return true;
  };

  const owner = g.fill(0);
  shown.forEach((p, k) => {
    for (const i of p) owner[i] = k + 1;
  });
  const active = draft && live ? endAt(map, draft.path[0]) : 0;
  const head = active && draft ? draft.path[draft.path.length - 1] : -1;
  const count = shown.filter((p) => isJoined(map, p)).length;
  const gaps = count === ends.length;
  const won = !!result?.winners.length;

  const cell = (i: number): Cell => {
    const e = endAt(map, i);
    const k = e || owner[i];
    const done = k > 0 && isJoined(map, shown[k - 1]);
    const what = e
      ? `number ${e}${done ? ', joined' : ''}`
      : k
        ? `path ${k}${i === head ? ', drawing' : ''}`
        : 'empty';
    return {
      label: `Row ${g.row(i) + 1}, column ${g.col(i) + 1}, ${what}`,
      piece: false,
      selected: false,
      empty: live && gaps && !k,
      className: `j-cell${i === head && !e ? ' j-head' : ''}`,
      color: won
        ? 'color-mix(in srgb, var(--z-good) 35%, white)'
        : k && k === active
          ? 'color-mix(in srgb, var(--z-hold) 45%, white)'
          : done
            ? 'var(--z-tint)'
            : undefined,
      content: e ? (
        <span className="j-end" data-is={k === active ? 'held' : done ? 'done' : undefined}>
          {e}
        </span>
      ) : null,
    };
  };

  const trail: Trail[] = [];
  shown.forEach((p, k) => {
    if (p.length < 2) return;
    trail.push({
      cells: p,
      width: 0.26,
      color: k + 1 === active ? 'var(--z-deep)' : 'var(--z-ink)',
    });
  });

  let status = 'Drag from a number to its match. Fill every square.';
  if (active && !draft?.stroke)
    status = `Drawing ${active}. Tap a square in line, or tap the end to stop.`;
  else if (gaps) status = 'Every pair is joined. Reroute a path to fill the empty squares.';
  else if (play.started) status = 'Join every pair and fill every square.';

  const bar = {
    ...play,
    canUndo: play.canUndo || !!draft,
    started: play.started || !!draft,
    undo: () => (now.current ? hold(null) : play.undo()),
    clear: () => {
      hold(null);
      play.clear();
    },
    hint: () => {
      commit();
      play.hint();
    },
  };

  return (
    <Board width={480} accent="sea" className="join-pairs">
      <SheetHeader sheet={play} label="Joined" value={count} max={ends.length} />
      <Grid
        columns={g.cols}
        label="Pairs board"
        maxCell={Math.ceil(440 / g.cols)}
        motion={false}
        cell={cell}
        trail={trail}
        {...(live
          ? {
              cursor: at,
              onCursor: setAt,
              onCell: press,
              onPaint: paint,
              onDrag: release,
              onKey: key,
            }
          : {})}
      />
      <SheetControls sheet={bar} status={status} />
    </Board>
  );
}

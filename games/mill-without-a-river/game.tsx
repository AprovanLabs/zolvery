import { useMemo, useRef, useState } from 'react';
import {
  Board,
  type Cell,
  type Clip,
  type Dir,
  defineGame,
  Grid,
  onlySolution,
  type Places,
  puzzleBank,
  SheetControls,
  SheetHeader,
  stepPuzzle,
  turnOfDay,
  useReplay,
  useSound,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { type Look, MARKS, Scene, SEA } from './art';
import bank from './puzzles.txt';
import {
  type Course,
  clueCount,
  crossed,
  divided,
  finished,
  headOf,
  help,
  isSea,
  landed,
  mirror,
  options,
  pathOf,
  problem,
  read,
  search,
  shapeOf,
  turned,
  type Valley,
  wheelOf,
  write,
} from './valley';
import './style.css';

// `pnpm puzzles mill-without-a-river` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  stepPuzzle<Valley, number>({
    name: 'Mill Without a River',
    description: 'The river dried up long ago. Draw it back from the village it left behind.',
    make(level, random, day) {
      const text = puzzles.pick(level, random, day);
      return turnOfDay(random, day) & 1 ? write(mirror(read(text))) : text;
    },
    read,
    distinct: 400,
    solve: (v) => onlySolution(search(v)),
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
const SIDES = ['top', 'right', 'bottom', 'left'];

const FLOW = 1.3;
const RETURN: Clip = {
  time: FLOW + 0.5,
  rest: 0.3,
  sounds: [
    { t: 0, sound: 'drip' },
    { t: 0.25, sound: 'note', pitch: 0, force: 0.6 },
    { t: 0.5, sound: 'note', pitch: 4, force: 0.6 },
    { t: 0.75, sound: 'note', pitch: 7, force: 0.6 },
    { t: 1.0, sound: 'crank', force: 0.5 },
    { t: FLOW, sound: 'splash', force: 0.7 },
  ],
};

const boards = new Map<string, Places>();
function placesOf(v: Valley): Places {
  const key = `${v.rows}x${v.cols}`;
  let p = boards.get(key);
  if (!p) {
    const { all } = shapeOf(v);
    p = {
      width: v.cols,
      height: v.rows + SEA,
      at: all.cells.map((i) => [all.col(i) + 0.5, all.row(i) + 0.5] as const),
    };
    boards.set(key, p);
  }
  return p;
}

const calm = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function View({ move }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const text = write(s);
  const v = useMemo(() => read(text), [text]);
  const { g, all } = shapeOf(v);
  const stroke = useRef(0);
  const drawing = useRef(false);
  // A building the player asked about, until the river changes.
  const [asked, setAsked] = useState<{ at: number; when: string } | null>(null);

  const path = pathOf(s);
  if (asked && asked.when !== s.steps.join()) setAsked(null);
  const head = headOf(s);
  const ended = landed(s);
  const won = finished(s);

  const show = useReplay<{ seat: number }, Clip>(
    { count: won ? 1 : 0, recent: won ? [{ seat: 0 }] : [] },
    () => RETURN,
    { lead: 0, rest: 0.3 },
  );
  const t = show.busy && !calm() ? Math.max(0, show.t) : won ? RETURN.time : 0;
  const flow = won ? Math.min(1, t / FLOW) : 0;

  const met = [
    ...v.bridges.map((b) => crossed(s, b)),
    ...v.mills.map((m) => turned(s, m)),
    ...v.pairs.map((p) => divided(s, p)),
  ];
  const looks = met.map((m): Look => (m ? 'met' : ended ? 'missed' : 'open'));
  const count = met.filter(Boolean).length;
  const total = clueCount(v);

  const ahead = live && !won ? options(s) : [];
  useSound(s.steps.length * 100 + count, (was, now) => {
    if (won || ended || !ahead.length) return null;
    const [a, b] = [Math.floor(was / 100), Math.floor(now / 100)];
    if (b < a) return { sound: 'erase', force: 0.4 };
    if (now % 100 > was % 100) return { sound: 'pluck', pitch: Math.min(12, count * 2 - 4) };
    return { sound: 'knockLight', force: 0.35 };
  });

  const now = (): Course => ({ ...v, steps: play.now() });
  const drawn = (c: Course, i: number) => i === v.spring || c.steps.includes(i);
  const before = (c: Course) => (c.steps.length > 1 ? c.steps[c.steps.length - 2] : v.spring);
  const backTo = (c: Course, i: number) => play.keep(c.steps.indexOf(i) + 1);

  /** Steps that carry the river straight on to `i`, or why it can't go. */
  const run = (c: Course, i: number): number[] | string => {
    const h = headOf(c);
    if (isSea(v, h)) return problem(c, i);
    // Any touch of the sea from the shore lets the river out.
    if (isSea(v, i) && g.row(h) === v.rows - 1) i = h + v.cols;
    if (all.row(h) !== all.row(i) && all.col(h) !== all.col(i)) return problem(c, i);
    const steps = c.steps.slice();
    for (const j of all.line(h, i)!.slice(1)) {
      const why = problem({ ...v, steps }, j);
      if (why) return why;
      steps.push(j);
    }
    return steps.slice(c.steps.length);
  };

  const explain = (i: number): string => {
    if (v.mills.some((m) => m.at === i)) return 'The river ran past the wheel side of this mill.';
    const k = v.pairs.findIndex((p) => p.includes(i));
    if (k >= 0) return `The two ${MARKS[k]} cottages stood on opposite banks.`;
    return '';
  };
  const ask = (c: Course, i: number) => {
    play.say(null);
    setAsked({ at: i, when: c.steps.join() });
  };

  const go = (c: Course, i: number) => {
    setAsked(null);
    const r = run(c, i);
    if (typeof r === 'string') play.say(`${r}.`);
    else play.add(...r);
  };

  const press = (i: number) => {
    const c = now();
    if (drawn(c, i)) return backTo(c, i);
    const about = explain(i);
    if (about) return ask(c, i);
    go(c, i);
  };

  const paint = (to: number, from: number, id: number) => {
    const c = now();
    const h = headOf(c);
    if (id !== stroke.current) {
      stroke.current = id;
      drawing.current = true;
      if (drawn(c, from)) backTo(c, from);
      else if (all.neighbors(h).includes(from) && !explain(from)) go(c, from);
      else drawing.current = false;
      return;
    }
    if (!drawing.current || to === h) return;
    if (c.steps.length && to === before(c)) return play.undo();
    if (drawn(c, to) || isSea(v, h)) return;
    if (isSea(v, to) && all.col(to) !== all.col(h)) return;
    const r = run(c, to);
    if (typeof r !== 'string') return play.add(...r);
    const dr = all.row(to) - all.row(h);
    const dc = all.col(to) - all.col(h);
    if (Math.abs(dr) + Math.abs(dc) === 1) {
      if (!explain(to)) play.say(`${r}.`);
      return;
    }
    // A quick diagonal skips a square. Take the way round when only one is open.
    if (Math.abs(dr) === 1 && Math.abs(dc) === 1) {
      const ways = [all.step(h, [dr, 0]), all.step(h, [0, dc])].filter(
        (j) => !problem(c, j) && !problem({ ...v, steps: [...c.steps, j] }, to),
      );
      if (ways.length === 1) play.add(ways[0], to);
    }
  };

  const key = (k: string) => {
    const d = ARROWS[k];
    if (!d) return false;
    const c = now();
    const i = all.step(headOf(c), d);
    if (i < 0) return true;
    if (c.steps.length && i === before(c)) play.undo();
    else if (!drawn(c, i)) {
      const about = explain(i);
      if (about) ask(c, i);
      else go(c, i);
    }
    return true;
  };

  const order = new Map(path.map((i, k) => [i, k]));
  const said = (k: number) =>
    looks[k] === 'met' ? ', fits' : looks[k] === 'missed' ? ', missed' : '';
  const nb = v.bridges.length;
  const nm = nb + v.mills.length;

  const cell = (i: number): Cell => {
    const k = order.get(i);
    const on = k === undefined ? '' : `, river ${k + 1}`;
    const base = { piece: false as const, selected: false, className: 'mw-cell' };
    if (isSea(v, i)) return { ...base, label: `Sea, column ${all.col(i) + 1}${on}` };
    let what = 'open';
    const b = v.bridges.findIndex((x) => x.at === i);
    const m = v.mills.findIndex((x) => x.at === i);
    const p = v.pairs.findIndex((x) => x.includes(i));
    if (i === v.spring) what = 'spring';
    else if (b >= 0)
      what = `bridge for a river running ${v.bridges[b].down ? 'down' : 'across'}${said(b)}`;
    else if (m >= 0) what = `mill with its wheel on the ${SIDES[v.mills[m].side]}${said(nb + m)}`;
    else if (p >= 0) what = `${MARKS[p]} cottage${said(nm + p)}`;
    return {
      ...base,
      label: `Row ${g.row(i) + 1}, column ${g.col(i) + 1}, height ${v.heights[i]}, ${what}${on}`,
    };
  };

  let about = '';
  let lit: number[] = [];
  if (asked && live && !won && asked.when === s.steps.join()) {
    about = explain(asked.at);
    const mill = v.mills.find((m) => m.at === asked.at);
    lit = mill ? [wheelOf(v, mill)] : (v.pairs.find((p) => p.includes(asked.at)) ?? []);
  }
  let status = '';
  let wrong = '';
  if (won) status = 'The water is back.';
  else if (live) {
    if (ended) {
      const k = met.indexOf(false);
      wrong =
        k < nb
          ? 'The river ran under every bridge.'
          : k < nm
            ? 'The river ran past every mill wheel.'
            : `The ${MARKS[k - nm]} cottages stood on opposite banks.`;
    } else if (!ahead.length) wrong = 'Nowhere to flow from here. Undo a few steps.';
    else if (!s.steps.length) status = 'Drag from the spring down to the sea.';
    else if (count === total) status = 'Every clue fits. Draw on to the sea.';
    else if (s.steps.length < 3) status = 'Darker land is higher. Never flow uphill.';
    else if (met.slice(0, nb).includes(false)) status = 'Run straight under every bridge.';
    else if (met.slice(nb, nm).includes(false)) status = 'Run past the wheel side of every mill.';
    else status = 'Matching cottages stood on opposite banks.';
  }
  const bar =
    won && show.busy
      ? { ...play, live: true, canUndo: false, started: false, error: null, hint: () => {} }
      : wrong && !about && !play.error
        ? { ...play, news: wrong, tone: 'bad' as const }
        : play;

  // Tall valleys stay short enough to keep the controls in view.
  const size = Math.floor(Math.min(440 / v.cols, 460 / (v.rows + SEA)));

  return (
    <Board width={Math.max(380, size * v.cols + 20)} accent="sky" className="mill">
      <SheetHeader sheet={play} label="Clues" value={count} max={total} />
      <Grid
        label="Valley"
        places={placesOf(v)}
        ground={
          <Scene
            v={v}
            path={path}
            looks={looks}
            ahead={ahead}
            lit={lit}
            flow={flow}
            spin={Math.min(t, RETURN.time) * 200}
          />
        }
        maxCell={size}
        className="mw-map"
        cell={cell}
        motion={false}
        {...(live && !won ? { cursor: head, onCell: press, onPaint: paint, onKey: key } : {})}
      />
      <SheetControls sheet={bar} status={about || status} />
    </Board>
  );
}

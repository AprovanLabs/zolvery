import { type CSSProperties, type PointerEvent, useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  defineGame,
  Figure,
  playSound,
  puzzleBank,
  SheetControls,
  SheetHeader,
  sharedSteps,
  stepPuzzle,
  useKeepFocus,
  useKeys,
  useRoom,
  useSound,
  useSteps,
  type ViewProps,
} from 'zolvery';
import { Folding, Hop, parts, Sheet, U } from './draw';
import {
  along,
  BLANK,
  type Fold,
  type Folded,
  fold,
  foldName,
  type Paper,
  readFold,
  type Seen,
  seen,
  solved,
  type Turn,
  tally,
  turnAt,
  writeFold,
} from './paper';
import { answers, done, help, problem, replay } from './play';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles hide-the-thorns` makes these sheets and checks every way to fold them.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  stepPuzzle<Paper, Fold>({
    name: 'Hide the Thorns',
    description: 'Fold a sheet of paper until every flower shows and every thorn is covered.',
    make: (level, random, day) => puzzles.pick(level, random, day),
    distinct: puzzles.count('medium'),
    ...answers(bank),
    problem,
    done,
    help,
  }),
);

/** A crease: `axis` 0 runs down the sheet between columns, 1 runs across between rows. */
interface Crease {
  axis: number;
  at: number;
}

interface Motion {
  before: Folded;
  turn: Turn;
  k: number;
}

interface Grab {
  id: number;
  x: number;
  y: number;
  /** Grabbed square, and the size of a square in pixels. */
  col: number;
  row: number;
  cell: number;
  moved: boolean;
  turn: Turn | null;
}

const calm = () =>
  typeof matchMedia === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches;

const creaseName = (c: Crease) =>
  c.axis
    ? `Crease between rows ${c.at} and ${c.at + 1}`
    : `Crease between columns ${c.at} and ${c.at + 1}`;

function cellName(v: Seen, i: number, cols: number) {
  const what = ['blank paper', 'flower', 'thorn', 'window'][v.mark];
  const more = [
    v.through && 'seen through a window',
    v.buried > 0 && (v.buried > 1 ? `${v.buried} flowers covered` : 'covers a flower'),
  ].filter(Boolean);
  return `Row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}, ${[what, ...more].join(', ')}`;
}

/** The fold that carries the grabbed square about `by` squares along. */
function dragged(s: Folded, axis: number, from: number, by: number): Turn | null {
  const way = axis + (by < 0 ? 2 : 0);
  const len = along(s, way);
  // Counted in the direction of travel.
  const g = way < 2 ? from : len - 1 - from;
  if (g >= len - 1) return null;
  const size = Math.min(len - 1, Math.max(g + 1, Math.round(g + 0.5 + Math.abs(by) / 2 + 0.25)));
  return { way, size };
}

const SIDES = ['left', 'top', 'right', 'bottom'];
const KEYS: Record<string, number> = { ArrowRight: 0, ArrowDown: 1, ArrowLeft: 2, ArrowUp: 3 };

export default function View({ move }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const room = useRoom();
  const { state: p, live } = play;
  const all = replay(p, p.steps);
  const n = all.length - 1;
  const s = all[n];
  const over = solved(p, s);
  const left = p.folds - n;
  const count = tally(p, s);
  const lost = count.flowers - count.showing;
  const open = live && !over && left > 0 && !lost;

  const key = p.steps.join('');
  const [pick, setPick] = useState<{ key: string; c: Crease } | null>(null);
  const crease = open && pick?.key === key ? pick.c : null;
  const [aim, setAim] = useState<number | null>(null);
  const [pull, setPull] = useState<Turn | null>(null);
  const [motion, setMotion] = useState<Motion | null>(null);

  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLFieldSetElement>(null);
  const grab = useRef<Grab | null>(null);
  const was = useRef<Fold[]>(p.steps);
  const frame = useRef(0);
  const startAt = useRef(0);

  // Plays each single fold forward, and each undo backward.
  useEffect(() => {
    const prev = was.current;
    was.current = p.steps;
    if (prev.join('') === key) return;
    cancelAnimationFrame(frame.current);
    setPull(null);
    setAim(null);
    grab.current = null;
    const from = startAt.current;
    startAt.current = 0;
    const shared = sharedSteps(prev, p.steps);
    const fwd = p.steps.length === prev.length + 1 && shared === prev.length;
    const back = p.steps.length === prev.length - 1 && shared === p.steps.length;
    if ((!fwd && !back) || calm()) {
      setMotion(null);
      return;
    }
    const line = replay(p, fwd ? p.steps : prev);
    const before = line[shared];
    const turn = readFold((fwd ? p.steps : prev)[shared])!;
    const a = fwd ? from : 1;
    const b = fwd ? 1 : 0;
    const ms = (fwd ? 380 : 280) * Math.max(0.5, Math.abs(b - a));
    const t0 = performance.now();
    setMotion({ before, turn, k: a });
    const tick = (t: number) => {
      const u = Math.min(1, Math.max(0, (t - t0) / ms));
      const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      if (u < 1) {
        setMotion({ before, turn, k: a + (b - a) * e });
        frame.current = requestAnimationFrame(tick);
      } else setMotion(null);
    };
    frame.current = requestAnimationFrame(tick);
  }, [key]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useSound(n, (a, b) =>
    b > a
      ? [
          { sound: 'page', force: 0.8 },
          { sound: 'place', material: 'paper', force: 0.5, delay: 300 },
        ]
      : { sound: 'page', force: 0.5, pitch: 3 },
  );
  useSound(
    count.hidden,
    (a, b) => b > a && !over && !lost && { sound: 'collect', force: 0.5, delay: 340 },
  );

  const choose = (c: Crease | null) => {
    play.say(null);
    if (c) playSound('tap', { material: 'paper' });
    setAim(null);
    setPick(c ? { key, c } : null);
  };

  const make = (t: Turn, from = 0) => {
    if (play.now().join('') !== key) return;
    startAt.current = from;
    setPick(null);
    setPull(null);
    play.add(writeFold(t));
  };

  const creases: Crease[] = [];
  if (open) {
    for (let at = 1; at < s.cols; at++) creases.push({ axis: 0, at });
    for (let at = 1; at < s.rows; at++) creases.push({ axis: 1, at });
  }

  // Arrows pick a crease and slide it. Shift with an arrow folds that way.
  useKeys(
    open
      ? (k, e) => {
          if (k === 'Escape' && crease) {
            choose(null);
            return true;
          }
          const way = KEYS[k];
          if (way === undefined) return;
          if (e.shiftKey) {
            if (crease && way % 2 === crease.axis) make(turnAt(s, way, crease.at));
            return true;
          }
          const axis = way % 2;
          const len = along(s, way);
          if (len < 2) return true;
          const by = way < 2 ? 1 : -1;
          const at =
            crease?.axis === axis
              ? Math.min(len - 1, Math.max(1, crease.at + by))
              : by > 0
                ? 1
                : len - 1;
          choose({ axis, at });
          root.current
            ?.querySelector<HTMLElement>(`.ht-tab[data-crease="${axis}:${at}"]`)
            ?.focus({ preventScroll: true });
          return true;
        }
      : undefined,
  );
  useKeepFocus(open ? key || 'flat' : false);

  const down = (e: PointerEvent<HTMLFieldSetElement>) => {
    if (!open || e.button !== 0 || grab.current || !sheet.current) return;
    const r = sheet.current.getBoundingClientRect();
    const cell = r.width / s.cols;
    const col = Math.floor((e.clientX - r.left) / cell);
    const row = Math.floor((e.clientY - r.top) / cell);
    if (col < 0 || row < 0 || col >= s.cols || row >= s.rows) return;
    grab.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      col,
      row,
      cell,
      moved: false,
      turn: null,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const drag = (e: PointerEvent<HTMLFieldSetElement>) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.moved && Math.hypot(dx, dy) < 12) return;
    g.moved = true;
    const axis = Math.abs(dx) >= Math.abs(dy) ? 0 : 1;
    const by = (axis ? dy : dx) / g.cell;
    let t: Turn | null = null;
    if (Math.abs(by) >= 0.4) {
      const from = axis ? g.row : g.col;
      // With a crease picked, dragging a side across it folds there.
      const way = axis + (by < 0 ? 2 : 0);
      if (crease?.axis === axis && from < crease.at === way < 2) t = turnAt(s, way, crease.at);
      else t = dragged(s, axis, from, by);
    }
    if ((t && writeFold(t)) !== (g.turn && writeFold(g.turn))) {
      g.turn = t;
      setPull(t);
      if (t) playSound('tap', { material: 'paper', force: 0.5 });
    }
  };
  const up = (e: PointerEvent<HTMLFieldSetElement>) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    grab.current = null;
    if (g.moved) {
      if (g.turn) make(g.turn, 0.8);
      else setPull(null);
      return;
    }
    if (crease) {
      const at = crease.axis ? g.row : g.col;
      make(turnAt(s, crease.axis + (at < crease.at ? 0 : 2), crease.at));
      return;
    }
    // A tap on the paper picks the nearest crease.
    const r = sheet.current!.getBoundingClientRect();
    const fx = (e.clientX - r.left) / g.cell;
    const fy = (e.clientY - r.top) / g.cell;
    const near = (f: number, len: number) => Math.min(len - 1, Math.max(1, Math.round(f)));
    const cx = near(fx, s.cols);
    const cy = near(fy, s.rows);
    const ex = s.cols > 1 ? Math.abs(fx - cx) : 9;
    const ey = s.rows > 1 ? Math.abs(fy - cy) : 9;
    choose(ex <= ey ? { axis: 0, at: cx } : { axis: 1, at: cy });
  };
  const cancel = () => {
    grab.current = null;
    setPull(null);
  };

  // Everything is placed in squares of the flat sheet, with the folded sheet centered.
  const home = (f: { cols: number; rows: number }) => [
    (p.cols - f.cols) / 2,
    (p.rows - f.rows) / 2,
  ];
  const [ox, oy] = home(s);
  const place = ([x, y, w, h]: readonly number[]): CSSProperties => ({
    left: `${((ox + x) / p.cols) * 100}%`,
    top: `${((oy + y) / p.rows) * 100}%`,
    width: `${(w / p.cols) * 100}%`,
    height: `${(h / p.rows) * 100}%`,
  });

  let art = (
    <g transform={`translate(${ox * U} ${oy * U})`}>
      <Sheet paper={p} s={s} won={over} />
    </g>
  );
  const moving: Motion | null = pull ? { before: s, turn: pull, k: 1 } : motion;
  if (moving) {
    const { before, turn, k } = moving;
    const after = fold(before, turn);
    const { shift } = parts(before, turn);
    const [ax, ay] = home(before);
    const [bx, by] = home(after);
    const tx = bx - (turn.way % 2 ? 0 : shift);
    const ty = by - (turn.way % 2 ? shift : 0);
    art = (
      <g transform={`translate(${(ax + (tx - ax) * k) * U} ${(ay + (ty - ay) * k) * U})`}>
        {k >= 1 ? (
          <g transform={`translate(${(bx - tx) * U} ${(by - ty) * U})`}>
            <Sheet paper={p} s={after} />
          </g>
        ) : (
          <Folding paper={p} s={before} t={turn} k={k} />
        )}
      </g>
    );
  }

  const sides = crease
    ? [turnAt(s, crease.axis, crease.at), turnAt(s, crease.axis + 2, crease.at)]
    : [];
  const aimed = crease && aim !== null ? turnAt(s, aim, crease.at) : null;
  const views = s.stacks.map((st) => seen(p, st));

  const thorns = count.thorns - count.hidden;
  let status = n ? 'Pick the next crease.' : 'Tap a fold tab, or drag the paper.';
  let tone: 'bad' | undefined;
  if (lost) {
    status =
      lost > 1 ? 'Flowers are covered. Undo that fold.' : 'A flower is covered. Undo that fold.';
    tone = 'bad';
  } else if (!left && !over) {
    status = 'Out of folds. Undo one and try again.';
    tone = 'bad';
  } else if (pull) status = `${foldName(pull)}. Let go to fold.`;
  else if (crease) status = 'Which side goes on top?';

  // Short, wide screens keep the controls for folding beside the paper.
  const wide = !room.portrait && room.height < 820;
  const tall = Math.max(320, Math.min(640, room.height - (wide ? 165 : 225)));
  const style = { '--cols': p.cols, '--rows': p.rows, '--tall': `${tall}px` } as CSSProperties;

  return (
    <Board accent="rose" material="paper" width={wide ? 760 : 640} fill={false} className="ht">
      <div className="ht-col" style={style} ref={root} data-wide={wide || undefined}>
        <SheetHeader sheet={play} label="Folds left" value={left} max={p.folds} pips />
        <div className="ht-stage" data-open={open || undefined}>
          <div className="ht-area">
            <svg className="ht-art" viewBox={`0 0 ${p.cols * U} ${p.rows * U}`} aria-hidden="true">
              {art}
            </svg>
            <fieldset
              ref={sheet}
              className="ht-cells"
              aria-label="Paper"
              style={{ ...place([0, 0, s.cols, s.rows]), '--z-cols': s.cols } as CSSProperties}
              onPointerDown={down}
              onPointerMove={drag}
              onPointerUp={up}
              onPointerCancel={cancel}
            >
              {views.map((v, i) => (
                <span
                  key={i}
                  className="z-cell"
                  role="img"
                  data-cell={i}
                  data-print={'.fto'[v.mark]}
                  aria-label={cellName(v, i, s.cols)}
                />
              ))}
              {crease && !pull && (
                <div className="ht-marks" aria-hidden="true">
                  {aimed && (
                    <>
                      <i className="ht-aim" style={inner(parts(s, aimed).flap, s)} />
                      <i className="ht-land" style={inner(parts(s, aimed).land, s)} />
                    </>
                  )}
                  <i
                    className="ht-line"
                    data-axis={crease.axis}
                    style={
                      crease.axis
                        ? { top: `${(crease.at / s.rows) * 100}%` }
                        : { left: `${(crease.at / s.cols) * 100}%` }
                    }
                  />
                  {sides.map((t) => {
                    const at = spot(s, views, t);
                    return (
                      at && (
                        <span
                          key={`${crease.at}:${t.way}`}
                          className="ht-go z-appear"
                          style={{
                            left: `${(at[0] / s.cols) * 100}%`,
                            top: `${(at[1] / s.rows) * 100}%`,
                          }}
                        >
                          <Hop way={t.way} />
                        </span>
                      )
                    );
                  })}
                </div>
              )}
            </fieldset>
            {creases.map((c) => {
              const on = crease?.axis === c.axis && crease.at === c.at;
              return (
                <button
                  key={`${c.axis}:${c.at}`}
                  type="button"
                  className="ht-tab"
                  data-axis={c.axis}
                  data-crease={`${c.axis}:${c.at}`}
                  data-wait={motion ? true : undefined}
                  aria-label={creaseName(c)}
                  aria-pressed={on}
                  style={
                    c.axis
                      ? {
                          top: `${((oy + c.at) / p.rows) * 100}%`,
                          left: `${(ox / p.cols) * 100}%`,
                        }
                      : {
                          left: `${((ox + c.at) / p.cols) * 100}%`,
                          top: `${(oy / p.rows) * 100}%`,
                        }
                  }
                  onClick={(e) => {
                    // Enter on a picked crease moves on to choosing a side.
                    if (on && e.detail === 0) {
                      root.current?.querySelector<HTMLElement>('.ht-side')?.focus();
                      return;
                    }
                    choose(on ? null : c);
                    if (!on && e.detail === 0)
                      requestAnimationFrame(() =>
                        root.current?.querySelector<HTMLElement>('.ht-side')?.focus(),
                      );
                  }}
                >
                  <Hop way={c.axis} both />
                </button>
              );
            })}
          </div>
        </div>
        <div className="ht-dock">
          {crease ? (
            sides.map((t) => (
              <Button
                key={t.way}
                className="ht-side"
                data-way={t.way}
                aria-label={foldName(t)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && setAim(t.way)}
                onPointerLeave={() => setAim(null)}
                onFocus={(e) => e.currentTarget.matches(':focus-visible') && setAim(t.way)}
                onBlur={() => setAim(null)}
                onClick={() => make(t)}
              >
                <Hop way={t.way} />
                <span>Fold {SIDES[t.way]} over</span>
              </Button>
            ))
          ) : (
            <ul className="ht-goals" aria-label="Goals">
              <li data-state={lost ? 'bad' : undefined}>
                <Figure art="bloom" size={26} />
                <span>
                  <b>
                    {count.showing}/{count.flowers}
                  </b>{' '}
                  flowers showing
                </span>
              </li>
              <li data-state={thorns ? undefined : 'good'}>
                <Figure art="thorn" size={26} />
                <span>
                  <b>
                    {count.hidden}/{count.thorns}
                  </b>{' '}
                  thorns hidden
                </span>
              </li>
            </ul>
          )}
        </div>
      </div>
      <SheetControls
        sheet={tone && !over ? { ...play, news: status, tone } : play}
        status={status}
        reset
      />
    </Board>
  );
}

/** The middle of a blank square on the flap, where an arrow hides nothing. */
function spot(s: Folded, views: Seen[], t: Turn): [number, number] | null {
  const [bx, by, bw, bh] = parts(s, t).flap;
  let best: [number, number] | null = null;
  let least = Infinity;
  for (let y = by; y < by + bh; y++)
    for (let x = bx; x < bx + bw; x++) {
      const v = views[y * s.cols + x];
      if (v.mark !== BLANK) continue;
      const d = Math.hypot(x + 0.5 - bx - bw / 2, y + 0.5 - by - bh / 2) + (v.through ? 1 : 0);
      if (d < least) [best, least] = [[x + 0.5, y + 0.5], d];
    }
  return best;
}

function inner([x, y, w, h]: readonly number[], s: Folded): CSSProperties {
  return {
    left: `${(x / s.cols) * 100}%`,
    top: `${(y / s.rows) * 100}%`,
    width: `${(w / s.cols) * 100}%`,
    height: `${(h / s.rows) * 100}%`,
  };
}

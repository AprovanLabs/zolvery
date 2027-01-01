// The board: a grid of cells with the wisp and imps moving over it.
import { memo, useLayoutEffect, useRef, useState } from 'react';
import { type Cell, Grid, placeShapes, type Scene, type SceneShape, SceneView } from 'zolvery';
import { ACCENT, ART, BODY, CELL, UNDER } from './art';
import {
  CELLS,
  caught,
  type Field,
  glide,
  hasBerry,
  isImp,
  NEXT,
  PIECES,
  type Pos,
  SIZE,
  type Trace,
} from './snare';
import {
  berryPose,
  between,
  byBerry,
  type Pose,
  restOf,
  type Show,
  type Step,
  showOf,
  sideOf,
} from './stage';

const icons = (art: Record<string, SceneShape[]>) => {
  const out: Record<string, Scene> = {};
  for (const ch in art)
    out[ch] = {
      width: CELL,
      height: CELL,
      accent: ACCENT,
      shapes: placeShapes(art[ch], { x: CELL / 2, y: CELL / 2 }),
    };
  return out;
};
const ICONS = icons(ART);
const BODIES = icons(BODY);
const FLOORS = icons(UNDER);

export const Icon = memo(function Icon({ ch }: { ch: string }) {
  return (
    <span className="ls-icon" aria-hidden="true">
      <SceneView scene={ICONS[ch]} bare />
    </span>
  );
});

const Drawn = memo(function Drawn({ scene }: { scene: Scene }) {
  return (
    <span className="ls-icon" aria-hidden="true">
      <SceneView scene={scene} bare />
    </span>
  );
});

export const calm = () =>
  typeof matchMedia === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches;

export const where = (i: number) => `Row ${Math.floor(i / SIZE) + 1}, column ${(i % SIZE) + 1}`;
const nameOf = (ch: string) => PIECES[ch]?.name.toLowerCase() ?? 'empty';
const groundOf = (f: Field, p: Pos, i: number) => {
  const ch = f.board[i];
  if (ch === 'W' || isImp(ch) || (ch === 'b' && !hasBerry(f, p, i))) return '.';
  return ch;
};

export function stepsOf(f: Field, way: readonly number[]): Step[] {
  const out: Step[] = [];
  let p = f.start;
  for (const t of way) {
    const trace: Trace = { to: t, runs: [] };
    const q = glide(f, p, t, trace);
    out.push({ from: p, to: q, trace });
    p = q;
  }
  return out;
}

/** How long a move takes to show. */
export const lengthOf = (f: Field, s: Step, before?: Step) => showOf(f, s, sideOf(f, before)).ms;

const pct = (v: number) => `${((v - 0.5) * 100).toFixed(2)}%`;
const look = (p: Pose) => ({
  transform: `translate(${pct(p.x)}, ${pct(p.y)}) scale(${p.k.toFixed(3)})`,
  opacity: p.o,
});

const Mover = ({ ch, at, still }: { ch: string; at: Pose; still?: boolean }) => (
  <span className="ls-mover" data-mover={still ? undefined : ''} style={look(at)}>
    <Drawn scene={BODIES[ch]} />
  </span>
);

type Mark = 'aim' | 'way' | 'run' | 'stop';

/** How each cell is shaded for a move being weighed. */
function marksOf(s: Step | undefined): Map<number, Mark> {
  const out = new Map<number, Mark>();
  if (!s) return out;
  for (const c of between(s.from.wisp, s.trace.to)) out.set(c, 'way');
  for (const r of s.trace.runs) for (const c of r.path.slice(0, -1)) out.set(c, 'run');
  for (const r of s.trace.runs) out.set(r.path[r.path.length - 1], 'stop');
  out.set(s.trace.to, 'aim');
  return out;
}

// How soon a cell clears behind someone, and how early it makes room ahead.
const LEAVE = 70;
const AHEAD = 110;
const BITE = 60;

/** The moments in a show when the ground under someone changes. */
const beatsOf = (show: Show) =>
  [
    LEAVE,
    show.landed - AHEAD,
    ...show.start.map((t) => t + LEAVE),
    ...show.arrive.flatMap((t) => [t - AHEAD, t - BITE]),
  ]
    .filter((t) => t > 0 && t < show.ms)
    .sort((a, b) => a - b);

export function FieldView({
  f,
  pos,
  step,
  last = step,
  before,
  turn,
  open = [],
  preview,
  hint = -1,
  onCell,
  onAim,
  onDrag,
}: {
  f: Field;
  pos: Pos;
  /** The latest move, to animate. */
  step?: Step;
  /** The latest move, even when it isn't animated. */
  last?: Step;
  /** The move before the latest, which set where the wisp stood. */
  before?: Step;
  /** Changes whenever a new move should animate. */
  turn: string;
  open?: number[];
  preview?: Step;
  hint?: number;
  onCell?: (i: number) => void;
  onAim?: (i: number | null) => void;
  onDrag?: (from: number, to: number, done: boolean) => void;
}) {
  const layer = useRef<HTMLSpanElement>(null);
  const was = sideOf(f, before);
  const show = step && !calm() ? showOf(f, step, was) : null;
  const latest = useRef(show);
  latest.current = show;
  const [clock, setClock] = useState({ turn, t: Number.POSITIVE_INFINITY });
  if (clock.turn !== turn) setClock({ turn, t: show ? 0 : Number.POSITIVE_INFINITY });
  const now = clock.turn === turn ? clock.t : show ? 0 : Number.POSITIVE_INFINITY;

  useLayoutEffect(() => {
    const root = layer.current;
    const s = latest.current;
    if (!root || !turn) return;
    const els = [...root.querySelectorAll<HTMLElement>('[data-mover]')];
    for (const el of els) for (const a of el.getAnimations()) a.cancel();
    if (!s) return;
    s.tracks.forEach((keys, i) => {
      els[i]?.animate(
        keys.map((k) => ({ ...look(k), offset: Math.min(1, k.t / s.ms) })),
        { duration: s.ms, easing: 'linear' },
      );
    });
    const timers = [...beatsOf(s), s.ms].map((t) =>
      setTimeout(() => setClock({ turn, t: t >= s.ms ? Number.POSITIVE_INFINITY : t }), t),
    );
    return () => {
      for (const id of timers) clearTimeout(id);
    };
  }, [turn]);

  const moving = show && step && now < show.ms ? show : null;
  /** Whether someone stands on a cell at this moment of the move. */
  const stood = (i: number) => {
    if (!moving || !step) return i === pos.wisp || pos.imps.includes(i);
    if (i === step.from.wisp && now < LEAVE) return true;
    if (i === step.to.wisp && now >= moving.landed - AHEAD) return true;
    return pos.imps.some((c, k) => {
      const old = step.from.imps[k];
      if (old === c) return c === i;
      if (old === i) return now < moving.start[k] + LEAVE;
      return c === i && now >= moving.arrive[k] - AHEAD;
    });
  };

  const side = sideOf(f, last);
  const rest = restOf(f, pos, side);
  const marks = marksOf(moving ? undefined : preview);
  // A berry the wisp shares a cell with sits beside it.
  let berry = byBerry(f, pos) ? pos.wisp : -1;
  let berrySide = 1;
  if (moving && step) {
    const { wisp: a } = step.from;
    const { wisp: b } = step.to;
    const eater = pos.imps.indexOf(b);
    berry = -1;
    if (hasBerry(f, step.from, a) && now < LEAVE) berry = a;
    else if (
      hasBerry(f, step.from, b) &&
      now >= moving.landed - AHEAD &&
      (eater < 0 || now < moving.arrive[eater] - BITE)
    ) {
      berry = b;
      if (eater >= 0) berrySide = side;
    }
  }
  const movers = (
    <span className="ls-layer" ref={layer} aria-hidden="true">
      {berry >= 0 && <Mover ch="b" at={berryPose(berry, berrySide)} still />}
      <Mover ch="W" at={rest[0]} />
      {pos.imps.map((_, k) => (
        <Mover key={k} ch={f.shy[k] ? 'S' : 'I'} at={rest[k + 1]} />
      ))}
    </span>
  );

  const cell = (i: number): Cell => {
    const g = groundOf(f, pos, i);
    const k = pos.imps.indexOf(i);
    const can = open.includes(i);
    const parts: string[] = [];
    if (k >= 0) parts.push(`${f.shy[k] ? 'shy imp' : 'imp'}${caught(f, pos, k) ? ' caught' : ''}`);
    if (pos.wisp === i) parts.push('wisp');
    if (g !== '.' || !parts.length) parts.push(nameOf(g));
    if (can) parts.push('can go here');
    if (hint === i) parts.push('hint');

    let drawn = g;
    if (moving && step && g === '.' && hasBerry(f, step.from, i)) {
      const eater = pos.imps.indexOf(i);
      if (now < moving.arrive[eater] - BITE) drawn = 'b';
    }
    const under = stood(i);
    let ground = null;
    if (drawn !== '.') {
      if (i === berry) ground = null;
      else if (under && FLOORS[drawn])
        ground = (
          <span className="ls-floor">
            <Drawn scene={FLOORS[drawn]} />
          </span>
        );
      else
        ground = (
          <span className="ls-ground">
            <Icon ch={drawn} />
          </span>
        );
    }
    const mark = marks.get(i);
    const cls = ['ls-cell'];
    if (can && (!marks.size || mark === 'aim')) cls.push('ls-open');
    if (mark) cls.push(`ls-${mark}`);
    if (hint === i) cls.push('ls-hint');
    return {
      label: `${where(i)}, ${parts.join(', ')}`,
      piece: false,
      className: cls.join(' '),
      content: (
        <>
          {ground}
          {i === CELLS - 1 && movers}
        </>
      ),
    };
  };

  return (
    <Grid
      columns={SIZE}
      label="Board"
      className="ls-field"
      maxCell={56}
      motion={false}
      cell={cell}
      onCell={onCell}
      onAim={onAim}
      onDrag={onDrag}
    />
  );
}

/** The cell a drag from the wisp points at. */
export function aimed(from: number, to: number, open: number[]): number {
  if (to === from) return -1;
  const dr = Math.floor(to / SIZE) - Math.floor(from / SIZE);
  const dc = (to % SIZE) - (from % SIZE);
  const d = Math.abs(dr) > Math.abs(dc) ? (dr > 0 ? 2 : 0) : dc > 0 ? 1 : 3;
  let best = -1;
  let c = from;
  for (let n = 0; n < Math.max(Math.abs(dr), Math.abs(dc)); n++) {
    c = NEXT[c][d];
    if (c < 0) break;
    if (open.includes(c)) best = c;
  }
  return best;
}

export function EditView({
  board,
  held,
  onCell,
  onDrag,
  onAlt,
  onKey,
}: {
  board: string;
  held: number;
  onCell: (i: number) => void;
  onDrag: (from: number, to: number, done: boolean) => void;
  onAlt: (i: number) => void;
  onKey: (key: string, i: number) => boolean | undefined;
}) {
  return (
    <Grid
      columns={SIZE}
      label="Board"
      className="ls-field ls-edit"
      maxCell={56}
      motion={false}
      cell={(i): Cell => ({
        label: `${where(i)}, ${nameOf(board[i])}`,
        piece: false,
        selected: i === held || undefined,
        className: 'ls-cell',
        content:
          board[i] === '.' ? null : (
            <span className="ls-ground">
              <Icon ch={board[i]} />
            </span>
          ),
      })}
      onCell={onCell}
      onDrag={onDrag}
      onAlt={onAlt}
      onKey={onKey}
    />
  );
}

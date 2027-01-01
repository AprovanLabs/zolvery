// The board: a grid of cells with the wisp and imps moving over it.
import { memo, useLayoutEffect, useRef } from 'react';
import { type Cell, Grid, placeShapes, type Scene, SceneView, type Trail } from 'zolvery';
import { ACCENT, ART, CELL } from './art';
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

const ICONS: Record<string, Scene> = {};
for (const ch in ART)
  ICONS[ch] = {
    width: CELL,
    height: CELL,
    accent: ACCENT,
    shapes: placeShapes(ART[ch], { x: CELL / 2, y: CELL / 2 }),
  };

export const Icon = memo(function Icon({ ch }: { ch: string }) {
  return (
    <span className="ls-icon" aria-hidden="true">
      <SceneView scene={ICONS[ch]} bare />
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

/** One move as it looked. */
export interface Step {
  from: Pos;
  to: Pos;
  trace: Trace;
}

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

/** Splits a run where it goes through a burrow. */
function legs(f: Field, path: number[]): number[][] {
  const out: number[][] = [[path[0]]];
  for (let i = 1; i < path.length; i++) {
    if (f.exit[path[i - 1]] === path[i] && i > 1) out.push([path[i]]);
    else out[out.length - 1].push(path[i]);
  }
  return out;
}

const far = (a: number, b: number) =>
  Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE)) + Math.abs((a % SIZE) - (b % SIZE));
const spot = (i: number) => `translate(${(i % SIZE) * 100}%, ${Math.floor(i / SIZE) * 100}%)`;

const GLIDE_MS = 170;
const RUN_MS = 55;

/** How long a move takes to show. */
export function lengthOf(s: Step): number {
  let ms = GLIDE_MS;
  for (const r of s.trace.runs) ms += 60 + r.path.length * RUN_MS;
  return ms;
}

function play(el: HTMLElement | null, path: number[], f: Field, delay: number, ms: number) {
  if (!el) return;
  for (const a of el.getAnimations()) a.cancel();
  const frames: Keyframe[] = [];
  const n = path.length - 1;
  path.forEach((c, i) => {
    const jump = i > 0 && f.exit[path[i - 1]] === c && i > 1;
    if (jump) frames.push({ transform: spot(path[i - 1]), offset: i / n, opacity: 0 });
    frames.push({ transform: spot(c), offset: i / n, opacity: 1 });
  });
  el.animate(frames, {
    duration: ms,
    delay,
    fill: 'backwards',
    easing: n === 1 ? 'cubic-bezier(0.3, 0.1, 0.2, 1)' : 'ease-in-out',
  });
}

export function trailsOf(f: Field, s: Step, preview = false): Trail[] {
  const out: Trail[] = [];
  if (preview)
    out.push({ cells: [s.from.wisp, s.trace.to], color: 'var(--z-accent)', width: 0.14 });
  for (const r of s.trace.runs)
    for (const leg of legs(f, r.path))
      if (leg.length > 1)
        out.push(
          preview
            ? { cells: leg, color: 'var(--z-ink)', width: 0.08, arrow: true, dashed: true }
            : { cells: leg, color: 'var(--ls-track)', width: 0.3 },
        );
  return out;
}

export function FieldView({
  f,
  pos,
  step,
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
  const latest = useRef({ step, f });
  latest.current = { step, f };
  useLayoutEffect(() => {
    const root = layer.current;
    const { step: s, f } = latest.current;
    if (!root || !turn) return;
    const els = [...root.querySelectorAll<HTMLElement>('[data-mover]')];
    for (const el of els) for (const a of el.getAnimations()) a.cancel();
    if (!s || calm()) return;
    play(els[0], [s.from.wisp, s.trace.to], f, 0, GLIDE_MS + far(s.from.wisp, s.trace.to) * 12);
    const body = els[0].firstElementChild as HTMLElement;
    for (const a of body.getAnimations()) a.cancel();
    if (body.dataset.perch)
      body.animate([{ transform: 'none' }, { transform: 'none' }], {
        duration: lengthOf(s) - 80,
      });
    let at = GLIDE_MS;
    for (const r of s.trace.runs) {
      const ms = 60 + r.path.length * RUN_MS;
      play(els[r.imp + 1], r.path, f, at, ms);
      at += ms;
    }
  }, [turn]);

  const shared = pos.imps.includes(pos.wisp);
  const movers = (
    <span className="ls-layer" ref={layer} aria-hidden="true">
      <span className="ls-mover" data-mover="" style={{ transform: spot(pos.wisp) }}>
        <span className="ls-body" data-perch={shared || undefined}>
          <Icon ch="W" />
        </span>
      </span>
      {pos.imps.map((c, k) => (
        <span key={k} className="ls-mover" data-mover="" style={{ transform: spot(c) }}>
          <span className="ls-body" data-caught={caught(f, pos, k) || undefined}>
            <Icon ch={f.shy[k] ? 'S' : 'I'} />
          </span>
        </span>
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
    return {
      label: `${where(i)}, ${parts.join(', ')}`,
      piece: false,
      className: `ls-cell${can ? ' ls-open' : ''}${hint === i ? ' ls-hint' : ''}`,
      content: (
        <>
          {g !== '.' && (
            <span className="ls-ground" data-under={k >= 0 || pos.wisp === i || undefined}>
              <Icon ch={g} />
            </span>
          )}
          {i === CELLS - 1 && movers}
        </>
      ),
    };
  };

  const trail = preview ? trailsOf(f, preview, true) : step ? trailsOf(f, step) : [];
  return (
    <Grid
      columns={SIZE}
      label="Board"
      className="ls-field"
      maxCell={56}
      motion={false}
      cell={cell}
      trail={trail}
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

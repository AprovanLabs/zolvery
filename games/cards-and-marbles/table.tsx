// The drawn board and the spots on it that can be pressed.
import { type KeyboardEvent, type MouseEvent, useMemo, useRef } from 'react';
import { seatColor } from 'zolvery';
import {
  ARM,
  BASE,
  type Board,
  CORNER,
  centerPlace,
  entryOf,
  lengthOf,
  ownerOf,
  placeOf,
} from './board';
import { layout, type Pt } from './layout';

/** A mark for each seat, drawn in a box from -1 to 1. */
const MARKS = [
  'M-0.55 0a0.55 0.55 0 1 0 1.1 0a0.55 0.55 0 1 0 -1.1 0z',
  'M-0.8 -0.28h1.6v0.56h-1.6z',
  'M0 -0.8l0.8 1.35h-1.6z',
  'M-0.26 -0.8h0.52v0.54h0.54v0.52h-0.54v0.54h-0.52v-0.54h-0.54v-0.52h0.54z',
  'M-0.75 -0.4l0.35 -0.35l0.4 0.4l0.4 -0.4l0.35 0.35l-0.4 0.4l0.4 0.4l-0.35 0.35l-0.4 -0.4l-0.4 0.4l-0.35 -0.35l0.4 -0.4z',
  'M-0.7 -0.6h1.4v0.42h-1.4zM-0.7 0.18h1.4v0.42h-1.4z',
];

export function Mark({ seat }: { seat: number }) {
  return (
    <svg className="c-mark" viewBox="-1.3 -1.3 2.6 2.6" aria-hidden="true">
      <circle r="1.15" style={{ fill: seatColor(seat) }} />
      <path d={MARKS[seat % 6]} transform="scale(0.72)" />
    </svg>
  );
}

function Marble({ seat, at, fresh }: { seat: number; at: Pt; fresh: boolean }) {
  const r = 0.46;
  return (
    <g className="c-marble" style={{ transform: `translate(${at.x}px, ${at.y}px)` }}>
      {fresh && <circle className="c-fresh" r={0.68} />}
      <circle r={r} style={{ fill: seatColor(seat) }} />
      <path d={MARKS[seat % 6]} transform={`scale(${r * 0.62})`} />
    </g>
  );
}

export interface Spot {
  place: number;
  kind: 'source' | 'chosen' | 'go' | 'hit' | 'swap';
  label: string;
  /** Steps shown on a stretch of a seven. */
  n?: number;
  aim?: boolean;
}

const pts = (list: Pt[]) => list.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' ');

export function Tabletop({
  board,
  bottom,
  spots,
  trail,
  fresh,
  label,
  onSpot,
}: {
  board: Board;
  bottom: number;
  spots: Spot[];
  /** Places a move would pass through. */
  trail: number[];
  /** Marbles that moved lately. */
  fresh: number[];
  label: string;
  onSpot: (place: number) => void;
}) {
  const { seats, each } = board;
  const L = useMemo(() => layout({ seats, each, at: [] }, bottom), [seats, each, bottom]);
  const box = useRef<HTMLDivElement>(null);
  const len = lengthOf(board);
  const center = centerPlace(board);
  const track = L.at.slice(0, len);
  const seatList = Array.from({ length: seats }, (_, s) => s);

  const waiting = new Array<number>(seats).fill(0);
  const where = board.at.map((p, i) => {
    const s = ownerOf(board, i);
    return p === BASE ? L.bases[s][waiting[s]++] : L.at[placeOf(board, s, p)];
  });

  const pct = (p: Pt) => ({
    left: `${((p.x - L.box.x) / L.box.w) * 100}%`,
    top: `${((p.y - L.box.y) / L.box.h) * 100}%`,
  });

  // Spots are small on a phone, so a near miss finds the closest one.
  const near = (e: MouseEvent<HTMLDivElement>) => {
    if (!spots.length || !box.current || (e.target as HTMLElement).closest('button')) return;
    const r = box.current.getBoundingClientRect();
    const x = L.box.x + ((e.clientX - r.left) / r.width) * L.box.w;
    const y = L.box.y + ((e.clientY - r.top) / r.height) * L.box.h;
    let best = Math.max(1.4, (26 / r.width) * L.box.w);
    let found = -1;
    for (const s of spots) {
      const p = L.at[s.place];
      const d =
        Math.hypot(p.x - x, p.y - y) - (s.place > center && s.place <= center + seats ? 0.7 : 0);
      if (d < best) {
        best = d;
        found = s.place;
      }
    }
    if (found >= 0) onSpot(found);
  };

  const arrows = (e: KeyboardEvent<HTMLDivElement>) => {
    const by =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!by) return;
    const list = [...e.currentTarget.querySelectorAll('button')];
    const k = list.indexOf(e.target as HTMLButtonElement);
    if (k < 0) return;
    e.preventDefault();
    list[(k + by + list.length) % list.length].focus();
  };

  const ring = (s: Spot) => {
    const p = L.at[s.place];
    const base = s.place > center && s.place <= center + seats;
    if (base) return null;
    const r = s.place === center ? 0.92 : s.kind === 'go' ? 0.56 : 0.74;
    return (
      <g key={s.place} className="c-spot" data-kind={s.kind} data-aim={s.aim || undefined}>
        <circle cx={p.x} cy={p.y} r={s.n ? 0.5 : r} />
        {s.n ? (
          <text x={p.x} y={p.y} dy="0.36em">
            {s.n}
          </text>
        ) : (
          s.kind === 'go' && <circle className="c-dot" cx={p.x} cy={p.y} r={0.24} />
        )}
      </g>
    );
  };
  const under = spots.filter((s) => s.kind !== 'go' && !s.n);
  const over = spots.filter((s) => s.kind === 'go' || s.n);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      ref={box}
      className="c-table z-grow"
      role="group"
      aria-label={label}
      style={{ aspectRatio: `${L.box.w} / ${L.box.h}`, maxWidth: (440 * L.box.w) / L.box.h }}
      data-live={spots.length > 0 || undefined}
      onClick={near}
      onKeyDown={arrows}
    >
      <svg viewBox={`${L.box.x} ${L.box.y} ${L.box.w} ${L.box.h}`} aria-hidden="true">
        <polygon className="c-edge" points={pts(track)} />
        <polygon className="c-face" points={pts(track)} />
        {seatList.map((s) => {
          const c = L.at[s * ARM + CORNER];
          return <line key={s} className="c-spoke" x1={c.x} y1={c.y} x2={0} y2={0} />;
        })}
        <polygon className="c-track" points={pts(track)} />
        {seatList.map((s) => {
          const entry = L.at[(s * ARM + entryOf(board)) % len];
          const first = L.at[placeOf(board, s, entryOf(board) + 1)];
          const end = L.at[placeOf(board, s, entryOf(board) + each)];
          return (
            <g key={s}>
              <line className="c-door" x1={entry.x} y1={entry.y} x2={first.x} y2={first.y} />
              <line className="c-lane-edge" x1={first.x} y1={first.y} x2={end.x} y2={end.y} />
              <line
                className="c-lane"
                style={{ stroke: seatColor(s) }}
                x1={first.x}
                y1={first.y}
                x2={end.x}
                y2={end.y}
              />
            </g>
          );
        })}
        {seatList.map((s) => {
          const b = L.at[center + 1 + s];
          const lit = spots.find((x) => x.place === center + 1 + s);
          const h = each === 2 ? 1.3 : 2.34;
          return (
            <g key={s}>
              <rect
                className="c-base"
                data-kind={lit?.kind}
                x={-1.17}
                y={-h / 2}
                width={2.34}
                height={h}
                rx={0.6}
                transform={`translate(${b.x} ${b.y}) rotate(${L.turns[s]})`}
              />
              {L.bases[s].map((p, k) => (
                <circle key={k} className="c-hole" cx={p.x} cy={p.y} r={0.26} />
              ))}
            </g>
          );
        })}
        {track.map((p, k) => {
          const s = Math.floor(k / ARM);
          if (k % ARM === 0)
            return (
              <g key={k} transform={`translate(${p.x} ${p.y})`}>
                <rect
                  className="c-start"
                  style={{ fill: seatColor(s) }}
                  x={-0.42}
                  y={-0.42}
                  width={0.84}
                  height={0.84}
                  rx={0.16}
                  transform={`rotate(${L.angles[s]})`}
                />
                <path d={MARKS[s % 6]} transform="scale(0.28)" />
              </g>
            );
          if (k % ARM === CORNER)
            return (
              <rect
                key={k}
                className="c-gate"
                x={-0.32}
                y={-0.32}
                width={0.64}
                height={0.64}
                transform={`translate(${p.x} ${p.y}) rotate(45)`}
              />
            );
          return <circle key={k} className="c-hole" cx={p.x} cy={p.y} r={0.24} />;
        })}
        {seatList.flatMap((s) =>
          Array.from({ length: each }, (_, h) => {
            const p = L.at[placeOf(board, s, entryOf(board) + 1 + h)];
            return <circle key={`${s}-${h}`} className="c-home" cx={p.x} cy={p.y} r={0.3} />;
          }),
        )}
        <circle className="c-center" r={0.72} />
        <circle className="c-hole" r={0.26} />
        {trail.length > 1 && (
          <polyline className="c-trail" points={pts(trail.map((p) => L.at[p]))} />
        )}
        {under.map(ring)}
        {where.map((p, i) => (
          <Marble
            key={i}
            seat={ownerOf(board, i)}
            at={p}
            fresh={board.at[i] !== BASE && fresh.includes(i)}
          />
        ))}
        {over.map(ring)}
      </svg>
      {spots.map((s) => {
        const base = s.place > center && s.place <= center + seats;
        const w = ((base ? 2.6 : s.n ? 1 : 1.3) / L.box.w) * 100;
        return (
          <button
            key={s.place}
            type="button"
            className="c-hit"
            data-kind={s.kind}
            aria-label={s.label}
            aria-pressed={s.kind === 'chosen' || undefined}
            style={{ ...pct(L.at[s.place]), width: `${w}%` }}
            onClick={() => onSpot(s.place)}
          />
        );
      })}
    </div>
  );
}

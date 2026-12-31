import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef } from 'react';
import type { Seat } from '../api';
import { useMatch } from '../view/context';
import { type Box, cx, seatColor, vars } from './base';
import type { Beats } from './beat';
import { FillProvider, useGrowth } from './filling';
import { bump, cheer, pending, pulse, still, useChange } from './motion';
import type { Accent } from './pieces';
import { useSteady } from './steady';

export { type Ball, BallIcon, ShotTable, type ShotTableProps } from './aim';
export { type AutoOptions, AutoSwitch, type RollOptions, useAuto, useRoll } from './autoplay';
export { Button, Die, seatColor } from './base';
export * from './beat';
export { useBoardMotion } from './board';
export * from './cards';
export * from './council';
export * from './dice';
export * from './dominoes';
export { type DragDrop, type DragOptions, useDragDrop } from './drag';
export { type Edge, EdgeBoard, type EdgeCell } from './edges';
export * from './field';
export * from './figure';
export * from './grid';
export * from './mahjong';
export * from './map';
export * from './pieces';
export * from './piles';
export { type FieldView, Playfield, type PlayfieldProps } from './playfield';
export * from './puzzle';
export {
  type Clip,
  type Replay,
  type ReplayOptions,
  type ShotOptions,
  type ShotPlayback,
  spotsAt,
  useReplay,
  useShots,
} from './replay';
export * from './sheet';
export { Steady } from './steady';
export * from './table';
export { type Chain, Tower, type TowerLayer, useChain } from './tower';
export * from './turns';
export * from './words';

/**
 * The outer column of a game. Give a new game an `accent`, or `stone` where
 * seat colors fill the board. It colors the pieces inside, tightens the
 * spacing, animates what changes, and grows the board and cards to fill the
 * screen.
 */
export function Board({
  width,
  accent,
  fill = !!accent,
  className,
  style,
  children,
}: Box & {
  /** Width in pixels. A board that fills grows wider from here. */
  width?: number;
  accent?: Accent;
  /** Grows grids, cards, and dice to fill spare screen space. On by default with an `accent`. */
  fill?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const filler = useGrowth(ref, fill);
  return (
    <div
      ref={ref}
      className={cx('z-board', className)}
      data-accent={accent}
      data-fill={filler ? true : undefined}
      style={{ ...vars({ '--z-width': width && `${width}px` }), ...style }}
    >
      <FillProvider filler={filler}>{children}</FillProvider>
    </div>
  );
}

/**
 * Every seat, with the active one filled. `scores` may hold any short mark.
 * `notes` adds a line under each score. `compact` keeps every seat on one row.
 * Turns, changed scores, and winners are animated.
 */
export function Seats({
  scores,
  notes,
  turn: shown,
  beat,
  compact,
  label,
}: {
  scores?: ReactNode[];
  notes?: ReactNode[];
  /** Seats to fill in place of those whose turn it is. */
  turn?: readonly Seat[];
  /** From `useBeat`. Marks who just acted and whom it happened to. */
  beat?: Beats;
  compact?: boolean;
  label?: string;
}) {
  const { seats, turn, result } = useMatch();
  const told = beat?.now ?? null;
  const active =
    told && beat!.busy && told.by != null ? [told.by] : (shown ?? (result ? result.winners : turn));
  const ref = useRef<HTMLUListElement>(null);
  useSteady(ref, true, 160);
  const seatAt = (s: Seat) => ref.current?.children[seats.findIndex((x) => x.seat === s)];
  useChange(told?.id ?? -1, () => {
    if (!told) return;
    if (told.by != null) pulse(seatAt(told.by));
    for (const s of seats) if (beat!.hits(s.seat)) bump(seatAt(s.seat), 220, 1.05);
  });
  useChange(active.join(), (was) => {
    if (result) return;
    const before = was.split(',');
    for (const s of active) if (!before.includes(String(s))) bump(seatAt(s), 0, 1.04);
  });
  useChange(!!result, (_, wait) => {
    if (result && result.winners.length < seats.length)
      for (const s of result.winners) cheer(seatAt(s), wait + 80, 6);
  });
  const scored = useRef<string[] | null>(null);
  useLayoutEffect(() => {
    const marks = [...(ref.current?.children ?? [])].map((li) => li.querySelector('.z-seat-score'));
    const now = marks.map((m) => m?.textContent ?? '');
    const was = scored.current;
    scored.current = now;
    if (!was || still()) return;
    marks.forEach((m, i) => {
      if (m && was[i] && now[i] !== was[i]) queueMicrotask(() => bump(m, pending(), 1.2));
    });
  });
  return (
    <ul
      ref={ref}
      className="z-seats"
      aria-label={label}
      data-compact={compact || notes ? true : undefined}
      style={vars({ '--z-cols': seats.length })}
    >
      {seats.map((s) => (
        <li
          key={s.seat}
          className="z-seat"
          aria-current={active.includes(s.seat)}
          data-acted={(told && told.by === s.seat) || undefined}
          data-hit={(told && beat!.hits(s.seat)) || undefined}
          style={vars({ '--z-seat': seatColor(s.seat) })}
        >
          <span className="z-seat-name">{s.name}</span>
          {scores?.[s.seat] !== undefined && <span className="z-seat-score">{scores[s.seat]}</span>}
          {notes?.[s.seat] != null && <small className="z-seat-note">{notes[s.seat]}</small>}
        </li>
      ))}
    </ul>
  );
}

export function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: readonly (T | { value: T; label: ReactNode })[];
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="z-choice" aria-label={label} disabled={disabled}>
      {options.map((o) => {
        const opt = typeof o === 'object' ? o : { value: o, label: o };
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={opt.value === value}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </fieldset>
  );
}

export function Field({
  label,
  value,
  onChange,
  multiline,
  rows = 4,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  rows?: number;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  'aria-describedby'?: string;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
}) {
  const id = useId();
  const props = {
    id,
    ...rest,
    value,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  return (
    <label className="z-field" htmlFor={id}>
      {label}
      {multiline ? <textarea rows={rows} {...props} /> : <input {...props} />}
    </label>
  );
}

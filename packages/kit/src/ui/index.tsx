import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef } from 'react';
import type { Seat } from '../api';
import { useMatch } from '../view/context';
import { seatColor, vars } from './base';
import type { Beats } from './beat';
import { bump, cheer, pending, pulse, still, useChange } from './motion';
import { Emblem, useShowSeats } from './named';
import { useSteady } from './steady';

export * from './abilities';
export { type Ball, BallIcon, ShotTable, type ShotTableProps } from './aim';
export { Animal, type AnimalMood, type AnimalName } from './animal';
export * from './arenamap';
export { type AutoOptions, AutoSwitch, type RollOptions, useAuto, useRoll } from './autoplay';
export { Button, Die, seatColor } from './base';
export * from './battle';
export * from './beat';
export * from './bidding';
export * from './blocks';
export { useBoardMotion } from './board';
export * from './bouts';
export * from './cards';
export * from './chess';
export * from './council';
export * from './course';
export * from './crossword';
export * from './dice';
export * from './dominoes';
export { type DragDrop, type DragOptions, useDragDrop } from './drag';
export {
  DrawingView,
  SketchPad,
  type SketchPadOptions,
  type SketchPadState,
  useSketchPad,
} from './drawing';
export { type Edge, EdgeBoard, type EdgeCell } from './edges';
export * from './field';
export * from './figure';
export { Beside, Board, Choice } from './frame';
export * from './freeplay';
export * from './grid';
export * from './mahjong';
export * from './map';
export * from './padsend';
export * from './party';
export * from './partyview';
export * from './pieces';
export * from './piles';
export {
  type FieldGrab,
  type FieldPick,
  type FieldTouch,
  type FieldView,
  Playfield,
  type PlayfieldProps,
} from './playfield';
export * from './push';
export * from './puzzle';
export * from './recap';
export {
  type Clip,
  type ClipSound,
  type Replay,
  type ReplayOptions,
  type RollSounds,
  type ShotOptions,
  type ShotPlayback,
  spotsAt,
  useReplay,
  useShots,
} from './replay';
export * from './rerolls';
export { SceneView } from './scene';
export * from './sheet';
export * from './slopes';
export {
  playSound,
  type SoundCue,
  type SoundOptions,
  useSound,
  useSoundLoop,
} from './sound';
export type * from './sounds';
export * from './sport';
export * from './sportplay';
export * from './sportSounds';
export { Steady } from './steady';
export { SteerPad } from './steer';
export * from './submissions';
export * from './table';
export {
  type Drift,
  Drifting,
  type DriftOptions,
  type DriftWave,
  driftAt,
  type ThrowControls,
  type ThrowOptions,
  type ThrowSurface,
  useDrift,
  useThrow,
} from './throwing';
export { type Chain, Tower, type TowerLayer, useChain } from './tower';
export * from './turns';
export { LetterRack, type Spelling, type SpellingOptions, useSpelling } from './words';

/**
 * Every seat, with the active one filled. `scores` may hold any short mark.
 * `goal` shows the score that wins beside each number, as in 7/10.
 * `notes` adds a line under each score. `compact` keeps every seat on one row.
 * It is the one place players are named. Turns, scores, and winners animate.
 */
export function Seats({
  names,
  scores,
  goal,
  notes,
  turn: shown,
  beat,
  compact,
  label,
  sides,
}: {
  /** Names of the places at the table, when they aren't the match's seats. The first is the viewer's. */
  names?: readonly string[];
  scores?: ReactNode[];
  /** The score that wins, shown small beside each score that is a number. */
  goal?: number;
  notes?: ReactNode[];
  /** Seats to fill in place of those whose turn it is. */
  turn?: readonly Seat[];
  /** From `useBeat`. Marks who just acted and whom it happened to. */
  beat?: Beats;
  compact?: boolean;
  label?: string;
  /**
   * Each seat's side, to show one entry per side. `scores`, `notes`, and
   * `turn` then go by side, and side `n` takes the color of seat `n`.
   */
  sides?: readonly number[];
}) {
  const match = useMatch();
  const { turn, result } = match;
  const told = beat?.now ?? null;
  const group = (list: readonly Seat[]) => (sides ? [...new Set(list.map((s) => sides[s]))] : list);
  const seats = sides
    ? [...new Set(sides)]
        .sort((a, b) => a - b)
        .map((side) => {
          const of = match.seats.filter((s) => sides[s.seat] === side);
          const alone = match.seats.filter((s) => s.local).length === 1 && of.length > 1;
          const names = of
            .slice()
            .sort((a, b) => (alone ? +b.local - +a.local : 0))
            .map((s) => (alone && s.local ? 'You' : s.name));
          // Several bots on one side read as one.
          const bots = of.filter((s) => s.bot).length;
          if (bots > 1) {
            const people = of.filter((s) => !s.bot).map((s) => (alone && s.local ? 'You' : s.name));
            return {
              seat: side,
              name: [...people, `${bots} bots`].join(', '),
              local: of.some((s) => s.local),
            };
          }
          return { seat: side, name: names.join(', '), local: of.some((s) => s.local) };
        })
    : names
      ? names.map((name, seat) => ({ seat, name, local: seat === 0 }))
      : match.seats;
  const acting = told && beat!.busy && told.by != null ? group([told.by]) : null;
  const given = acting ?? shown ?? group(result ? result.winners : turn);
  const local = seats.filter((s) => s.local);
  const follows = !acting && !shown && !result;
  const { marked, waits } = useShowSeats({
    names: seats.map((s) => s.name),
    you: local.length === 1 ? local[0].seat : null,
    lit: given,
    follows,
    over: !!result,
  });
  const active = follows && waits.length ? waits : given;
  const tight = !!(compact || notes);
  const ref = useRef<HTMLUListElement>(null);
  useSteady(ref, true, 160);
  const seatAt = (s: Seat) => ref.current?.children[seats.findIndex((x) => x.seat === s)];
  useChange(told?.id ?? -1, () => {
    if (!told) return;
    if (told.by != null) pulse(seatAt(group([told.by])[0]));
    for (const s of group(match.seats.filter((x) => beat!.hits(x.seat)).map((x) => x.seat)))
      bump(seatAt(s), 220, 1.05);
  });
  useChange(active.join(), (was) => {
    if (result) return;
    const before = was.split(',');
    for (const s of active) if (!before.includes(String(s))) bump(seatAt(s), 0, 1.04);
  });
  useChange(!!result, (_, wait) => {
    if (result && (result.coop === 'won' || group(result.winners).length < seats.length))
      for (const s of group(result.winners)) cheer(seatAt(s), wait + 80, 6);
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
      data-compact={tight || undefined}
      data-crowded={(goal !== undefined && seats.length > 4) || undefined}
      data-marked={marked || undefined}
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
          {marked && !tight && (
            <span className="z-mark">
              <Emblem seat={s.seat} />
            </span>
          )}
          <span className="z-seat-name" data-many={(sides && s.name.includes(', ')) || undefined}>
            {marked && tight && <Emblem seat={s.seat} />}
            {s.name}
          </span>
          {goal !== undefined && typeof scores?.[s.seat] === 'number' ? (
            <span
              className="z-seat-score"
              data-goal
              role="img"
              aria-label={`${scores[s.seat]} of ${goal}`}
            >
              {scores[s.seat]}
              <small>/{goal}</small>
            </span>
          ) : (
            scores?.[s.seat] !== undefined && <span className="z-seat-score">{scores[s.seat]}</span>
          )}
          {notes?.[s.seat] != null && <small className="z-seat-note">{notes[s.seat]}</small>}
        </li>
      ))}
    </ul>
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

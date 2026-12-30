import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useId,
  useLayoutEffect,
  useRef,
} from 'react';
import type { Seat } from '../api';
import { useMatch } from '../view/context';

const cx = (base: string, extra?: string) => (extra ? `${base} ${extra}` : base);
const vars = (v: Record<string, string | number | undefined>) => v as CSSProperties;

/** The color of a seat, as a CSS value. */
export const seatColor = (seat: Seat) => `var(--z-seat-${seat % 6})`;

interface Box {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/** The outer column of a game. */
export function Board({ width, className, style, children }: Box & { width?: number }) {
  return (
    <div
      className={cx('z-board', className)}
      style={{ ...vars({ '--z-width': width && `${width}px` }), ...style }}
    >
      {children}
    </div>
  );
}

export function Grid({
  columns,
  gap,
  className,
  style,
  children,
}: Box & { columns: number; gap?: number }) {
  return (
    <div
      className={cx('z-grid', className)}
      style={{
        ...vars({
          '--z-cols': columns,
          '--z-grid-gap': gap === undefined ? undefined : `${gap}px`,
        }),
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** Every seat, with the active one filled. `scores` may hold any short mark. */
export function Seats({ scores }: { scores?: ReactNode[] }) {
  const { seats, turn, result } = useMatch();
  const active = result ? result.winners : turn;
  return (
    <ul className="z-seats">
      {seats.map((s) => (
        <li
          key={s.seat}
          className="z-seat"
          aria-current={active.includes(s.seat)}
          style={vars({ '--z-seat': seatColor(s.seat) })}
        >
          <span className="z-seat-name">{s.name}</span>
          {scores?.[s.seat] !== undefined && <span className="z-seat-score">{scores[s.seat]}</span>}
        </li>
      ))}
    </ul>
  );
}

export function Button({
  primary,
  className,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      type={type}
      className={cx('z-button', className)}
      data-primary={primary || undefined}
      {...rest}
    />
  );
}

interface Piece {
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  className?: string;
}

/** A pressable piece when it has `onClick`, otherwise a plain one. */
function Piece({
  base,
  label,
  onClick,
  selected,
  disabled,
  className,
  children,
  ref,
  ...data
}: Piece & {
  base: string;
  ref?: Ref<any>;
  label?: string;
  children?: ReactNode;
  'data-down'?: boolean;
}) {
  const common = { ref, className: cx(base, className), 'aria-label': label, ...data };
  if (!onClick) {
    return (
      <span role={label ? 'img' : undefined} data-selected={selected || undefined} {...common}>
        {children}
      </span>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={selected} {...common}>
      {children}
    </button>
  );
}

const PIPS = ['', '4', '08', '048', '0268', '02468', '023568'];

/** Marks every other die in the nearest group that holds several, however they are wrapped. */
function alternate(die: HTMLElement | null) {
  for (let group = die?.parentElement; group; group = group.parentElement) {
    const dice = group.querySelectorAll('.z-die');
    if (dice.length > 1) {
      dice.forEach((d, i) => {
        d.toggleAttribute('data-flip', i % 2 === 1);
      });
      return;
    }
  }
  die?.removeAttribute('data-flip');
}

export function Die({ value, ...piece }: Piece & { value: number }) {
  const pips = PIPS[value];
  const ref = useRef<HTMLElement>(null);
  // Runs after every render, since neighbors may have moved.
  useLayoutEffect(() => alternate(ref.current));
  return (
    <Piece ref={ref} base="z-die" label={`Die showing ${value}`} {...piece}>
      {pips ? (
        Array.from({ length: 9 }, (_, i) => (
          <i key={i} data-on={pips.includes(String(i)) || undefined} />
        ))
      ) : (
        <b>{value}</b>
      )}
    </Piece>
  );
}

export function Card({
  faceDown,
  label,
  children,
  ...piece
}: Piece & {
  faceDown?: boolean;
  label?: string;
  children?: ReactNode;
}) {
  return (
    <Piece
      base="z-card"
      label={label ?? (faceDown ? 'Face-down card' : undefined)}
      data-down={faceDown || undefined}
      {...piece}
    >
      {faceDown ? null : children}
    </Piece>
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

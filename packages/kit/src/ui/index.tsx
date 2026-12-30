import { type KeyboardEvent, type ReactNode, useId } from 'react';
import { useMatch } from '../view/context';
import { type Box, cx, seatColor, vars } from './base';

export { Button, Die, seatColor } from './base';
export * from './cards';
export * from './dice';
export * from './grid';
export * from './puzzle';
export * from './table';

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

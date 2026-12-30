import {
  type ButtonHTMLAttributes,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { Outcome, Seat } from '../api';
import { useMatch } from '../view/context';
import { Button, cx, seatColor, vars } from './base';
import { EditQueue } from './edits';
import { useKeys } from './keys';
import { animate, rise, settle, shake, useChange } from './motion';

export { useKeepFocus, useKeys } from './keys';

export interface Edits<V, E> {
  /** The match state with every edit applied, including those still on their way. */
  state: V;
  /** Shows edits at once and sends them. */
  add: (...edits: E[]) => void;
  /** Sends another move after the edits made so far. */
  after: (move: () => Promise<Outcome>) => Promise<Outcome>;
}

/**
 * For games where players type quickly. Edits show at once and travel in
 * batches, one batch at a time. `apply` must match what the rules do with an
 * edit and return a new state. A refused batch drops the edits behind it.
 */
export function useEdits<V, E>(
  apply: (state: V, edit: E) => V,
  send: (edits: E[]) => Promise<Outcome>,
  /** The most edits one move may carry. */
  max = 50,
): Edits<V, E> {
  const { state, seq } = useMatch();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [queue] = useState(() => new EditQueue<E>(send, seq, redraw, max, 300));
  queue.send = send;
  queue.seen(seq);
  return {
    state: queue.pending(seq).reduce(apply, state as V),
    add: (...edits) => queue.add(edits),
    after: (move) => queue.after(move),
  };
}

export interface Key {
  /** What `onKey` receives, named as in a keyboard event. */
  key: string;
  content?: ReactNode;
  label?: string;
  tone?: 'soft' | 'hold' | 'good' | 'bad' | 'used';
  wide?: boolean;
  primary?: boolean;
  disabled?: boolean;
  className?: string;
}

const LETTERS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

function Erase() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z" />
      <path d="m12 9 6 6m0-6-6 6" />
    </svg>
  );
}

function keyOf(k: string | Key): Key {
  const key = typeof k === 'string' ? { key: k } : k;
  if (key.key === 'Backspace') return { content: <Erase />, label: 'Delete', wide: true, ...key };
  if (key.key === 'Enter')
    return { content: 'Enter', label: 'Enter', wide: true, primary: true, ...key };
  const up = key.key.toUpperCase();
  return { content: up, label: up, ...key };
}

/**
 * An on-screen keyboard. Defaults to letters and Backspace. A row is a string
 * of characters or a list of keys.
 */
export function Keypad({
  onKey,
  rows,
  enter,
  describe,
  listen,
  label = 'Keyboard',
  className,
}: {
  onKey: (key: string) => void;
  rows?: readonly (string | readonly (string | Key)[])[];
  /** Adds an Enter key to the default layout. */
  enter?: boolean;
  /** Marks or relabels one key. */
  describe?: (key: string) => Partial<Key> | undefined;
  /** Also hears a hardware keyboard. Leave off beside a `Grid` with a cursor. */
  listen?: boolean;
  label?: string;
  className?: string;
}) {
  const layout: readonly (string | readonly (string | Key)[])[] = rows ?? [
    LETTERS[0],
    LETTERS[1],
    [...(enter ? ['Enter'] : []), ...LETTERS[2], 'Backspace'],
  ];
  const keys = layout.map((row) =>
    [...row].map((k) => {
      const base = keyOf(k);
      return { ...base, ...describe?.(base.key) };
    }),
  );
  useKeys(
    listen
      ? (pressed) => {
          const want = pressed.length === 1 ? pressed.toLowerCase() : pressed;
          const k = keys.flat().find((x) => x.key === want);
          if (!k) return;
          if (!k.disabled) onKey(k.key);
          return true;
        }
      : undefined,
  );
  const width = Math.max(...keys.map((row) => row.reduce((n, k) => n + (k.wide ? 1.5 : 1), 0)));
  return (
    <section
      className={cx('z-keys', className)}
      aria-label={label}
      style={vars({ '--z-keys': width })}
    >
      {keys.map((row, r) => (
        <div key={r}>
          {row.map((k) => (
            <button
              key={k.key}
              type="button"
              className={cx('z-key', k.className)}
              data-tone={k.tone}
              data-wide={k.wide || undefined}
              data-primary={k.primary || undefined}
              disabled={k.disabled}
              aria-label={k.label}
              onClick={(e) => {
                // After a click, a hardware Enter goes to the game instead of this key.
                if (e.detail > 0) e.currentTarget.blur();
                onKey(k.key);
              }}
            >
              {k.content}
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}

/** The one line of guidance under a board. `turn` fills it with a seat's color. */
export function Status({
  error,
  done,
  turn,
  className,
  children,
}: {
  error?: boolean;
  done?: boolean;
  turn?: Seat | null | false;
  className?: string;
  children?: ReactNode;
}) {
  const lit = typeof turn === 'number' && !error;
  const ref = useRef<HTMLSpanElement>(null);
  const text = typeof children === 'string' ? children : '';
  const state = error ? `e${text}` : done ? 'done' : lit ? `t${turn}` : '';
  useChange(state, (_, wait) => {
    const el = ref.current;
    if (!el || !state) return;
    settle(el);
    if (error) shake(el);
    else if (done) rise(el, wait);
    else
      animate(
        el,
        [
          { scale: '0.92', opacity: 0.4 },
          { scale: '1', opacity: 1 },
        ],
        220,
      );
  });
  return (
    <p
      className={cx('z-status', className)}
      role="status"
      data-error={error || undefined}
      data-done={done || undefined}
      data-turn={lit || undefined}
      style={lit ? vars({ '--z-seat': seatColor(turn) }) : undefined}
    >
      <span ref={ref}>{children}</span>
    </p>
  );
}

const HelpContext = createContext<((use: () => void, focus: boolean) => void) | null>(null);

/**
 * The guidance line and the row of buttons under a board. Buttons go away
 * when the match ends. Pass the `hints` used so far when the game ranks with
 * `FASTEST_SOLVE`, and `HintButton` asks before the first hint of a daily match.
 */
export function Controls({
  status,
  error,
  hints,
  className,
  children,
}: {
  status?: ReactNode;
  /** Shown in place of `status`. */
  error?: string | null;
  hints?: number;
  className?: string;
  children?: ReactNode;
}) {
  const match = useMatch();
  const [asking, setAsking] = useState<{ use: () => void; focus: boolean } | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const over = !!match.result;
  const guarded = hints === 0 && !!match.daily && !over;
  const ask = guarded ? asking : null;

  useEffect(() => {
    if (ask?.focus) row.current?.querySelector('button')?.focus();
  }, [ask]);

  const help = (use: () => void, focus: boolean) => (guarded ? setAsking({ use, focus }) : use());
  const line = ask ? "A hint takes this solve off today's leaderboard." : (error ?? status);
  return (
    <div className={cx('z-controls', className)}>
      {line ? <Status error={!ask && !!error}>{line}</Status> : null}
      {!over && (ask || children) && (
        <div className="z-actions" ref={row}>
          {ask ? (
            <>
              <Button onClick={() => setAsking(null)}>Cancel</Button>
              <Button
                primary
                onClick={() => {
                  setAsking(null);
                  ask.use();
                }}
              >
                Use hint
              </Button>
            </>
          ) : (
            <HelpContext.Provider value={help}>{children}</HelpContext.Provider>
          )}
        </div>
      )}
    </div>
  );
}

/** A button inside `Controls` that spends a hint. */
export function HintButton({
  onClick,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { onClick: () => void }) {
  const help = useContext(HelpContext);
  return <Button {...rest} onClick={(e) => (help ? help(onClick, e.detail === 0) : onClick())} />;
}

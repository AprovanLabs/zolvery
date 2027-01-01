import {
  type ButtonHTMLAttributes,
  Children,
  cloneElement,
  createContext,
  Fragment,
  isValidElement,
  type ReactNode,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { Outcome, Seat } from '../api';
import { useMatch } from '../view/context';
import { sound } from '../view/sound';
import type { Coaching } from './abilities';
import { AutoSwitch } from './autoplay';
import { Button, cx, seatColor, vars } from './base';
import type { Beats } from './beat';
import { EditQueue } from './edits';
import { useKeys } from './keys';
import { animate, rise, settle, shake, useChange } from './motion';
import { useSpared } from './named';
import { useSteady } from './steady';
import { useLine, useStanding, useWhose, WhoseWords, whoseMarks } from './turn';

export { useKeepFocus, useKeys, useTouch } from './keys';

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
              data-key={k.key}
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

const MARKS = {
  good: 'm5 12.5 4.5 4.5L19 7.5',
  bad: 'M12 7v6.5M12 17.5v.01',
  hold: 'M12 7v6.5M12 17.5v.01',
  tip: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
};

/**
 * The one line of guidance under a board. `turn` fills it with a seat's
 * color. It keeps its height when the words wrap. Where `Seats` shows whose
 * turn it is, "Ada is playing…" reads "Waiting…", and a name said twice in a
 * row is said once. Inside a chat it also says whose turn it is.
 */
export function Status({
  error,
  done,
  turn: whose,
  tone: given,
  beat,
  coach,
  className,
  children: words,
}: {
  error?: boolean;
  done?: boolean;
  /** Marks news: `good` or `bad` for an outcome, `hold` for a question. */
  tone?: 'good' | 'bad' | 'hold';
  turn?: Seat | null | false;
  /** From `useBeat`. Takes the line's place while a move is told. */
  beat?: Beats;
  /** From `useCoach`. Its tip takes the line's place until learned or put away. */
  coach?: Coaching;
  className?: string;
  children?: ReactNode;
}) {
  const told = error || done ? null : (beat?.now ?? null);
  const tip = error || done || told || !coach?.id ? null : coach;
  const children = useSpared(
    told ? [told.text, told.detail].filter(Boolean).join(' ') : tip ? tip.text : words,
    !error && !tip,
  );
  const tone = told ? told.tone : given;
  const turn = told ? (told.by ?? null) : whose;
  const box = useRef<HTMLParagraphElement>(null);
  useSteady(box, !done, 72);
  useLine();
  const folded = useWhose(words, !error && !done && !told && !tip && !given);
  const lit = !folded && typeof turn === 'number' && !error && !tip;
  const ref = useRef<HTMLSpanElement>(null);
  const text = typeof children === 'string' ? children : '';
  const mark = error || done || tip ? undefined : tone;
  const state = error
    ? `e${text}`
    : done
      ? 'done'
      : tip
        ? `c${tip.id}`
        : mark
          ? `${mark}${text}`
          : folded
            ? `w${folded.mine}`
            : lit
              ? `t${turn}${told ? `:${told.id}` : ''}`
              : told
                ? `b${told.id}`
                : '';
  const hear = (wait: number) => {
    if (error) sound('nope');
    else if (!told && (mark === 'good' || mark === 'bad')) sound(mark, { delay: wait });
  };
  useChange(
    state,
    (_, wait) => {
      const el = ref.current;
      if (!el || !state) return;
      settle(el);
      if (error) shake(el);
      else if (done) rise(el, wait);
      else if (mark || told || tip || folded) rise(el, 0, 4);
      else
        animate(
          el,
          [
            { scale: '0.92', opacity: 0.4 },
            { scale: '1', opacity: 1 },
          ],
          220,
        );
    },
    (_, wait) => hear(wait),
  );
  return (
    <p
      ref={box}
      data-beat={told ? (told.tone ?? 'plain') : undefined}
      className={cx('z-status', className)}
      role="status"
      data-error={error || undefined}
      data-done={done || undefined}
      data-tone={mark}
      data-tip={tip ? true : undefined}
      data-turn={lit || undefined}
      style={lit ? vars({ '--z-seat': seatColor(turn) }) : undefined}
      {...(folded && whoseMarks(folded))}
    >
      <span ref={ref}>
        {mark && <Icon d={MARKS[mark]} />}
        {tip && <Icon d={MARKS.tip} />}
        {folded ? <WhoseWords {...folded} /> : children}
        {tip && (
          <button type="button" aria-label="Got it" onClick={() => tip.learn()}>
            <Icon d="M6 6l12 12M18 6 6 18" />
          </button>
        )}
      </span>
    </p>
  );
}

const HelpContext = createContext<((use: () => void, focus: boolean, from: string) => void) | null>(
  null,
);

/** The tools a puzzle offers. Each has its own icon, label, and weight. */
export type Tool = 'undo' | 'notes' | 'skip' | 'clear' | 'reset' | 'check' | 'hint' | 'reveal';

type Weight = 'edit' | 'drop' | 'help' | 'lead';
const TOOLS: Record<Tool, { label: string; weight: Weight; icon: string }> = {
  undo: {
    label: 'Undo',
    weight: 'edit',
    icon: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  },
  notes: {
    label: 'Notes',
    weight: 'edit',
    icon: 'M16.5 3.8a2.4 2.4 0 0 1 3.4 3.4L8 19.1 3.5 20.5 4.9 16zM14.5 5.8l3.4 3.4',
  },
  skip: { label: 'Skip', weight: 'edit', icon: 'M6 5.5 15.5 12 6 18.5zM19 5.5v13' },
  clear: {
    label: 'Clear',
    weight: 'drop',
    icon: 'M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 12.5h9.2L17.5 7M10.3 11v5M13.7 11v5',
  },
  reset: {
    label: 'Start over',
    weight: 'drop',
    icon: 'M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5',
  },
  check: { label: 'Check', weight: 'help', icon: 'm5 12.5 4.5 4.5L19 7.5' },
  hint: {
    label: 'Hint',
    weight: 'lead',
    icon: 'M9 17.5h6M10 21h4M9 17.5v-1.8c0-1-.6-1.7-1.3-2.4a6 6 0 1 1 8.6 0c-.7.7-1.3 1.4-1.3 2.4v1.8z',
  },
  reveal: {
    label: 'Reveal',
    weight: 'lead',
    icon: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z',
  },
};

function Icon({ d }: { d: string }) {
  return (
    <svg className="z-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

type ToolProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Picks the icon and weight. Without one the button is a plain tool. */
  tool?: Tool;
};

/**
 * A light button for a puzzle's tools, such as `<ToolButton tool="undo" />`.
 * `Controls` arranges them: editing on the left, help on the right, and
 * clearing kept quiet. Children replace the usual label. `aria-pressed`
 * makes it a switch, as for notes.
 */
export function ToolButton({ tool, className, children, type = 'button', ...rest }: ToolProps) {
  const t = tool && Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : undefined;
  return (
    <button
      type={type}
      className={cx('z-tool', className)}
      data-tool={t && tool}
      data-weight={t?.weight ?? 'edit'}
      {...rest}
    >
      {t && <Icon d={t.icon} />}
      <span>{children ?? t?.label}</span>
    </button>
  );
}

const toolOfHint = (tool: Tool | undefined, children: ReactNode): Tool => {
  if (tool) return tool;
  const said = typeof children === 'string' ? children.toLowerCase() : '';
  return /\bcheck\b/.test(said)
    ? 'check'
    : /\b(reveal|show answer)\b/.test(said)
      ? 'reveal'
      : 'hint';
};

/** A button inside `Controls` that spends a hint. */
export function HintButton({
  onClick,
  tool,
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  onClick: () => void;
  /** Defaults to `hint`, or to `check` or `reveal` when the label says so. */
  tool?: Tool;
}) {
  const help = useContext(HelpContext);
  const kind = toolOfHint(tool, children);
  return (
    <ToolButton
      {...rest}
      tool={kind}
      onClick={(e) => (help ? help(onClick, e.detail === 0, kind) : onClick())}
    >
      {children}
    </ToolButton>
  );
}

/** Children with fragments opened up. */
function flatten(children: ReactNode, at = ''): ReactNode[] {
  return Children.toArray(children).flatMap((c, i) => {
    if (!isValidElement<{ children?: ReactNode }>(c)) return [c];
    const key = `${at}/${c.key ?? i}`;
    return c.type === Fragment ? flatten(c.props.children, key) : [cloneElement(c, { key })];
  });
}

type Slot = 'edit' | 'drop' | 'help' | 'switch';
function slotOf(c: ReactNode): Slot {
  if (!isValidElement<ToolProps & { primary?: boolean }>(c)) return 'edit';
  if (c.type === AutoSwitch) return 'switch';
  const { tool, children, primary } = c.props;
  if (primary) return 'help';
  const kind =
    c.type === HintButton ? toolOfHint(tool, children) : c.type === ToolButton ? tool : undefined;
  const w = kind && Object.hasOwn(TOOLS, kind) ? TOOLS[kind].weight : undefined;
  return w === 'drop' ? 'drop' : w === 'help' || w === 'lead' ? 'help' : 'edit';
}

const isTool = (c: ReactNode) =>
  isValidElement(c) && (c.type === ToolButton || c.type === HintButton || c.type === AutoSwitch);

const NAMED: Record<string, Tool> = {
  undo: 'undo',
  notes: 'notes',
  skip: 'skip',
  clear: 'clear',
  'clear all': 'clear',
  reset: 'reset',
  restart: 'reset',
  'start over': 'reset',
  check: 'check',
};

/** Draws a plain `Button` named after a tool as that tool. */
function asTool(c: ReactNode): ReactNode {
  if (!isValidElement<ToolProps & { primary?: boolean }>(c) || c.type !== Button) return c;
  const { primary, ...rest } = c.props;
  const said = typeof rest.children === 'string' ? rest.children.trim().toLowerCase() : '';
  if (primary || !Object.hasOwn(NAMED, said)) return c;
  return <ToolButton key={c.key} {...rest} tool={NAMED[said]} />;
}

/**
 * The guidance line and the row of buttons under a board. Buttons go away
 * when the match ends. Pass the `hints` used so far when the game ranks with
 * `FASTEST_SOLVE`, and `HintButton` asks before the first hint of a daily match.
 * In one-player games, or given `hints`, `ToolButton`s, or `HintButton`s, it
 * becomes a puzzle toolbar. There a plain `Button` named after a tool, such
 * as Undo, looks like that tool, and an `AutoSwitch` sits quietly beneath.
 * It keeps its height between turns, so leave it in place while others play
 * and put only the buttons behind a condition.
 */
export function Controls({
  status,
  tone,
  error,
  hints,
  beat,
  height,
  toolbar,
  className,
  children,
}: {
  status?: ReactNode;
  /** Room to keep from the start of a match, in pixels or as a CSS length, so that buttons arriving later move nothing. */
  height?: number | string;
  /** From `useBeat`. Takes the place of `status` while a move is told. */
  beat?: Beats;
  /** Marks `status` as news: `good` or `bad` after a check, `hold` for a question. */
  tone?: 'good' | 'bad' | 'hold';
  /** Shown in place of `status`. */
  error?: string | null;
  hints?: number;
  /** `false` keeps the usual buttons in a one-player game that is no puzzle, such as a solo strategy game. */
  toolbar?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const match = useMatch();
  const [asking, setAsking] = useState<{ use: () => void; focus: boolean; from: string } | null>(
    null,
  );
  const row = useRef<HTMLDivElement>(null);
  const back = useRef<string | null>(null);
  const over = !!match.result;
  const guarded = hints === 0 && !!match.daily && !over;
  const ask = guarded ? asking : null;

  useEffect(() => {
    if (ask?.focus) row.current?.querySelector('button')?.focus();
    else if (!ask && back.current) {
      row.current?.querySelector<HTMLElement>(`[data-tool="${back.current}"]`)?.focus();
      back.current = null;
    }
  }, [ask]);

  const help = (use: () => void, focus: boolean, from: string) =>
    guarded ? setAsking({ use, focus, from }) : use();
  const standing = useStanding();
  const line = ask ? "A hint takes this solve off today's leaderboard." : (error ?? status);
  const given = flatten(children);
  const tools =
    !!ask || (toolbar ?? (hints !== undefined || match.seats.length === 1 || given.some(isTool)));
  const box = useRef<HTMLDivElement>(null);
  useSteady(box, true, 130);
  const room = {
    ref: box,
    'data-room': (height && !over) || undefined,
    style: height
      ? vars({ '--z-steady': typeof height === 'number' ? `${height}px` : height })
      : undefined,
  };
  const cancel = () => {
    if (ask?.focus) back.current = ask.from;
    setAsking(null);
  };
  const confirm = () => {
    if (!ask) return;
    if (ask.focus) back.current = ask.from;
    setAsking(null);
    ask.use();
  };

  if (!tools) {
    return (
      <div {...room} className={cx('z-controls', className)}>
        {line || beat?.now || (standing && status !== undefined) ? (
          <Status error={!!error} tone={tone} beat={beat}>
            {line}
          </Status>
        ) : null}
        {!over && children && (
          <div className="z-actions" ref={row}>
            <HelpContext.Provider value={help}>{children}</HelpContext.Provider>
          </div>
        )}
      </div>
    );
  }

  const all = given.map(asTool);
  const of = (s: Slot) => all.filter((c) => slotOf(c) === s);
  const [edit, drop, aid, switches] = [of('edit'), of('drop'), of('help'), of('switch')];
  const below = switches.length > 0;
  const left = below ? edit : [...edit, ...drop];
  const count = left.length + aid.length;
  return (
    <div {...room} className={cx('z-controls z-tools', className)}>
      {line ? (
        <Status error={!ask && !!error} tone={ask ? 'hold' : tone}>
          {line}
        </Status>
      ) : null}
      {!over && (ask || all.length > 0) && (
        <HelpContext.Provider value={help}>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
          <div
            className="z-toolbar"
            ref={row}
            role="group"
            aria-label="Puzzle tools"
            onKeyDown={(e) => {
              if (ask && e.key === 'Escape') {
                e.preventDefault();
                cancel();
              }
            }}
          >
            {ask ? (
              <div className="z-tool-row" data-ask>
                <ToolButton onClick={cancel}>Cancel</ToolButton>
                <ToolButton tool="hint" data-weight="lead" onClick={confirm}>
                  Use hint
                </ToolButton>
              </div>
            ) : (
              count > 0 && (
                <div
                  className="z-tool-row"
                  data-split={(left.length > 0 && aid.length > 0) || undefined}
                  data-many={count > 3 || undefined}
                >
                  {left.length > 0 && <div className="z-tool-set">{left}</div>}
                  {aid.length > 0 && <div className="z-tool-set">{aid}</div>}
                </div>
              )
            )}
            {below && (
              <div className="z-tool-foot">
                <div className="z-tool-set">{switches}</div>
                {drop.length > 0 && <div className="z-tool-set">{drop}</div>}
              </div>
            )}
          </div>
        </HelpContext.Provider>
      )}
    </div>
  );
}

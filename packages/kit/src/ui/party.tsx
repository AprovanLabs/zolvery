// Pieces for party games played in person on one shared device.
import {
  type JSX,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Outcome, Seat } from '../api';
import { withCommas } from '../play/geo';
import { leaders } from '../play/pad';
import {
  countMarks,
  countOf,
  LONGEST_NAME,
  MIXED_DECK,
  type PartyKind,
  type PartyRoster,
  type PartyTurn,
  type PromptBank,
  type PromptShelf,
  type RosterChoice,
  type RosterLimits,
  rosterLimits,
  sideName,
  type TurnMark,
  type TurnPlan,
  turnMarks,
} from '../play/party';
import { seatOrder } from '../play/roles';
import { attended } from '../view/prefer';
import { useRoom } from '../view/room';
import { useAwake, useTilt } from '../view/tilt';
import { Button, cx, seatColor, vars } from './base';
import { type Cover, Private, useCover } from './council';
import { useCue, wakeCues } from './cues';
import { Figure, type FigureName } from './figure';
import { Choice } from './frame';
import { useKeepFocus, useKeys } from './keys';
import { Meter, Row, Scorecard, type ScoreRow, Tile } from './pieces';

const figureOf = (d: PromptShelf | undefined) => (d?.figure || 'question') as FigureName;

/** `1:05`. */
export const clockText = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Text set as large as its box allows. Give the box around it a height. */
export function BigText({
  text,
  most = 140,
  className,
}: {
  text: string;
  /** Largest size in pixels. */
  most?: number;
  className?: string;
}): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const word = el.firstElementChild as HTMLElement;
    const fit = () => {
      let low = 14;
      let high = Math.max(low, Math.min(most, el.clientHeight * 0.55, el.clientWidth * 0.3));
      for (let i = 0; i < 9; i++) {
        const mid = (low + high) / 2;
        word.style.fontSize = `${mid}px`;
        if (word.scrollWidth <= el.clientWidth && word.offsetHeight <= el.clientHeight) low = mid;
        else high = mid;
      }
      word.style.fontSize = `${Math.floor(low)}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    void document.fonts?.ready.then(fit);
    return () => watch.disconnect();
  }, [text, most]);
  return (
    <div className={cx('z-bigtext', className)}>
      <div ref={box}>
        <b key={text} className="z-rise">
          {text}
        </b>
      </div>
    </div>
  );
}

// Clocks

export interface CountdownClock {
  /** Seconds left in the get-ready count, then 0. */
  count: number;
  /** Whole seconds left. */
  left: number;
  /** Whole seconds gone. */
  gone: number;
  total: number;
  running: boolean;
  over: boolean;
  start(): void;
  pause(): void;
  reset(): void;
}

export interface CountdownOptions {
  /** Seconds of get-ready count before the clock runs. */
  ready?: number;
  /** Starts at once. Defaults to true. */
  auto?: boolean;
  /** A new value starts over. */
  id?: string | number;
  /** Plays no sounds. */
  quiet?: boolean;
  /** Ticks all the way, where otherwise only the last seconds tick. */
  ticks?: boolean;
  onEnd?: () => void;
}

/** A clock in the view, with an optional get-ready count. It keeps the screen awake while it runs. */
export function useCountdown(
  seconds: number,
  { ready = 0, auto = true, id = '', quiet, ticks, onEnd }: CountdownOptions = {},
): CountdownClock {
  const cue = useCue();
  const whole = (ready + seconds) * 1000;
  const fresh = () => ({
    id,
    spent: 0,
    since: auto && attended() ? Date.now() : (null as number | null),
  });
  const held = useRef(fresh());
  if (held.current.id !== id) held.current = fresh();
  const [, redraw] = useState(0);
  const bump = () => redraw((n) => n + 1);
  const h = held.current;
  const spent = h.spent + (h.since === null ? 0 : Date.now() - h.since);
  const over = spent >= whole;
  const running = h.since !== null && !over;
  const count = Math.max(0, Math.ceil((ready * 1000 - spent) / 1000));
  const left = Math.min(seconds, Math.max(0, Math.ceil((whole - spent) / 1000)));

  useAwake(running);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => redraw((n) => n + 1), 100);
    return () => clearInterval(t);
  }, [running]);

  const end = useRef(onEnd);
  end.current = onEnd;
  const heard = useRef({ id, count: -1, left, over: false });
  useEffect(() => {
    const was = heard.current.id === id ? heard.current : { id, count: -1, left, over: false };
    heard.current = { id, count, left, over };
    if (over) {
      if (!was.over) {
        if (!quiet) cue('end');
        end.current?.();
      }
      return;
    }
    if (quiet || !running) return;
    if (count > 0 && count !== was.count) cue('count');
    else if (count === 0 && was.count > 0) cue('go');
    else if (left !== was.left && (ticks || left <= 5)) cue('tick');
  });

  return {
    count,
    left,
    gone: seconds - left,
    total: seconds,
    running,
    over,
    start() {
      wakeCues();
      if (h.since === null) h.since = Date.now();
      bump();
    },
    pause() {
      if (h.since !== null) h.spent += Date.now() - h.since;
      h.since = null;
      bump();
    },
    reset() {
      held.current = fresh();
      heard.current = { id, count: -1, left: seconds, over: false };
      bump();
    },
  };
}

/**
 * The clock every timed party game shows: the time left and a line that
 * shrinks with it. Pass `clock` from `useCountdown` to drive
 * it yourself, or `seconds` for one with start and pause, as for a discussion.
 * Children sit across from the time.
 */
export function Countdown({
  seconds = 60,
  clock,
  auto = false,
  label = 'Time left',
  controls,
  onEnd,
  middle,
  children,
  className,
}: {
  seconds?: number;
  clock?: CountdownClock;
  /** Starts at once. */
  auto?: boolean;
  label?: string;
  /** Shows start and pause. On unless `clock` is given. */
  controls?: boolean;
  onEnd?: () => void;
  /** A short line centered between the time and the children, as on a wide screen. */
  middle?: ReactNode;
  children?: ReactNode;
  className?: string;
}): JSX.Element {
  const own = useCountdown(seconds, { auto: auto && !clock, onEnd });
  const c = clock ?? own;
  const idle = !c.running && !c.over && c.gone === 0;
  const low = c.running && c.count === 0 && c.left <= 10;
  const steered = controls ?? !clock;
  return (
    <div className={cx('z-countdown', className)} data-low={low || undefined}>
      <div className="z-countdown-bar" data-middle={middle ? true : undefined}>
        <span className="z-countdown-time" role="timer" aria-label={label}>
          <Figure name="clock" />
          {steered && c.over ? "Time's up" : clockText(c.left)}
        </span>
        {middle && <div className="z-countdown-middle">{middle}</div>}
        {(children || steered) && (
          <div className="z-countdown-side">
            {children}
            {steered && (
              <Button onClick={c.over ? c.reset : c.running ? c.pause : c.start}>
                {c.over ? 'Reset' : c.running ? 'Pause' : idle ? 'Start timer' : 'Resume'}
              </Button>
            )}
          </div>
        )}
      </div>
      <Meter
        label="Seconds left"
        value={c.left}
        max={c.total}
        bar
        hideLabel
        tone={low ? 'bad' : undefined}
      />
    </div>
  );
}

// Hiding a secret for a moment

const Eye = ({ shut }: { shut: boolean }) => (
  <svg className="z-eye" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M1.8 10c4.2-6.6 12.2-6.6 16.4 0-4.2 6.6-12.2 6.6-16.4 0z" />
    <circle cx="10" cy="10" r="2.6" />
    {shut && <path d="M3.5 3.5l13 13" />}
  </svg>
);

/**
 * Hides a secret prompt for a moment, as when setting the phone down, and
 * shows it again with one more press. The round and its clock carry on. Give
 * the same `cover` from `useCover` to `<Covered>`. The H key presses it.
 */
export function HideButton({
  cover,
  show = 'Show',
  shortcut = true,
  disabled,
  className,
}: {
  cover: Cover;
  /** The label while hidden. */
  show?: string;
  /** Whether H presses it. Turn off where typing anywhere fills a text box. */
  shortcut?: boolean;
  disabled?: boolean;
  className?: string;
}): JSX.Element {
  useKeys(
    shortcut && !disabled
      ? (k, e) => {
          if (k !== 'h' && k !== 'H') return;
          if (!e.repeat) cover.toggle();
          return true;
        }
      : undefined,
  );
  return (
    <button
      type="button"
      className={cx('z-hide', className)}
      disabled={disabled}
      onClick={cover.toggle}
    >
      <Eye shut={cover.open} />
      <span className="z-hide-label" data-other={cover.open ? show : 'Hide'}>
        <span>{cover.open ? 'Hide' : show}</span>
      </span>
    </button>
  );
}

/**
 * Holds a secret that `<HideButton>` hides. While covered the content keeps
 * its place and state out of sight, and a press on the cover shows it again.
 * Without a `cover` the content shows. Wrap bare text in an element.
 */
export function Covered({
  cover,
  note,
  className,
  children,
  ...rest
}: {
  cover?: Cover | false;
  /** A line on the cover, such as that the clock is still running. */
  note?: string;
  className?: string;
  children?: ReactNode;
  'aria-live'?: 'polite';
}): JSX.Element {
  const shut = !!cover && !cover.open;
  return (
    <div className={cx('z-covered', className)} data-covered={shut || undefined} {...rest}>
      {children}
      {shut && (
        // The Hide button beside it serves keyboards and screen readers.
        <div className="z-cover" aria-hidden="true" onClick={cover.show}>
          <div>
            <Figure name="lock" />
            <strong>Hidden</strong>
            <span>{note ? `${note} Tap to show.` : 'Tap to show.'}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// Private handoff

/** What a handoff's content may use. */
export interface Peek {
  /** The player looking. */
  who: Seat;
  name: string;
  /** Hides the content and moves on. */
  done(): void;
}

/** What everyone sees in a `Handoff`'s frame once the secret is put away. */
interface Shared {
  /** A line above the content, where the private label was. */
  label?: ReactNode;
  content: ReactNode;
  /** Buttons below the frame. */
  actions?: ReactNode;
}

/**
 * Hands the device to one player: "Pass to Sam", a press to peek, and a press
 * to hide. With `names` and no `who`, it walks around the table. Give `id` a
 * new value for each turn. Content shows only while open, and a Hide button
 * covers it for a moment without moving on.
 */
export function Handoff({
  to,
  names,
  who,
  order,
  id = '',
  title,
  detail,
  peek = 'Show me',
  done,
  actions,
  ready = true,
  hold,
  again,
  height = 280,
  onDone,
  after,
  shared,
  children,
  className,
}: {
  /** The name of the one player to hand to. */
  to?: string;
  /** Every player's name. */
  names?: readonly string[];
  /** The one player in `names` to hand to. Leave out to go around the table. */
  who?: Seat;
  /** The order to go around in. */
  order?: readonly Seat[];
  id?: string | number;
  /** Replaces "Pass to Sam". */
  title?: ReactNode;
  /** A line under the title while covered. */
  detail?: ReactNode;
  /** The label of the button that shows. */
  peek?: string;
  /** The label of the button that hides. `false` leaves hiding to the content. */
  done?: string | false;
  /** Buttons below the frame while open, in place of `done`. They stay while the content is covered. */
  actions?: (peek: Peek) => ReactNode;
  /** Whether the player may finish. */
  ready?: boolean;
  /** Shows the content only while held. A press of Enter toggles it. */
  hold?: boolean;
  /** After hiding, offers another look. */
  again?: boolean;
  /** Least height of the panel in pixels. */
  height?: number;
  /** Called once everyone has looked and hidden. */
  onDone?: () => void;
  /** Shown in its place once finished. */
  after?: ReactNode;
  /**
   * Shows this to everyone in the same frame, so a board seen privately and
   * then by the whole group keeps its place. `label` goes above `content` and
   * `actions` below the frame. Derive it from state.
   */
  shared?: Shared | false | null;
  children: ReactNode | ((peek: Peek) => ReactNode);
  className?: string;
}): JSX.Element {
  const line = who !== undefined ? [who] : names ? (order ?? seatOrder(names.length)) : [0];
  const [at, setAt] = useState({ id, step: 0, seen: false });
  const step = at.id === id ? at.step : 0;
  const seen = at.id === id && at.seen;
  const key = `${id}:${step}`;
  const cover = useCover(false, key);
  const veil = useCover(true, key);
  const finished = step >= line.length;
  const seat = line[Math.min(step, line.length - 1)];
  const name = to ?? names?.[seat] ?? '';
  const last = step >= line.length - 1;
  const pressed = useRef(0);
  useKeepFocus(`${key}:${finished}:${!!shared}:${!!actions && cover.open}`);

  if (shared)
    return (
      <div className={cx('z-handoff', className)} data-shared>
        <div className="z-handoff-stage" style={vars({ '--z-handoff': `${height}px` })}>
          <div className="z-private">
            <div className="z-private-head">
              <span>{shared.label}</span>
            </div>
            <div className="z-handoff-body">{shared.content}</div>
          </div>
        </div>
        <Row className="z-party-actions">{shared.actions}</Row>
      </div>
    );

  const finish = () => {
    cover.hide();
    setAt({ id, step: step + 1, seen: false });
    pressed.current = Date.now();
    if (last) onDone?.();
  };
  // A double press must not open the next player's secret.
  const open = () => {
    if (Date.now() - pressed.current < 350) return;
    cover.show();
    setAt({ id, step, seen: true });
  };
  const look = () => {
    setAt({ id, step: 0, seen: false });
    pressed.current = 0;
  };

  if (finished)
    return (
      <div className={cx('z-handoff', className)} data-done>
        {after}
        {again && line.length === 1 && (
          <Button className="z-handoff-again" onClick={look}>
            Look again
          </Button>
        )}
      </div>
    );

  const looking = { who: seat, name, done: finish };
  const body = typeof children === 'function' ? children(looking) : children;
  const label = done ?? (last ? 'Hide and continue' : 'Hide and pass');
  const holding = hold
    ? {
        onPointerDown: (e: { currentTarget: HTMLElement; pointerId: number }) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          open();
        },
        onPointerUp: cover.hide,
        onPointerCancel: cover.hide,
        onLostPointerCapture: cover.hide,
        onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(),
        onKeyDown: (e: KeyboardEvent) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (e.repeat) return;
          if (cover.open) cover.hide();
          else open();
        },
      }
    : { onClick: open };

  return (
    <div className={cx('z-handoff', className)} data-open={cover.open || undefined}>
      <div className="z-handoff-stage" style={vars({ '--z-handoff': `${height}px` })}>
        {cover.open ? (
          <Private
            label={name ? `Only ${name} sees this` : 'Only you see this'}
            aside={!hold && <HideButton cover={veil} />}
          >
            <Covered cover={veil} className="z-handoff-body z-rise">
              {body}
            </Covered>
          </Private>
        ) : (
          <div className="z-handoff-cover">
            {line.length > 1 && (
              <small>
                {step + 1} of {line.length}
              </small>
            )}
            <Figure name="lock" size={56} />
            <h2>{title ?? (name ? `Pass to ${name}` : 'Take the device')}</h2>
            <p>{detail ?? 'Make sure nobody else can see the screen.'}</p>
          </div>
        )}
      </div>
      <Row className="z-party-actions">
        {hold ? (
          <>
            <Button primary={!seen} className="z-handoff-hold" {...holding}>
              {peek === 'Show me' ? 'Hold to look' : peek}
            </Button>
            {done !== false && (
              <Button primary={seen} disabled={!seen || !ready} onClick={finish}>
                {done ?? (last ? 'Continue' : 'Pass on')}
              </Button>
            )}
          </>
        ) : cover.open ? (
          actions ? (
            actions(looking)
          ) : (
            done !== false && (
              <Button primary disabled={!ready} onClick={finish}>
                {label}
              </Button>
            )
          )
        ) : (
          <Button key={actions ? 'peek' : undefined} primary {...holding}>
            {peek}
          </Button>
        )}
      </Row>
    </div>
  );
}

// Setup

/** A number between minus and plus buttons. */
export function Stepper({
  value,
  min,
  max,
  onChange,
  noun = 'player',
  text,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  noun?: string;
  /** Replaces "3 players". */
  text?: string;
}): JSX.Element {
  return (
    <div className="z-stepper">
      <Button
        aria-label={`Fewer ${noun}s`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </Button>
      <output aria-live="polite">{text ?? countOf(value, noun)}</output>
      <Button
        aria-label={`More ${noun}s`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </Button>
    </div>
  );
}

/** Labeled choices in two columns. Put `<PartyChoice>` and `<RosterSetup>` inside. */
export function PartyOptions({ children }: { children: ReactNode }): JSX.Element {
  return <div className="z-party-choices">{children}</div>;
}

/** One labeled choice inside `<PartyOptions>`. */
export function PartyChoice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (T | { value: T; label: ReactNode })[];
  value: T;
  onChange: (value: T) => void;
}): JSX.Element {
  return (
    <>
      <span>{label}</span>
      <Choice label={label} options={options} value={value} onChange={onChange} />
    </>
  );
}

const KIND_NAMES: Record<PartyKind, string> = {
  players: 'Players',
  teams: 'Teams',
  together: 'Together',
};

/**
 * Chooses who plays: the kind of scoring, how many, and optional names. Send
 * `value` in a move and read it with `readRoster(value, limits)`.
 */
export function RosterSetup({
  value,
  onChange,
  limits,
  names = 'folded',
  kindNames,
}: {
  value: RosterChoice;
  onChange: (value: RosterChoice) => void;
  /** The same limits `readRoster` gets. */
  limits?: RosterLimits;
  /** Whether name fields start folded away, show at once, or are left out. */
  names?: 'folded' | 'open' | 'none';
  kindNames?: Partial<Record<PartyKind, string>>;
}): JSX.Element {
  const l = rosterLimits(limits);
  const [unfolded, setUnfolded] = useState(names === 'open');
  const low = (k: PartyKind) => (k === 'together' ? l.least : l.min);
  const noun = value.kind === 'teams' ? 'team' : 'player';
  const put = (kind: PartyKind, count: number, list = value.names) => {
    const n = Math.max(low(kind), Math.min(l.max, count));
    onChange({ kind, count: n, ...(list && { names: list.slice(0, n) }) });
  };
  const rename = (i: number, text: string) => {
    const list = Array.from({ length: value.count }, (_, k) => value.names?.[k] ?? '');
    list[i] = text;
    put(value.kind, value.count, list);
  };
  const rows = (
    <>
      {l.kinds.length > 1 && (
        <PartyChoice
          label="Scoring"
          value={value.kind}
          options={l.kinds.map((k) => ({ value: k, label: kindNames?.[k] ?? KIND_NAMES[k] }))}
          onChange={(k) =>
            put(
              k,
              low(k) === 1 ? 1 : low(value.kind) === 1 && value.count === 1 ? l.min : value.count,
              (k === 'teams') === (value.kind === 'teams') ? value.names : undefined,
            )
          }
        />
      )}
      {low(value.kind) < l.max && low(value.kind) > 1 && (
        <>
          <span>{noun === 'team' ? 'Teams' : 'Players'}</span>
          <Stepper
            value={value.count}
            min={low(value.kind)}
            max={l.max}
            noun={noun}
            onChange={(n) => put(value.kind, n)}
          />
        </>
      )}
      {names !== 'none' && value.count > 1 && (
        <div className="z-roster-names">
          {unfolded ? (
            Array.from({ length: value.count }, (_, i) => (
              <input
                key={i}
                aria-label={`Name of ${sideName(value.kind, i)}`}
                placeholder={sideName(value.kind, i)}
                maxLength={LONGEST_NAME}
                autoComplete="off"
                value={value.names?.[i] ?? ''}
                style={value.kind === 'teams' ? vars({ '--z-seat': seatColor(i) }) : undefined}
                data-team={value.kind === 'teams' || undefined}
                onChange={(e) => rename(i, e.target.value)}
              />
            ))
          ) : (
            <button type="button" onClick={() => setUnfolded(true)}>
              Add names
            </button>
          )}
        </div>
      )}
    </>
  );
  return <div className="z-roster-setup">{rows}</div>;
}

/**
 * Tiles for a bank's decks. Decks with fewer than `fewest` unseen prompts are
 * used up. `where` counts only the prompts it accepts.
 */
export function DeckPicker({
  bank,
  seen,
  where,
  fewest = 1,
  mix = bank.decks.length > 1,
  noun = 'prompt',
  disabled,
  onPick,
}: {
  bank: PromptBank;
  seen?: ReadonlySet<number> | readonly number[];
  where?: (prompt: number) => boolean;
  fewest?: number;
  mix?: boolean;
  noun?: string;
  disabled?: boolean;
  onPick: (deck: string) => void;
}): JSX.Element {
  const left = useMemo(() => bank.left(seen, where), [bank, seen, where]);
  const used = !!seen && (Array.isArray(seen) ? seen.length : (seen as Set<number>).size) > 0;
  const tile = (d: PromptShelf) => {
    const k = left[d.id];
    const out = k < fewest;
    const all = d.id === MIXED_DECK;
    return (
      <Tile
        key={d.id}
        className={all ? 'z-deck z-deck-mix' : 'z-deck'}
        figure={figureOf(d)}
        tone={all ? 'accent' : undefined}
        caption={
          out ? 'Used up' : `${withCommas(k)} ${used ? 'left' : k === 1 ? noun : `${noun}s`}`
        }
        disabled={out || disabled}
        onClick={() => onPick(d.id)}
      >
        {d.name}
      </Tile>
    );
  };
  return (
    <div className="z-decks">
      {mix && tile(bank.mix)}
      {bank.decks.map(tile)}
    </div>
  );
}

// Scores

/**
 * Scores of a party roster. `strip` is a compact row for during play, with
 * `turn` lit. Otherwise a ranked list, or one shared total with its `goal`.
 */
export function PartyScores({
  roster,
  turn,
  goal,
  strip,
  rows,
  className,
}: {
  roster: PartyRoster;
  /** The player whose turn it is. */
  turn?: Seat | null;
  goal?: number;
  strip?: boolean;
  /** Lines above a shared total, such as one per turn. */
  rows?: ScoreRow[];
  className?: string;
}): JSX.Element {
  const { kind, names, scores } = roster;
  if (kind === 'together') {
    const n = scores[0];
    if (strip)
      return (
        <div className={cx('z-party-shared', className)}>
          <span>Score</span>
          <b key={n} className="z-rise">
            {n}
          </b>
          {goal !== undefined && <span>of {goal}</span>}
          {goal !== undefined && (
            <Meter
              label="Score"
              value={n}
              max={goal}
              bar
              hideLabel
              tone={n >= goal ? 'good' : undefined}
            />
          )}
        </div>
      );
    return (
      <Scorecard
        className={className}
        rows={[
          ...(rows ?? []),
          {
            label: 'Total',
            value: goal === undefined ? n : `${n} / ${goal}`,
            total: true,
            tone: goal !== undefined && n >= goal ? 'good' : undefined,
          },
        ]}
      />
    );
  }
  const teams = kind === 'teams';
  if (strip)
    return (
      <ul
        className={cx('z-party-strip', className)}
        aria-label="Scores"
        style={vars({ '--z-cols': Math.min(names.length, 4) })}
      >
        {names.map((name, i) => (
          <li
            key={i}
            aria-current={turn === i}
            style={teams ? vars({ '--z-seat': seatColor(i) }) : undefined}
          >
            <span>{name}</span>
            <b key={scores[i]} className="z-rise">
              {scores[i]}
            </b>
          </li>
        ))}
      </ul>
    );
  const top = leaders(scores);
  return (
    <Scorecard
      className={className}
      rows={scores
        .map((v, i) => ({ v, i }))
        .sort((a, b) => b.v - a.v || a.i - b.i)
        .map(({ v, i }) => ({
          label: names[i],
          value: v,
          seat: teams ? i : undefined,
          tone: top.includes(i) && v > 0 ? ('accent' as const) : undefined,
        }))}
    />
  );
}

/** A button that asks for a second press, such as "End game". */
export function SureButton({
  children,
  sure = 'Tap again to end',
  onSure,
}: {
  children: ReactNode;
  sure?: string;
  onSure: () => void;
}): JSX.Element {
  const [asked, setAsked] = useState(false);
  return (
    <Button
      onBlur={() => setAsked(false)}
      onClick={() => {
        setAsked(!asked);
        if (asked) onSure();
      }}
    >
      {asked ? sure : children}
    </Button>
  );
}

// Timed turns

/** Words for the answers of a timed turn. */
export interface TurnWords {
  got?: string;
  pass?: string;
  foul?: string;
  steal?: string;
  late?: string;
}

const WORDS = { got: 'Got it', pass: 'Pass', foul: 'Foul', steal: 'Stolen', late: 'Out of time' };

/** The answers of a finished turn. With `onFix`, a press corrects one. */
export function TurnRecap({
  turn,
  text,
  plan = {},
  words,
  onFix,
}: {
  turn: PartyTurn;
  text: (prompt: number) => string;
  plan?: TurnPlan;
  words?: TurnWords;
  onFix?: (i: number) => void;
}): JSX.Element {
  const w = { ...WORDS, ...words };
  const { late } = turnMarks(plan);
  const say: Record<string, string> = { '1': w.got, '0': w.pass, x: w.foul, s: w.steal };
  const rows: ScoreRow[] = turn.prompts.map((p, i) => {
    const m = turn.marks[i];
    return {
      label: text(p),
      name: `${text(p)}: ${say[m]}`,
      value: say[m],
      tone: m === '1' ? 'good' : m === 'x' ? 'bad' : m === 's' ? 'hold' : undefined,
      onClick: onFix && (() => onFix(i)),
    };
  });
  if (turn.open >= 0)
    rows.push({
      label: text(turn.open),
      name: onFix && late ? `${text(turn.open)}: ${w.late}` : undefined,
      value: w.late,
      onClick: onFix && late ? () => onFix(turn.prompts.length) : undefined,
    });
  return <Scorecard className="z-recap" rows={rows} />;
}

/** How long the answer to a prompt stays up. */
const FLASH = 600;
/** How long the end of a turn shows before its answers. */
const LINGER = 1200;

/** What a custom face of `<TimedTurn>` is given. */
export interface TurnFace {
  prompt: number;
  text: string;
  /** Answers given so far. */
  index: number;
  marks: string;
  left: number;
  answer(mark: TurnMark): void;
}

/**
 * One timed turn, from the get-ready count to the end of time. Mount it to
 * start. `onDone` gets the marks and may return a move's outcome; a failed
 * save offers another try. Arrow keys and Space answer. A Hide button covers
 * the prompt while the clock runs on.
 */
export function TimedTurn({
  prompts,
  text,
  seconds,
  plan = {},
  ready = 3,
  flash: given,
  hint,
  getReady = 'Get ready',
  thief,
  words,
  tally,
  tilt,
  face,
  hideable = !face,
  height,
  onDone,
  className,
}: {
  prompts: readonly number[];
  text: (prompt: number) => string;
  seconds: number;
  plan?: TurnPlan;
  /** Seconds of get-ready count. */
  ready?: number;
  /** Milliseconds an answer shows. 0 moves straight on, the default with `face`. */
  flash?: number;
  hint?: string | ((prompt: number, marks: string) => ReactNode);
  getReady?: ReactNode;
  /** Who may steal when time runs out. */
  thief?: string;
  words?: TurnWords;
  /** The number in the corner. Defaults to how many were got. */
  tally?: (marks: string) => ReactNode;
  /** Tipping down gets it and tipping up passes. */
  tilt?: boolean;
  /** Draws the live prompt in place of large text, as for a drawing. It stays up for a steal. */
  face?: (face: TurnFace) => ReactNode;
  /** Offers a button that covers the prompt for a moment. On unless there is a `face`. */
  hideable?: boolean;
  height?: number;
  onDone: (marks: string) => unknown;
  className?: string;
}): JSX.Element {
  const w = { ...WORDS, ...words };
  const flash = given ?? (face ? 0 : FLASH);
  const room = useRoom();
  const cue = useCue();
  const clock = useCountdown(seconds, { ready });
  const [marks, setMarks] = useState('');
  const [shown, setShown] = useState<{ mark: TurnMark; at: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [settled, setSettled] = useState(false);
  const cover = useCover(true);
  const held = useRef({ marks: '', until: 0, sent: false });
  const done = useRef(onDone);
  done.current = onDone;

  const full = (m: string) =>
    m.length >= prompts.length || (plan.limit !== undefined && countMarks(m) >= plan.limit);
  const over = clock.over || full(marks);
  const stealing = !!plan.steal && clock.over && !full(marks) && !settled;
  const live = clock.count === 0 && !over;
  const canPass = turnMarks(plan).allowed.includes('0');
  const passesLeft = plan.passes === undefined ? Infinity : plan.passes - countMarks(marks, '0');
  useEffect(() => {
    if (!over) return;
    clock.pause();
    // A press meant for the last prompt must not settle a steal.
    held.current.until = Date.now() + 800;
  }, [over]);

  const send = () => {
    held.current.sent = true;
    setFailed(false);
    Promise.resolve(done.current(held.current.marks)).then(
      (o) => {
        if (o === false || (o as Outcome | undefined)?.ok === false) setFailed(true);
      },
      () => setFailed(true),
    );
  };
  const sendNow = useRef(send);
  sendNow.current = send;
  useEffect(() => {
    if (!over || stealing) return;
    const t = setTimeout(
      () => {
        if (!held.current.sent) sendNow.current();
      },
      settled ? 0 : LINGER,
    );
    return () => clearTimeout(t);
  }, [over, stealing, settled]);
  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(null), flash);
    return () => clearTimeout(t);
  }, [shown, flash]);

  const answer = (mark: TurnMark) => {
    const h = held.current;
    const t = Date.now();
    if (!live || t < h.until || h.sent || full(h.marks)) return;
    if (mark === '0' && (!canPass || countMarks(h.marks, '0') >= (plan.passes ?? Infinity))) return;
    if (mark === 'x' && !plan.foul) return;
    h.marks += mark;
    h.until = t + Math.max(flash, 250);
    cue(mark === '1' ? 'got' : mark === 'x' ? 'foul' : 'pass');
    setMarks(h.marks);
    if (flash) setShown({ mark, at: t });
  };
  const settle = (stolen: boolean) => {
    if (!stealing || Date.now() < held.current.until) return;
    if (stolen) {
      held.current.marks += 's';
      setMarks(held.current.marks);
      cue('got');
    }
    setSettled(true);
  };

  const { hold } = useTilt(tilt ? (g) => answer(g === 'down' ? '1' : '0') : undefined);
  // A screen locked upright stays tall while the phone is held sideways.
  const [turned, setTurned] = useState<'left' | 'right' | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [across, setAcross] = useState(0);
  useEffect(() => {
    if (hold === 'straight' || !room.portrait) return setTurned(null);
    // Give a screen that turns by itself time to do so.
    const t = setTimeout(() => setTurned(hold), 700);
    return () => clearTimeout(t);
  }, [hold, room.portrait]);
  useLayoutEffect(() => {
    const el = frame.current!;
    const read = () => setAcross(el.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useKeys((k, e) => {
    const mark: TurnMark | null =
      k === 'ArrowDown' || k === 'ArrowRight' || k === ' '
        ? '1'
        : k === 'ArrowUp' || k === 'ArrowLeft'
          ? '0'
          : plan.foul && (k === 'x' || k === 'X')
            ? 'x'
            : null;
    if (!mark) return;
    if (!e.repeat) answer(mark);
    return true;
  });

  const got = countMarks(marks);
  const tall = height ?? Math.max(240, Math.min(680, room.height - 32));
  const wide = !!turned || room.landscape || (!room.portrait && tall < 440);
  const index = Math.min(marks.length - (shown ? 1 : 0), prompts.length - 1);
  const at = prompts[Math.max(0, index)];
  const said: Record<string, string> = { '1': w.got, '0': w.pass, x: w.foul };
  const tone = over
    ? 'over'
    : clock.count > 0
      ? 'count'
      : shown
        ? shown.mark === '1'
          ? 'good'
          : shown.mark === 'x'
            ? 'foul'
            : 'pass'
        : 'card';
  const big = over
    ? clock.over
      ? "Time's up!"
      : plan.limit === 1 || prompts.length === 1
        ? w.got
        : 'All done!'
    : clock.count > 0
      ? String(clock.count)
      : shown
        ? said[shown.mark]
        : text(at);
  const custom = !!face && (tone === 'card' || stealing);
  const under = failed
    ? 'The turn was not saved.'
    : stealing
      ? `${custom ? "Time's up! " : ''}${thief ?? 'The other side'} gets one guess.`
      : over
        ? plan.limit === 1 || prompts.length === 1
          ? ''
          : `${got} guessed`
        : clock.count > 0
          ? getReady
          : typeof hint === 'function'
            ? hint(at, marks)
            : hint;
  const buttons = 1 + (canPass ? 1 : 0) + (plan.foul ? 1 : 0);
  const counted = tally || !(plan.limit === 1 || prompts.length === 1);
  const veiled = hideable && tone === 'card' && !cover.open;

  return (
    <div ref={frame} className={cx('z-turn', className)} style={{ height: tall }}>
      <div
        className="z-turn-play"
        data-wide={wide || undefined}
        data-turned={turned ?? undefined}
        data-buttons={failed ? 1 : stealing ? 2 : buttons}
        style={turned ? { width: tall, height: across } : undefined}
      >
        <div className="z-turn-card" data-tone={tone} data-custom={custom || undefined}>
          <Countdown clock={clock}>
            {counted && (
              <span>
                {!tally && <Figure name="check" label={w.got} />}
                {tally ? tally(marks) : got}
              </span>
            )}
            {hideable && <HideButton cover={cover} disabled={over} />}
          </Countdown>
          <Covered
            cover={veiled && cover}
            note="The clock is still running."
            className="z-turn-face"
            aria-live={custom ? undefined : 'polite'}
          >
            {custom ? (
              face({
                prompt: at,
                text: text(at),
                index: marks.length,
                marks,
                left: clock.left,
                answer,
              })
            ) : (
              <BigText text={big} />
            )}
          </Covered>
          <p className="z-turn-hint">{veiled ? '' : under}</p>
        </div>
        {failed ? (
          <Button primary className="z-turn-got" onClick={send}>
            Try again
          </Button>
        ) : stealing ? (
          <>
            <Button className="z-turn-pass" onClick={() => settle(false)}>
              Missed
            </Button>
            <Button primary className="z-turn-got" onClick={() => settle(true)}>
              {w.steal}
            </Button>
          </>
        ) : (
          <>
            {canPass && (
              <Button
                className="z-turn-pass"
                disabled={!live || passesLeft <= 0}
                onClick={() => answer('0')}
              >
                {tilt && <span aria-hidden="true">↑</span>}
                {w.pass}
                {passesLeft < Infinity && <small>{passesLeft}</small>}
              </Button>
            )}
            {plan.foul && (
              <Button className="z-turn-foul" disabled={!live} onClick={() => answer('x')}>
                {w.foul}
              </Button>
            )}
            <Button primary className="z-turn-got" disabled={!live} onClick={() => answer('1')}>
              {tilt && <span aria-hidden="true">↓</span>}
              {w.got}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

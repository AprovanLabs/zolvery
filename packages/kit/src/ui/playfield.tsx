// The playing field of a real-time game, with its controls.
import {
  type PointerEvent as Press,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Seat } from '../api';
import { type Pad, type PadInput, readPad, toPad } from '../play/pad';
import type { Point } from '../play/physics';
import { RunContext } from '../realtime';
import type { RunHold } from '../realtime/net';
import { MatchContext } from '../view/context';
import { framing, lens } from './aim';
import { Button, cx, seatColor, vars } from './base';
import { type PadSender, padSender } from './padsend';
import { useStance } from './stance';

/** How the field is drawn, for placing things that must stay upright. */
export interface FieldView {
  /** Whether the field lies a quarter turn round. */
  turned: boolean;
  /** Maps a place on the field to the picture, for `overlay`. */
  at(x: number, y: number): Point;
  /** Field units in one screen pixel. */
  px: number;
  /** Width and height of the field in the picture. */
  size?: Point;
}

/** Something on the field a player can tap or click to pick. */
export interface FieldPick {
  id: number;
  x: number;
  y: number;
  /** Reach in field units. Never less than a fingertip. */
  r?: number;
}

/** A finger or mouse over a `Playfield`, as `grab` hears it. */
export interface FieldTouch {
  /** Tells pointers apart. Never negative, though browsers on iPhones give negative ones. */
  id: number;
  /** The place on the field under the pointer, even when dragged past its edge. */
  at: Point;
  /** Where the pointer is on screen, in pixels. */
  x: number;
  y: number;
  /** When this happened, in milliseconds. */
  t: number;
  /** Whether it is a finger or pen. */
  touch: boolean;
  /** The mouse button: 0 for the main one, 2 for the right. */
  button: number;
  /** Where the field lies on screen, in pixels. */
  box: { left: number; top: number; width: number; height: number };
  view: FieldView;
  /** Call in `down` to keep hearing this pointer when it leaves the field. */
  hold(): void;
}

/** Controls of a game's own for pointers over a `Playfield`. */
export interface FieldGrab {
  /** How to play, for screen readers. */
  label: string;
  /** Styles the surface, such as its cursor. */
  className?: string;
  down?(p: FieldTouch): void;
  /** Hears every move over the field, pressed or not. */
  move?(p: FieldTouch): void;
  /** Hears a pointer lift. `cancelled` is true when the browser took it away. */
  up?(p: FieldTouch, cancelled: boolean): void;
  /**
   * Hears that a held pointer got away, as when the match is held or `grab`
   * is turned off mid-press. `run.input` takes nothing while a match across
   * devices is held, so send what this changes once play goes on. Defaults
   * to a cancelled `up`.
   */
  lost?(p: FieldTouch): void;
}

export interface PlayfieldProps {
  /** Size of the field in its own units. Draw it wider than tall to have it turn on phones. */
  width: number;
  height: number;
  /** Room drawn around the field. */
  margin?: number;
  /** What the field shows, for screen readers. */
  label: string;
  /** Turns the field half round, so the player at the right end sees it on the left or below. */
  flip?: boolean;
  /** Whether a long field stands upright on a tall screen. Defaults to `auto`. */
  turn?: 'auto' | boolean;
  /** Fill behind the field. Defaults to a neutral grey. */
  background?: string;
  /**
   * How a pointer plays. `point` sends the place pointed at, `stick` the
   * direction dragged, and `hold` holds the action while pressed anywhere.
   * `steer` is a stick under a finger, while a mouse points and clicks to act.
   * Arrow keys and WASD always push, and Space and Enter act.
   */
  controls?: 'point' | 'stick' | 'steer' | 'hold';
  /** With `point`, whether pressing the field also acts. Defaults to false. */
  tap?: boolean;
  /** With `point`, pixels above a finger that the place pointed at lies. */
  lift?: number;
  /** Label of a large action button beside the field. */
  button?: string;
  /**
   * Label of a second action button beside `button`. Shift, E, K, and the
   * right mouse button press it too. `readPad` reports it as `alt`.
   */
  altButton?: string;
  /**
   * Lets the player switch whom they control, which `readPad` reports as
   * `swap`. A label adds a third button. `true` lends `altButton` to
   * switching for now, so it shows a switch mark and sends `swap`. Q, C, and
   * the middle mouse button switch too.
   */
  swapButton?: string | boolean;
  /** Shows the key for each button on devices with a keyboard. */
  showKeys?: boolean;
  /**
   * Targets on the field, such as teammates, that a tap or click picks.
   * `readPad` reports a pick as `swap` with the target's `id` (0 to 62) in `pick`.
   */
  picks?: readonly FieldPick[];
  /**
   * Hands pointers over the field to controls of the game's own, such as
   * pulling back a sling or flicking. Keys and buttons still go to `onInput`.
   * Pass false to hand them back to `controls`.
   */
  grab?: FieldGrab | false | null;
  /**
   * Receives each change of the controls. Usually `run.input`. `pad` is the
   * same input already read, with `pressed`, `alt`, and `swap` set, for a
   * view that turns it into controls of its own.
   */
  onInput?: (input: PadInput, pad: Pad) => void;
  /** How to play, shown before the start. Give `touch` and `keys` to suit the device. */
  hint?: ReactNode | { touch: string; keys: string };
  /** A short call shown over the field, such as who scored. */
  call?: ReactNode;
  /** The seat whose color fills `call`. */
  callSeat?: Seat | null;
  /** SVG drawn in field units. */
  children?: ReactNode | ((view: FieldView) => ReactNode);
  /** SVG drawn upright beneath the field, in the picture's units. */
  under?: (view: FieldView) => ReactNode;
  /** SVG drawn upright over the field, in the picture's units. */
  overlay?: (view: FieldView) => ReactNode;
  /**
   * Controls and readouts laid over the field, such as a menu of plays. Hidden
   * while the match is held. Only what sets `pointer-events: auto` takes presses.
   */
  hud?: (view: FieldView) => ReactNode;
  className?: string;
}

const PAD_SIZE = 76;
const STICK = 44;

const DIRS: Record<string, Point> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  a: [-1, 0],
  d: [1, 0],
  w: [0, -1],
  s: [0, 1],
};
const ACTS = [' ', 'Enter', 'j', 'k'];
const ALTS = ['Shift', 'e', 'k', 'x'];
const SWAPS = ['q', 'c', 'l'];
/** Longest press and furthest drift, in ms and pixels, of a finger's tap. */
const TAP_MS = 300;
const TAP_DRIFT = 10;
const FINGERTIP = 22;

/**
 * WebKit on iPhone and iPad numbers touches from a random 32-bit start, so
 * about half of all sessions get negative ids. Games often keep -1 for none.
 */
export const fieldId = (id: number) => (id < 0 ? id + 2 ** 32 : id);

const lose = (grab: FieldGrab, p: FieldTouch) => (grab.lost ? grab.lost(p) : grab.up?.(p, true));

function list(names: string[]) {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function HoldCard({ hold, hint, go }: { hold: RunHold; hint?: ReactNode; go: () => void }) {
  const match = useContext(MatchContext);
  if (hold.kind === 'count')
    return (
      <div className="z-arena-over" role="status">
        <b key={hold.count} className="z-arena-count">
          {hold.count}
        </b>
        {hint && <span className="z-arena-hint">{hint}</span>}
      </div>
    );
  const others = hold.seats.filter((s) => s !== match?.me);
  const who = list(others.map((s) => match?.seats[s]?.name ?? 'a player'));
  return (
    <div className="z-arena-over" data-dim>
      <div className="z-arena-card" role="status">
        {hold.kind === 'start' ? (
          <>
            {hint && <p>{hint}</p>}
            <Button primary onClick={go}>
              Start
            </Button>
          </>
        ) : (
          <p>{hold.kind === 'away' && who ? `Waiting for ${who}…` : 'Connecting…'}</p>
        )}
      </div>
    </div>
  );
}

/**
 * The field of a real-time game. It fills the screen, turns on phones, takes
 * touch, mouse, and keys, and shows the start and countdown of a match for
 * several seats. Put it inside a `Board` with a `width` of about 960.
 */
export function Playfield({
  width,
  height,
  margin = 0,
  label,
  flip = false,
  turn = 'auto',
  background = 'var(--z-soft)',
  controls = 'point',
  tap = false,
  lift = 0,
  button,
  altButton,
  swapButton,
  showKeys = false,
  picks,
  grab,
  onInput,
  hint,
  call,
  callSeat,
  children,
  under,
  overlay,
  hud,
  className,
}: PlayfieldProps) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const run = useContext(RunContext);
  const match = useContext(MatchContext);
  const stance = useStance(box, {
    w: width,
    h: height,
    margin,
    turn,
    column: 0,
    pad: button || altButton || swapButton ? PAD_SIZE : 0,
  });
  const turned = stance?.turned ?? turn === true;
  const f = framing(width, height, turned);
  const vw = f.w + 2 * margin;
  const vh = f.h + 2 * margin;
  const over = !!match?.result || (!!run && run.phase !== 'ready' && run.phase !== 'playing');
  const hold = run?.many?.hold ?? null;
  const live = !!onInput && !over && !hold && (match ? match.me !== null : true);

  const spin = (p: Point): Point => (flip ? [width - p[0], height - p[1]] : p);
  const spinDir = (p: Point): Point => (flip ? [-p[0], -p[1]] : p);
  const view: FieldView = {
    turned,
    at: (x, y) => f.toView(spin([x, y])),
    px: stance?.width ? vw / stance.width : vw / 600,
    size: [f.w, f.h],
  };
  const transform = [f.transform, flip && `rotate(180 ${width / 2} ${height / 2})`]
    .filter(Boolean)
    .join(' ');

  const [touch] = useState(
    () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  );
  const told =
    hint && typeof hint === 'object' && 'touch' in hint ? (touch ? hint.touch : hint.keys) : hint;
  const [down, setDown] = useState(false);
  const [altDown, setAltDown] = useState(false);
  const [swapDown, setSwapDown] = useState(false);
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const c = useRef({
    x: 0,
    y: 0,
    pointing: false,
    taps: 0,
    altTaps: 0,
    swapTaps: 0,
    pick: -1,
    swaps: new Set<string | number>(),
    tap: null as { finger: number; id: number; x: number; y: number; at: number } | null,
    keys: new Set<string>(),
    acts: new Set<string | number>(),
    alts: new Set<string | number>(),
    finger: null as number | null,
    ox: 0,
    oy: 0,
    heard: [[0], [0], [0]],
    out: null as PadSender | null,
    /** Pointers pressed on the `grab` surface, and the controls that heard them. */
    grabs: new Map<number, FieldTouch>(),
    grabber: null as FieldGrab | null,
  }).current;
  const two = !!altButton || typeof swapButton === 'string';
  const three = !!swapButton || !!picks;
  const lent = swapButton === true;
  const now = { onInput, live, f, spin, spinDir, vw, vh, hold, run, two, three, lent };
  const latest = useRef(now);
  latest.current = now;

  c.out ??= padSender(
    () => {
      const l = latest.current;
      if (!l.live || !l.onInput) return null;
      return toPad({
        x: c.x,
        y: c.y,
        pointing: c.pointing,
        held: c.acts.size > 0,
        taps: c.taps,
        altTaps: l.two ? c.altTaps : undefined,
        swapTaps: l.three ? c.swapTaps : undefined,
        pick: c.pick,
      });
    },
    (input) => {
      const [taps, alts, swaps] = c.heard;
      latest.current.onInput?.(input, readPad(input, taps, 0, alts, swaps));
    },
  );
  const send = c.out.send;
  const act = (id: string | number, on: boolean) => {
    if (on === c.acts.has(id)) return;
    if (on) {
      if (!c.acts.size) c.taps++;
      c.acts.add(id);
    } else c.acts.delete(id);
    setDown(c.acts.size > 0);
    send(true);
  };
  const alt = (id: string | number, on: boolean) => {
    if (on ? latest.current.lent : c.swaps.has(id)) return swap(id, on);
    if (on === c.alts.has(id)) return;
    if (on) {
      if (!c.alts.size) c.altTaps++;
      c.alts.add(id);
    } else c.alts.delete(id);
    setAltDown(c.alts.size > 0);
    send(true);
  };
  const swap = (id: string | number, on: boolean, pick = -1) => {
    if (on === c.swaps.has(id)) return;
    if (on) {
      if (!c.swaps.size) {
        c.swapTaps++;
        c.pick = pick;
      }
      c.swaps.add(id);
    } else c.swaps.delete(id);
    setSwapDown(c.swaps.size > 0);
    if (latest.current.lent || !on)
      setAltDown(c.alts.size > 0 || (latest.current.lent && c.swaps.size > 0));
    send(true);
  };
  const pushKeys = () => {
    let x = 0;
    let y = 0;
    for (const k of c.keys) {
      x += DIRS[k][0];
      y += DIRS[k][1];
    }
    const l = latest.current;
    [c.x, c.y] = l.spinDir(l.f.dirToTable([Math.sign(x), Math.sign(y)]));
    c.pointing = false;
  };
  const letGo = () => {
    c.keys.clear();
    c.acts.clear();
    c.alts.clear();
    setAltDown(false);
    c.swaps.clear();
    c.tap = null;
    setSwapDown(false);
    c.finger = null;
    if (!c.pointing) c.x = c.y = 0;
    setDown(false);
    setStick(null);
    send(true);
  };

  useEffect(() => {
    if (live) {
      // Whatever is held as play begins counts at once.
      c.out!.reset();
      if (c.keys.size || c.acts.size || c.pointing) send(true);
    } else if (!latest.current.hold) letGo();
  }, [live]);

  const grabbing = !!grab && !hold;
  if (grab && !hold) c.grabber = grab;
  useEffect(() => {
    if (grabbing) return;
    // The surface is gone, so it won't hear these pointers lift.
    const gone = [...c.grabs.values()];
    c.grabs.clear();
    for (const p of gone) if (c.grabber) lose(c.grabber, p);
  }, [grabbing]);

  useEffect(() => {
    const name = (e: KeyboardEvent) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
    const press = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('input, select, textarea, [contenteditable], dialog')) return;
      const k = name(e);
      const l = latest.current;
      if (l.hold?.kind === 'start' && (k === ' ' || k === 'Enter')) {
        e.preventDefault();
        if (!e.repeat) l.run?.many?.go();
        return;
      }
      if (!l.onInput) return;
      if (DIRS[k]) {
        e.preventDefault();
        if (c.keys.has(k)) return;
        c.keys.add(k);
        pushKeys();
        send(true);
      } else if (l.three && SWAPS.includes(k)) {
        e.preventDefault();
        if (!e.repeat) swap(k, true);
      } else if (l.two && ALTS.includes(k)) {
        e.preventDefault();
        if (!e.repeat) alt(k, true);
      } else if (ACTS.includes(k)) {
        if (el?.closest?.('button:not(.z-arena-pad)')) return;
        e.preventDefault();
        if (!e.repeat) act(k, true);
      }
    };
    const release = (e: KeyboardEvent) => {
      const k = name(e);
      if (c.keys.delete(k)) {
        pushKeys();
        send(true);
      } else if (c.alts.has(k)) alt(k, false);
      else if (c.swaps.has(k)) swap(k, false);
      else if (ACTS.includes(k)) act(k, false);
    };
    addEventListener('keydown', press);
    addEventListener('keyup', release);
    addEventListener('blur', letGo);
    return () => {
      removeEventListener('keydown', press);
      removeEventListener('keyup', release);
      removeEventListener('blur', letGo);
      c.out!.stop();
    };
  }, []);

  const place = (e: Press): Point => {
    const r = svg.current!.getBoundingClientRect();
    const up = e.pointerType === 'mouse' ? 0 : lift;
    const [x, y] = lens(r, vw, vh).at(e.clientX, e.clientY - up);
    return spin(f.toTable([x - margin, y - margin]));
  };
  const picked = (e: Press) => {
    if (!picks?.length) return -1;
    const [x, y] = place(e);
    const least = e.pointerType === 'mouse' ? 0 : FINGERTIP * view.px;
    let best = -1;
    let near = Infinity;
    for (const p of picks) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= Math.max(p.r ?? 0, least) && d < near) {
        near = d;
        best = p.id;
      }
    }
    return best;
  };
  const aim = (e: Press) => {
    const [fx, fy] = place(e);
    c.x = Math.max(-margin, Math.min(width + margin, fx));
    c.y = Math.max(-margin, Math.min(height + margin, fy));
    c.pointing = true;
    c.keys.clear();
  };
  const lean = (e: Press) => {
    let dx = e.clientX - c.ox;
    let dy = e.clientY - c.oy;
    const d = Math.hypot(dx, dy);
    if (d > STICK) {
      // The stick follows a finger that strays, so turning back is quick.
      c.ox += (dx / d) * (d - STICK);
      c.oy += (dy / d) * (d - STICK);
      dx *= STICK / d;
      dy *= STICK / d;
    }
    const r = svg.current!.getBoundingClientRect();
    setStick({ x: c.ox - r.left, y: c.oy - r.top, dx, dy });
    const k = d < 6 ? 0 : 1 / STICK;
    [c.x, c.y] = spinDir(f.dirToTable([dx * k, dy * k]));
    c.pointing = false;
  };

  const sticks = (e: Press) =>
    controls === 'stick' || (controls === 'steer' && e.pointerType !== 'mouse');
  const onDown = (e: Press) => {
    if (!onInput || over) return;
    const mouse = e.pointerType === 'mouse';
    const second = mouse && e.button === 2 && two;
    const third = mouse && e.button === 1 && three;
    if (mouse && e.button !== 0 && !second && !third) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    if (third) return swap(e.pointerId, true);
    const id = second ? -1 : picked(e);
    if (id >= 0) {
      if (mouse) return swap(e.pointerId, true, id);
      // A finger may mean to drag, so a tap counts once it lifts.
      c.tap = { finger: e.pointerId, id, x: e.clientX, y: e.clientY, at: performance.now() };
      if (c.finger !== null) return;
    }
    if (second) {
      if (!sticks(e) && controls !== 'hold') aim(e);
      return alt(e.pointerId, true);
    }
    if (controls === 'hold') return act(e.pointerId, true);
    if (c.finger !== null) {
      // A second finger acts.
      return act(e.pointerId, true);
    }
    c.finger = e.pointerId;
    if (sticks(e)) {
      c.ox = e.clientX;
      c.oy = e.clientY;
      lean(e);
      if (tap) act(e.pointerId, true);
      return send(true);
    }
    aim(e);
    if (tap || controls === 'steer') act(e.pointerId, true);
    send(true);
  };
  const onMove = (e: Press) => {
    if (!onInput || over || controls === 'hold') return;
    if (
      c.tap?.finger === e.pointerId &&
      Math.hypot(e.clientX - c.tap.x, e.clientY - c.tap.y) > TAP_DRIFT
    )
      c.tap = null;
    if (c.finger === e.pointerId) {
      if (sticks(e)) lean(e);
      else aim(e);
      send();
    } else if (
      (controls === 'point' || controls === 'steer') &&
      e.pointerType === 'mouse' &&
      !c.keys.size
    ) {
      aim(e);
      send();
    }
  };
  const onUp = (e: Press) => {
    if (c.tap?.finger === e.pointerId) {
      const { id, at } = c.tap;
      c.tap = null;
      if (e.type === 'pointerup' && performance.now() - at < TAP_MS) {
        swap(e.pointerId, true, id);
      }
    }
    if (c.finger === e.pointerId) {
      c.finger = null;
      if (sticks(e)) {
        c.x = c.y = 0;
        setStick(null);
      }
    }
    act(e.pointerId, false);
    alt(e.pointerId, false);
    swap(e.pointerId, false);
    send(true);
  };

  const hear = (e: Press<HTMLDivElement>): FieldTouch => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const [x, y] = lens(r, vw, vh).at(e.clientX, e.clientY);
    return {
      id: fieldId(e.pointerId),
      at: spin(f.toTable([x - margin, y - margin])),
      x: e.clientX,
      y: e.clientY,
      t: e.timeStamp,
      touch: e.pointerType !== 'mouse',
      button: e.button,
      box: r,
      view,
      hold() {
        // A made-up pointer, as in a test, can't be held.
        if (e.isTrusted) el.setPointerCapture?.(e.pointerId);
      },
    };
  };

  const filled = run?.many?.filled ?? [];
  const size = stance ? { width: stance.width, height: stance.height } : { width: '100%' };
  const pad = (
    text: string,
    on: boolean,
    press: (id: string | number, on: boolean) => void,
    style?: { width?: number; height: number },
    main?: boolean,
    key?: string,
    mark?: boolean,
  ) => (
    <button
      type="button"
      className="z-arena-pad"
      data-down={on || undefined}
      data-main={main || undefined}
      disabled={over || match?.me === null}
      style={style}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        press(e.pointerId, true);
      }}
      onPointerUp={(e) => press(e.pointerId, false)}
      onPointerCancel={(e) => press(e.pointerId, false)}
      onLostPointerCapture={(e) => press(e.pointerId, false)}
      onClick={(e) => {
        // Assistive technology clicks without a pointer.
        if (e.detail !== 0) return;
        press('click', true);
        setTimeout(() => press('click', false), 150);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {mark ? (
        <span className="z-arena-mark">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {text}
        </span>
      ) : (
        text
      )}
      {showKeys && !touch && key && (
        <span className="z-arena-key" aria-hidden="true">
          {key}
        </span>
      )}
    </button>
  );
  return (
    <div
      ref={box}
      className={cx('z-arena', className)}
      data-beside={stance?.beside || undefined}
      data-live={live || undefined}
      data-on={(!!onInput && !over) || undefined}
    >
      <div className="z-arena-box" style={size}>
        <svg
          ref={svg}
          className="z-arena-svg"
          viewBox={`${-margin} ${-margin} ${vw} ${vh}`}
          role="img"
          aria-label={label}
          style={{ background }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onLostPointerCapture={onUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          {under?.(view)}
          <g transform={transform || undefined}>
            {typeof children === 'function' ? children(view) : children}
          </g>
          {overlay?.(view)}
        </svg>
        {grab && !hold && (
          <div
            className={cx('z-arena-grab', grab.className)}
            role="application"
            aria-label={grab.label}
            onPointerDown={(e) => {
              e.preventDefault();
              const p = hear(e);
              c.grabs.set(p.id, p);
              grab.down?.(p);
            }}
            onPointerMove={(e) => {
              const p = hear(e);
              if (c.grabs.has(p.id)) c.grabs.set(p.id, p);
              grab.move?.(p);
            }}
            onPointerUp={(e) => {
              const p = hear(e);
              c.grabs.delete(p.id);
              grab.up?.(p, false);
            }}
            onPointerCancel={(e) => {
              const p = hear(e);
              c.grabs.delete(p.id);
              grab.up?.(p, true);
            }}
            onLostPointerCapture={(e) => {
              const p = hear(e);
              c.grabs.delete(p.id);
              lose(grab, p);
            }}
            onContextMenu={(e) => e.preventDefault()}
          />
        )}
        {hud && !hold && <div className="z-arena-hud">{hud(view)}</div>}
        {stick && (
          <span className="z-arena-stick" style={{ left: stick.x, top: stick.y }}>
            <i style={{ transform: `translate(${stick.dx}px, ${stick.dy}px)` }} />
          </span>
        )}
        {hold && !over ? (
          <HoldCard hold={hold} hint={told} go={() => run?.many?.go()} />
        ) : (
          call != null &&
          call !== false &&
          call !== '' && (
            <div className="z-arena-over" role="status">
              <b
                className="z-arena-call"
                style={
                  typeof callSeat === 'number'
                    ? vars({ '--z-call': seatColor(callSeat) })
                    : undefined
                }
              >
                {call}
              </b>
            </div>
          )
        )}
        {filled.length > 0 && !over && !hold && (
          <span className="z-arena-note">
            Computer playing for {list(filled.map((s) => match?.seats[s]?.name ?? ''))}
          </span>
        )}
      </div>
      {two ? (
        <div
          className="z-arena-pads"
          data-keys={(showKeys && !touch) || undefined}
          style={
            stance
              ? stance.beside
                ? { width: PAD_SIZE, height: stance.height }
                : { width: Math.min(stance.width, 520), height: PAD_SIZE }
              : { height: PAD_SIZE }
          }
        >
          {typeof swapButton === 'string' &&
            pad(swapButton, swapDown, swap, undefined, false, 'Q', true)}
          {altButton && pad(altButton, altDown, alt, undefined, false, lent ? 'Q' : 'E', lent)}
          {button && pad(button, down, act, undefined, true, 'Space')}
        </div>
      ) : (
        button &&
        pad(
          button,
          down,
          act,
          stance
            ? stance.beside
              ? { width: PAD_SIZE, height: stance.height }
              : { width: Math.min(stance.width, 520), height: PAD_SIZE }
            : { height: PAD_SIZE },
        )
      )}
    </div>
  );
}

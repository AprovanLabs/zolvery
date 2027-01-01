// The lane a player aims down and bowls on.
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Button, clampTo, useKeys, useRoom, useSoundLoop } from 'zolvery';
import { Alley, BallArt, Burst, Guide, Handle, Mask, meet, Pin, Rack } from './art';
import { HEAD, up as isUp, SPOTS, type Throw, through, toThrow } from './lane';
import type { Play } from './match';
import { ballAt, camera, follow, pinsAt, rollTime, type Show, standing } from './show';

const still = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface AlleyProps {
  rack: number;
  seed: number;
  color: string;
  accent: string;
  /** The throw being lined up. */
  aim: Throw;
  onAim: (t: Throw) => void;
  /** Leave out while this player can't bowl. */
  onBowl?: (t: Throw) => void;
  show?: { play: Play; clip: Show; t: number; color: string } | null;
  onSkip?: () => void;
  /** Words laid over the lane. */
  children?: ReactNode;
}

const edit = (t: Throw, e: Partial<{ at: number; to: number; hook: number; power: number }>) =>
  toThrow(e.at ?? t.at / 10, e.to ?? t.to / 10, e.hook ?? t.hook, e.power ?? t.power);

/** Least share of a full swipe that bowls. */
const LEAST = 0.12;

/** Fits the lane into the height the screen has left. */
function useSize(ref: { current: HTMLDivElement | null }) {
  const room = useRoom();
  const [size, setSize] = useState({ w: 360, h: 400 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let key = '';
    const since = performance.now();
    const read = () => {
      const w = Math.floor(el.clientWidth);
      if (!w) return;
      const around =
        document.body.getBoundingClientRect().height - el.getBoundingClientRect().height;
      const h = Math.floor(clampTo(room.height - around - 56 - 8, 280, Math.min(760, w * 1.35)));
      const next = `${w}:${room.height}`;
      setSize((was) => {
        if (next === key && performance.now() - since > 1200 && h >= was.h - 8) return was;
        key = next;
        return was.w === w && was.h === h ? was : { w, h };
      });
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    let later = 0;
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(later);
      later = requestAnimationFrame(read);
    });
    watch.observe(el);
    for (const c of el.parentElement?.children ?? []) watch.observe(c);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(later);
    };
  }, [room.height]);
  return size;
}

type Grip = {
  id: number;
  x: number;
  y: number;
  from: Throw;
  zone: 'ball' | 'lane' | 'pins';
  mode: '' | 'move' | 'aim' | 'swipe';
  pull: number;
  now: Throw;
};

export function BowlingAlley({
  rack,
  seed,
  color,
  accent,
  aim,
  onAim,
  onBowl,
  show,
  onSkip,
  children,
}: AlleyProps) {
  const box = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(box);
  const live = !!onBowl && !show;
  const grip = useRef<Grip | null>(null);
  const [held, setHeld] = useState<{ mode: Grip['mode']; pull: number; t: Throw } | null>(null);
  const fired = useRef(0);
  const latest = useRef(aim);
  latest.current = aim;

  useEffect(() => {
    if (!live) {
      grip.current = null;
      setHeld(null);
    }
  }, [live]);

  const set = (t: Throw) => {
    latest.current = t;
    onAim(t);
  };
  const fire = (t: Throw) => {
    fired.current = performance.now();
    grip.current = null;
    setHeld(null);
    onBowl?.(t);
  };

  const rt = show ? rollTime(show.clip, show.t) : 0;
  const calm = still();
  // After a throw the camera glides back to the foul line.
  const [back, setBack] = useState(0);
  const busy = !!show;
  const was = useRef(false);
  useLayoutEffect(() => {
    const ended = was.current && !busy;
    was.current = busy;
    if (!ended || calm) {
      setBack(0);
      return;
    }
    const t0 = performance.now();
    setBack(1);
    let id = requestAnimationFrame(function tick(now) {
      const k = clampTo(1 - (now - t0) / 380, 0, 1);
      setBack(k);
      if (k > 0) id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [busy]);
  const zoom = calm ? 0 : show ? follow(show.clip, rt) : back;
  const lean = show ? clampTo(show.play.throw.to / 10, -30, 30) * 0.3 : 0;
  const c = camera(w, h, zoom, lean);

  const rolling = !!show && show.t >= 0 && rt < show.clip.roll.sunk;
  useSoundLoop(
    'rumbling',
    rolling ? 0.35 + show!.play.throw.power / 300 : 0,
    show ? -2 + show.play.throw.power / 25 : 0,
  );

  const local = (e: PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) * w) / r.width, ((e.clientY - r.top) * h) / r.height];
  };
  const [bx, by, bs] = c.at(aim.at / 10, 0);
  const [, , hs] = c.at(0, HEAD);
  const [, splitY] = c.at(0, 700);

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (show) {
      if (performance.now() - fired.current > 700) onSkip?.();
      return;
    }
    if (!live || e.button !== 0 || grip.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const [x, y] = local(e);
    const onBall = Math.hypot(x - bx, y - (by - 11 * bs)) < Math.max(40, 20 * bs);
    const zone = onBall || y > by - 11 * bs ? 'ball' : y < splitY ? 'pins' : 'lane';
    grip.current = { id: e.pointerId, x, y, from: aim, zone, mode: '', pull: 0, now: aim };
  };

  const track = (e: PointerEvent<SVGSVGElement>) => {
    const g = grip.current!;
    const [x, y] = local(e);
    const dx = x - g.x;
    const dy = y - g.y;
    if (!g.mode && Math.hypot(dx, dy) > 8) {
      if (g.zone !== 'pins' && -dy > Math.abs(dx)) g.mode = 'swipe';
      else g.mode = g.zone === 'ball' ? 'move' : 'aim';
    }
    if (g.mode === 'move') g.now = edit(g.from, { at: g.from.at / 10 + dx / bs });
    else if (g.mode === 'aim') g.now = edit(g.from, { to: g.from.to / 10 + (dx / hs) * 0.6 });
    else if (g.mode === 'swipe') {
      const full = clampTo(h * 0.5, 140, 280);
      g.pull = clampTo(-dy / full, 0, 1);
      g.now = edit(g.from, { power: g.pull * 100 });
    }
    return g;
  };

  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (grip.current?.id !== e.pointerId) return;
    const g = track(e);
    if (!g.mode) return;
    if (g.mode !== 'swipe') set(g.now);
    setHeld({ mode: g.mode, pull: g.pull, t: g.now });
  };

  const up = (e: PointerEvent<SVGSVGElement>, cancel = false) => {
    if (grip.current?.id !== e.pointerId) return;
    const g = cancel ? grip.current : track(e);
    grip.current = null;
    setHeld(null);
    if (cancel || !live) return;
    if (g.mode === 'swipe') {
      if (g.pull >= LEAST) {
        set(g.now);
        fire(g.now);
      }
    } else if (!g.mode && g.zone === 'pins') {
      const [x] = local(e);
      const t = g.from;
      // Aim through the depth of the nearest pin, so a tap on a back pin finds it.
      let depth = HEAD;
      let gap = 14;
      SPOTS.forEach(([px, py], i) => {
        const d = Math.abs(c.xAt(x, py) - px);
        if (isUp(rack, i) && d < gap) {
          gap = d;
          depth = py;
        }
      });
      const to = through(t.at / 10, c.xAt(x, depth), depth, t.hook, t.power);
      set(edit(t, { to: clampTo(to, -60, 60) }));
    }
  };

  useKeys(
    live
      ? (key, e) => {
          const t = latest.current;
          const fine = e.shiftKey ? 0.4 : 1;
          const k = key.length === 1 ? key.toLowerCase() : key;
          if (k === 'ArrowLeft') set(edit(t, { to: t.to / 10 - 2 * fine }));
          else if (k === 'ArrowRight') set(edit(t, { to: t.to / 10 + 2 * fine }));
          else if (k === 'ArrowUp') set(edit(t, { power: t.power + 5 * fine }));
          else if (k === 'ArrowDown') set(edit(t, { power: t.power - 5 * fine }));
          else if (k === 'a') set(edit(t, { at: t.at / 10 - 4 * fine }));
          else if (k === 'd') set(edit(t, { at: t.at / 10 + 4 * fine }));
          else if (k === 'q') set(edit(t, { hook: t.hook - 10 }));
          else if (k === 'e') set(edit(t, { hook: t.hook + 10 }));
          else if (k === 'Enter' || k === ' ') fire(t);
          else return;
          return true;
        }
      : show && onSkip
        ? (key) => {
            if (
              key === 'Escape' ||
              ((key === 'Enter' || key === ' ') && performance.now() - fired.current > 700)
            ) {
              onSkip();
              return true;
            }
          }
        : undefined,
  );

  const swiping = held?.mode === 'swipe';
  const shown = swiping ? held.t : aim;
  const things: { y: number; key: string; art: ReactNode }[] = [];
  let shake = '';
  let burst: ReactNode = null;
  let left = rack;
  if (show) {
    const { play, clip } = show;
    const pins = pinsAt(play, clip, rt);
    left = 0;
    for (const p of pins) {
      if (p.age < 0) left |= 1 << p.i;
      things.push({ y: p.y, key: `p${p.i}`, art: <Pin c={c} p={p} /> });
    }
    const b = ballAt(play, clip, rt);
    things.push({
      y: b.y,
      key: 'b',
      art: <BallArt c={c} b={b} color={show.color} hook={play.throw.hook} />,
    });
    if (clip.hit >= 0 && rt >= clip.hit && !calm) {
      const age = rt - clip.hit;
      const at = ballAt(play, clip, clip.hit);
      burst = <Burst c={c} x={at.x} y={at.y + 8} age={age} big={play.knocked >= 6} />;
      if (age < 0.12 && play.knocked >= 4) {
        const a = (1 - age / 0.12) * (play.knocked / 10) * 5;
        shake = `translate(${w / 2} ${h / 2}) scale(1.03) translate(${-w / 2} ${-h / 2}) translate(${(Math.sin(age * 160) * a).toFixed(1)} ${(Math.cos(age * 130) * a).toFixed(1)})`;
      }
    }
  } else {
    for (const p of standing(rack, seed))
      things.push({ y: p.y, key: `p${p.i}`, art: <Pin c={c} p={p} /> });
    if (live)
      things.push({
        y: 0,
        key: 'b',
        art: (
          <BallArt
            c={c}
            b={{ x: aim.at / 10, y: 0, low: 0, sunk: 0 }}
            color={color}
            held={held?.mode === 'move' || swiping}
          />
        ),
      });
  }
  things.sort((a, b) => b.y - a.y);
  const target = live ? meet(shown, rack) : null;
  const controls = show ? show.play.throw : shown;
  const rackSize = clampTo(w * 0.12, 44, 64);

  return (
    <div ref={box} className="bowl-alley">
      <div className="bowl-view" style={{ height: h }}>
        <svg
          className="bowl-lane"
          viewBox={`0 0 ${w} ${h}`}
          role="application"
          aria-label="Bowling lane"
          aria-roledescription="bowling lane"
          tabIndex={live ? 0 : -1}
          data-live={live || undefined}
          data-rolling={show ? true : undefined}
          data-aim={live ? aim.to : undefined}
          data-at={live ? aim.at : undefined}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={(e) => up(e)}
          onPointerCancel={(e) => up(e, true)}
          onLostPointerCapture={(e) => up(e, true)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <g transform={shake || undefined} pointerEvents="none">
            <Alley c={c} />
            {live && <Guide c={c} t={shown} rack={rack} />}
            {show && show.t < 0 && <Guide c={c} t={show.play.throw} rack={show.play.rack} faint />}
            {live && (
              <g
                transform={`translate(${bx} ${by - 11 * bs})`}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {[-1, 1].map((d) => {
                  const o = d * (11 * bs + 12);
                  const p = `M${o} -7l${d * 7} 7l${-d * 7} 7`;
                  return (
                    <g key={d}>
                      <path d={p} stroke="var(--z-ink)" strokeWidth={6} />
                      <path d={p} stroke="#fff" strokeWidth={2.5} />
                    </g>
                  );
                })}
              </g>
            )}
            {things.map((t) => t.y > HEAD - 40 && <g key={t.key}>{t.art}</g>)}
            <Mask c={c} accent={accent} />
            {live && <Handle c={c} t={shown} held={held?.mode === 'aim'} />}
            {things.map((t) => t.y <= HEAD - 40 && <g key={t.key}>{t.art}</g>)}
            {burst}
          </g>
        </svg>
        <div className="bowl-over">
          <Rack rack={left} size={rackSize} />
        </div>
        {!show && (
          <Gauge
            live={live}
            power={controls.power}
            pulling={swiping}
            onPower={(p) => set(edit(latest.current, { power: p }))}
            onFire={() => fire(latest.current)}
          />
        )}
        {children}
      </div>
      <p className="z-hidden" aria-live="polite">
        {live && target
          ? `Aiming ${Math.round(Math.abs(aim.to) / 10)} ${aim.to < 0 ? 'left' : 'right'} of center${target.gutter ? ', into the gutter' : target.pin >= 0 ? `, at pin ${target.pin + 1}` : ''}. Power ${aim.power}.`
          : ''}
      </p>
      <div className="bowl-tools">
        <Hook
          live={live}
          hook={controls.hook}
          onHook={(v) => set(edit(latest.current, { hook: v }))}
          onFire={() => fire(latest.current)}
        />
        <Button primary className="bowl-go" disabled={!live} onClick={() => fire(latest.current)}>
          Bowl
        </Button>
      </div>
    </div>
  );
}

/** A draggable control that reports where along it the pointer is, from 0 to 1. */
function useSlide(live: boolean, upright: boolean, pad: number, on: (v: number) => void) {
  const id = useRef<number | null>(null);
  const read = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = upright
      ? 1 - (e.clientY - r.top - pad) / (r.height - 2 * pad)
      : (e.clientX - r.left - pad) / (r.width - 2 * pad);
    on(clampTo(v, 0, 1));
  };
  const end = (e: PointerEvent) => {
    if (id.current === e.pointerId) id.current = null;
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (!live || e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      id.current = e.pointerId;
      read(e);
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (id.current === e.pointerId && live) read(e);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  };
}

function Gauge({
  live,
  power,
  pulling,
  onPower,
  onFire,
}: {
  live: boolean;
  power: number;
  pulling: boolean;
  onPower: (p: number) => void;
  onFire: () => void;
}) {
  const slide = useSlide(live, true, 12, (v) => onPower(Math.round(v * 100)));
  const heat = power > 82 ? 'hot' : power >= 50 ? 'sweet' : 'soft';
  return (
    <div
      className="bowl-gauge"
      role="slider"
      tabIndex={live ? 0 : -1}
      aria-label="Power"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={power}
      aria-disabled={!live || undefined}
      data-pulling={pulling || undefined}
      data-heat={heat}
      style={{ '--v': power / 100 } as CSSProperties}
      {...slide}
      onKeyDown={(e) => {
        if (!live) return;
        const by = e.shiftKey ? 1 : 5;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onPower(power + by);
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onPower(power - by);
        else if (e.key === 'Home') onPower(0);
        else if (e.key === 'End') onPower(100);
        else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) onFire();
        else return;
        e.preventDefault();
      }}
    >
      <span className="bowl-gauge-track">
        <i className="bowl-gauge-fill" />
        <i className="bowl-gauge-band" />
      </span>
      <i className="bowl-gauge-knob" />
    </div>
  );
}

function Hook({
  live,
  hook,
  onHook,
  onFire,
}: {
  live: boolean;
  hook: number;
  onHook: (v: number) => void;
  onFire: () => void;
}) {
  const slide = useSlide(live, false, 20, (v) => {
    const k = Math.round((v * 2 - 1) * 20) * 5;
    onHook(Math.abs(k) <= 5 ? 0 : k);
  });
  const words = hook === 0 ? 'Straight' : `${Math.abs(hook)} ${hook < 0 ? 'left' : 'right'}`;
  const bend = (hook / 100) * 9;
  return (
    <div className="bowl-hook" data-off={!live || undefined}>
      <span className="bowl-hook-label" aria-hidden="true">
        Hook
      </span>
      <div
        className="bowl-hook-slide"
        role="slider"
        tabIndex={live ? 0 : -1}
        aria-label="Hook"
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={hook}
        aria-valuetext={words}
        aria-disabled={!live || undefined}
        style={{ '--v': (hook + 100) / 200, '--h': hook / 100 } as CSSProperties}
        {...slide}
        onKeyDown={(e) => {
          if (!live) return;
          const by = e.shiftKey ? 5 : 10;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onHook(hook - by);
          else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onHook(hook + by);
          else if (e.key === 'Home') onHook(0);
          else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) onFire();
          else return;
          e.preventDefault();
        }}
      >
        <i className="bowl-hook-fill" />
        <i className="bowl-hook-knob">
          <svg viewBox="-14 -14 28 28" aria-hidden="true">
            <path d={`M${-bend * 0.6} 10Q${-bend * 1.3} -2 ${bend} -9`} />
            <path
              d="M-4.5 4L0 -1L4.5 4"
              transform={`translate(${bend} -9) rotate(${(hook / 100) * 45})`}
            />
          </svg>
        </i>
      </div>
    </div>
  );
}

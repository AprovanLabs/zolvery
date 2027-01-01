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
import { clampTo, useKeys, useRoom, useSoundLoop } from 'zolvery';
import { Alley, BallArt, Burst, Guide, Mask, Nudge, Pin, Rack } from './art';
import { HEAD, type Throw } from './lane';
import type { Play } from './match';
import { ballAt, camera, follow, pinsAt, rollTime, type Show, standing } from './show';
import { charge, edit, LEAST, shift, swing } from './swing';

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

/** A key let go sooner than this, in milliseconds, leaves the meter running. */
const TAP = 200;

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
  mode: '' | 'move' | 'swing';
  pull: number;
  now: Throw;
};

type Charge = { since: number; frame: number; latched: boolean };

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
  const [keyed, setKeyed] = useState(false);
  const charging = useRef<Charge | null>(null);
  const [charged, setCharged] = useState<number | null>(null);
  const fired = useRef(0);
  const latest = useRef(aim);
  latest.current = aim;

  const drop = () => {
    grip.current = null;
    setHeld(null);
  };
  const stop = () => {
    if (charging.current) cancelAnimationFrame(charging.current.frame);
    charging.current = null;
    setCharged(null);
  };
  useEffect(() => {
    if (!live) {
      grip.current = null;
      setHeld(null);
      setKeyed(false);
      if (charging.current) cancelAnimationFrame(charging.current.frame);
      charging.current = null;
      setCharged(null);
    }
  }, [live]);

  const set = (t: Throw) => {
    latest.current = t;
    onAim(t);
  };
  const fire = (t: Throw) => {
    fired.current = performance.now();
    drop();
    stop();
    set(t);
    onBowl?.(t);
  };

  const release = () => {
    const k = charging.current;
    if (k && live) fire(edit(latest.current, { power: charge(performance.now() - k.since) }));
  };
  /** Holding a key fills the meter and letting go bowls. A tap starts it and the next bowls. */
  const press = () => {
    if (charging.current) return release();
    drop();
    setKeyed(true);
    const k: Charge = { since: performance.now(), frame: 0, latched: false };
    charging.current = k;
    const tick = () => {
      setCharged(charge(performance.now() - k.since));
      k.frame = requestAnimationFrame(tick);
    };
    tick();
  };
  const letGo = useRef(release);
  letGo.current = release;
  useEffect(() => {
    const lift = (e: KeyboardEvent) => {
      const k = charging.current;
      if (!k || k.latched || (e.key !== 'Enter' && e.key !== ' ')) return;
      if (performance.now() - k.since < TAP) k.latched = true;
      else letGo.current();
    };
    const lose = () => {
      if (charging.current) cancelAnimationFrame(charging.current.frame);
      charging.current = null;
      setCharged(null);
    };
    addEventListener('keyup', lift);
    addEventListener('blur', lose);
    return () => {
      removeEventListener('keyup', lift);
      removeEventListener('blur', lose);
      if (charging.current) cancelAnimationFrame(charging.current.frame);
    };
  }, []);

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
  // Gestures read against the settled view, even while the camera glides back.
  const home = camera(w, h);

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (show) {
      if (performance.now() - fired.current > 700) onSkip?.();
      return;
    }
    if (!live || e.button !== 0 || grip.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    stop();
    setKeyed(false);
    const [x, y] = local(e);
    grip.current = { id: e.pointerId, x, y, from: aim, mode: '', pull: 0, now: aim };
  };

  const track = (e: PointerEvent<SVGSVGElement>) => {
    const g = grip.current!;
    const [x, y] = local(e);
    const dx = x - g.x;
    const dy = y - g.y;
    if (!g.mode && Math.hypot(dx, dy) > 10) {
      if (-dy > Math.abs(dx) * 0.8) g.mode = 'swing';
      else if (Math.abs(dx) > Math.abs(dy)) g.mode = 'move';
    }
    if (g.mode === 'move') g.now = shift(g.from, g.from.at / 10 + dx / home.at(0, 0)[2]);
    else if (g.mode === 'swing') {
      const s = swing(home, g.from, rack, dx, dy);
      g.pull = s.pull;
      g.now = s.t;
    }
    return g;
  };

  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (grip.current?.id !== e.pointerId) return;
    const g = track(e);
    if (!g.mode) return;
    if (g.mode === 'move') set(g.now);
    setHeld({ mode: g.mode, pull: g.pull, t: g.now });
  };

  const up = (e: PointerEvent<SVGSVGElement>, cancel = false) => {
    if (grip.current?.id !== e.pointerId) return;
    const g = cancel ? grip.current : track(e);
    drop();
    if (cancel || !live) return;
    if (g.mode === 'swing') {
      if (g.pull >= LEAST) fire(g.now);
    } else if (!g.mode) {
      // A tap beside the ball moves it there.
      const [, fy, fs] = home.at(0, 0);
      if (g.y > fy - 30 * fs) set(shift(g.from, home.xAt(g.x, 0)));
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
          else if (k === 'a') set(shift(t, t.at / 10 - 4 * fine));
          else if (k === 'd') set(shift(t, t.at / 10 + 4 * fine));
          else if (k === 'q') set(edit(t, { hook: t.hook - 10 }));
          else if (k === 'e') set(edit(t, { hook: t.hook + 10 }));
          else if (k === 'Enter' || k === ' ') press();
          else if (k === 'Escape' && (charging.current || grip.current)) {
            stop();
            drop();
          } else return;
          setKeyed(true);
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

  const swinging = held?.mode === 'swing' && held.pull >= LEAST;
  const shown = swinging ? held.t : aim;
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
            held={held?.mode === 'move' || swinging}
          />
        ),
      });
  }
  things.sort((a, b) => b.y - a.y);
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
          data-aim={live ? shown.to : undefined}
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
            {live && (swinging || keyed) && <Guide c={c} t={shown} />}
            {show && show.t < 0 && <Guide c={c} t={show.play.throw} faint />}
            {live && !swinging && !keyed && (
              <>
                <Nudge c={c} at={aim.at / 10} />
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
              </>
            )}
            {things.map((t) => t.y > HEAD - 40 && <g key={t.key}>{t.art}</g>)}
            <Mask c={c} accent={accent} />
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
            power={swinging ? held.t.power : (charged ?? 0)}
            pulling={swinging || charged !== null}
          />
        )}
        {children}
      </div>
      <p className="z-hidden" aria-live="polite">
        {live && keyed
          ? `Aiming ${Math.round(Math.abs(aim.to) / 10)} ${aim.to < 0 ? 'left' : 'right'} of center. ${charged !== null ? 'Let go to bowl.' : 'Hold Enter for power.'}`
          : ''}
      </p>
      <div className="bowl-tools">
        <Hook
          live={live}
          hook={controls.hook}
          onHook={(v) => set(edit(latest.current, { hook: v }))}
          onPress={press}
        />
      </div>
    </div>
  );
}

/** A draggable control that reports where along it the pointer is, from 0 to 1. */
function useSlide(live: boolean, pad: number, on: (v: number) => void) {
  const id = useRef<number | null>(null);
  const read = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    on(clampTo((e.clientX - r.left - pad) / (r.width - 2 * pad), 0, 1));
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

function Gauge({ live, power, pulling }: { live: boolean; power: number; pulling: boolean }) {
  const heat = power > 82 ? 'hot' : power >= 50 ? 'sweet' : 'soft';
  return (
    <div
      className="bowl-gauge"
      role="img"
      aria-label={`Power ${power}`}
      data-power={power}
      data-off={!live || undefined}
      data-pulling={pulling || undefined}
      data-heat={heat}
      style={{ '--v': power / 100 } as CSSProperties}
    >
      <span className="bowl-gauge-track">
        <i className="bowl-gauge-fill" />
        <i className="bowl-gauge-band" />
      </span>
    </div>
  );
}

function Hook({
  live,
  hook,
  onHook,
  onPress,
}: {
  live: boolean;
  hook: number;
  onHook: (v: number) => void;
  onPress: () => void;
}) {
  const slide = useSlide(live, 20, (v) => {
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
          else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) onPress();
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

// Draws highlights over the game frame and brings them into view.
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { locate, type Placed, type Sighting } from 'zolvery/locate';
import { locatorIn } from '../app/locate';
import { still } from '../app/motion';
import type { Choice } from './choices';
import type { Aim, Control } from './control';
import {
  arrange,
  arrangeAll,
  arrowPath,
  type Drawing,
  isDark,
  numberAt,
  outline,
  spotsOf,
  tellsAll,
  union,
} from './marks';
import { reveal, stageOf } from './room';
import './marks.css';

/** How long a frame has to answer. Frames built before this never do. */
const PATIENCE = 1200;
/** How long the pill waits to learn whether the board can show its choices. */
const HURRY = 500;

function draw(list: Choice[], seen: Sighting, ask: boolean, all?: boolean): Drawing {
  const m = list.find((c) => c.touch)?.touch?.m;
  if (!m) return { marks: [] };
  try {
    const find = locate(m.frame, m.seen, seen);
    const found = list.map((c) => (c.touch ? find(c.touch.a, c.touch.targets, c.touch.set) : null));
    return all ? arrangeAll(found) : arrange(found, ask);
  } catch {
    return { marks: [] };
  }
}

/** Whether every choice in `list` can be pointed out in the frame inside `stage`. */
export async function pointsAt(stage: Element | null | undefined, list: Choice[], ask: boolean) {
  const found = locatorIn(stage);
  if (!found || !list.every((c) => c.touch)) return false;
  const seen = await found.ask.look(HURRY);
  return !!seen && tellsAll(draw(list, seen, ask, !ask), list.length, ask);
}

interface Shown {
  id: number;
  aim: Aim;
  d: Drawing;
  at: Map<number, Placed | null>;
  gone?: boolean;
  /** The option that played. */
  landed?: number;
}

const none = () => () => {};
const boxOf = (s: Shown, spots: number[]) => union(spots.map((i) => s.at.get(i)));

const styleOf = (p: Placed, more: Record<string, string> = {}) => {
  const o = outline(p);
  return {
    left: o.x,
    top: o.y,
    width: o.w,
    height: o.h,
    borderRadius: o.r,
    rotate: p.turn ? `${p.turn}deg` : undefined,
    '--s': `${o.s}px`,
    '--r': `${o.r}px`,
    ...more,
  } as CSSProperties;
};

function Layer({ s, chosen }: { s: Shown; chosen?: number }) {
  const marks = s.d.marks.flatMap((m) => {
    const p = boxOf(s, m.spots);
    return p
      ? [{ m, p, faded: (chosen !== undefined && m.n && m.of !== chosen) || undefined }]
      : [];
  });
  const a = s.d.arrow && boxOf(s, s.d.arrow.from);
  const z = s.d.arrow && boxOf(s, s.d.arrow.to);
  const path = a && z && arrowPath(a, z);
  return (
    <>
      <div data-gone={s.gone || undefined}>
        {marks.map(({ m, p, faded }) => (
          <div
            key={m.spots.join()}
            className="voice-mark"
            data-to={m.to || undefined}
            data-soft={s.aim.all || undefined}
            data-dark={isDark(p.light) || undefined}
            data-faded={faded}
            style={styleOf(p, { '--lag': `${m.lag}ms` })}
          >
            <i />
            <i />
          </div>
        ))}
        {path && a && z && (
          <svg
            className="voice-arrow"
            data-dark={isDark((a.light + z.light) / 2) || undefined}
            aria-hidden="true"
          >
            {[0, 1].map((k) => (
              <g key={k}>
                <path d={path.line} pathLength={1} />
                <path d={path.head} />
              </g>
            ))}
          </svg>
        )}
        {marks.map(({ m, p, faded }) => {
          if (!m.n) return null;
          const n = numberAt(p);
          return (
            <div
              key={m.n}
              className="voice-num"
              data-faded={faded}
              style={{ left: n.x, top: n.y, '--lag': `${m.lag}ms` } as CSSProperties}
            >
              {m.n}
            </div>
          );
        })}
      </div>
      {s.landed !== undefined &&
        marks
          .filter(({ m }) => m.lands && m.of === s.landed)
          .map(({ m, p }) => (
            <div key={m.spots.join()} style={{ position: 'absolute', ...styleOf(p) }}>
              <div
                className="voice-ripple"
                data-dark={isDark(p.light) || undefined}
                style={{ inset: 0, borderRadius: 'inherit' }}
              />
            </div>
          ))}
    </>
  );
}

export function Marks({
  control,
  dock,
}: {
  control: Control | null;
  dock: RefObject<HTMLElement | null>;
}) {
  const aim = useSyncExternalStore(control?.subscribe ?? none, () => control?.aim() ?? null);
  const face = useSyncExternalStore(control?.subscribe ?? none, () => control?.get() ?? null);
  const [layers, setLayers] = useState<Shown[]>([]);
  const [home, setHome] = useState<HTMLElement | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const live = useRef<Shown | null>(null);
  const stop = useRef(() => {});
  const count = useRef(0);

  /** Keeps the layer over the frame. */
  const follow = useRef(() => {});
  follow.current = () => {
    const el = layer.current;
    const f = frame.current;
    if (!el || !f) return;
    const r = f.getBoundingClientRect();
    const o = el.getBoundingClientRect();
    const [x, y, k] = (el.dataset.at ?? '0,0,1').split(',').map(Number);
    const nx = x + r.left - o.left;
    const ny = y + r.top - o.top;
    // The frame may be drawn smaller to fit above the pill.
    const nk = f.offsetWidth ? r.width / f.offsetWidth : 1;
    if (Math.abs(nx - x) > 0.2 || Math.abs(ny - y) > 0.2 || Math.abs(nk - k) > 0.001) {
      el.dataset.at = `${nx},${ny},${nk}`;
      el.style.translate = `${nx}px ${ny}px`;
      el.style.scale = Math.abs(nk - 1) > 0.001 ? `${nk}` : '';
      el.style.setProperty('--k', `${nk}`);
    }
  };

  useEffect(() => {
    const list = aim?.list;
    const end = (landed?: number) => {
      stop.current();
      stop.current = () => {};
      const s = live.current;
      live.current = null;
      follow.current();
      if (!s) return;
      setLayers((l) => l.map((x) => (x.id === s.id ? { ...s, gone: true, landed } : x)));
      setTimeout(
        () => setLayers((l) => l.filter((x) => x.id !== s.id)),
        landed !== undefined && !still() ? 520 : 220,
      );
    };
    if (aim?.played !== undefined) {
      // The ripple leaves from where the target was before the move.
      return end(live.current?.aim.list === list ? aim.played : undefined);
    }
    if (live.current) end();
    stop.current();
    if (!aim || !list?.some((c) => c.touch)) return;
    const found = locatorIn(dock.current?.previousElementSibling);
    if (!found) return;
    let on = true;
    let drop = () => {};
    let back: (() => void) | undefined;
    stop.current = () => {
      on = false;
      drop();
      back?.();
      back = undefined;
    };
    void found.ask.look(PATIENCE).then((seen) => {
      if (!on || !seen) return;
      const d = draw(list, seen, aim.ask, aim.all);
      const spots = spotsOf(d);
      if (!spots.length) return;
      const id = ++count.current;
      frame.current = found.iframe;
      // Inside the scrolling space, highlights scroll and clip with the game.
      setHome(stageOf(found.iframe) ?? dock.current?.parentElement ?? null);
      drop = found.ask.hold(spots, (at) => {
        if (!on) return;
        const s: Shown = { id, aim, d, at: new Map(spots.map((k, i) => [k, at[i]])) };
        live.current = s;
        const boxes = d.marks.flatMap((m) => boxOf(s, m.spots) ?? []);
        if (!back && boxes.length) back = reveal(found.iframe, boxes);
        setLayers((l) => [...l.filter((x) => x.id !== id), s]);
        follow.current();
      });
    });
  }, [aim, dock]);

  useEffect(
    () => () => {
      stop.current();
      live.current = null;
    },
    [],
  );

  const any = layers.length > 0;
  useEffect(() => {
    if (!any) return;
    let raf = 0;
    const tick = () => {
      follow.current();
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [any]);

  if (!home || !any) return null;
  const chosen = face?.kind === 'ask' ? face.chosen : undefined;
  return createPortal(
    <div ref={layer} className="voice-marks" aria-hidden="true">
      {layers.map((s) => (
        <Layer key={s.id} s={s} chosen={s.gone ? undefined : chosen} />
      ))}
    </div>,
    home,
  );
}

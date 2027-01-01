// Draws highlights over the game frame and keeps the pill off them.
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { locate, type Placed } from 'zolvery/locate';
import { locatorIn } from '../app/locate';
import { still } from '../app/motion';
import type { Aim, Control } from './control';
import {
  arrange,
  arrowPath,
  type Drawing,
  isDark,
  liftFor,
  numberAt,
  outline,
  spotsOf,
  union,
} from './marks';
import './marks.css';

/** How long a frame has to answer. Frames built before this never do. */
const PATIENCE = 1200;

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

/** Moves the pill clear of the targets, in pixels of the frame. */
function dodge(dock: HTMLElement, frame: HTMLIFrameElement, boxes: Placed[]) {
  const hold = dock.querySelector<HTMLElement>('.voice-hold');
  const pill = hold?.querySelector<HTMLElement>('.voice-face');
  if (!hold || !pill) return;
  let up = 0;
  if (boxes.length) {
    const f = frame.getBoundingClientRect();
    const h = hold.getBoundingClientRect();
    const was = Number(hold.dataset.lift ?? 0);
    const form = hold.querySelector<HTMLElement>('form');
    const w = Math.max(pill.offsetWidth, form?.offsetWidth ?? 0);
    const tall = Math.max(pill.offsetHeight, h.height);
    const bar = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
    up = liftFor(
      { x: h.left + h.width / 2 - w / 2, y: h.top + was, w, h: tall },
      boxes.map((b) => ({ x: f.left + b.x, y: f.top + b.y - 6, w: b.w, h: b.h + 6 })),
      Math.max(0, Math.min(bar, 80)) + 8,
    );
  }
  if (up === Number(hold.dataset.lift ?? 0)) return;
  hold.dataset.lift = String(up);
  hold.style.translate = up ? `0 ${-up}px` : '';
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

  useEffect(() => setHome(dock.current?.parentElement ?? null), [dock]);

  /** Keeps the layer over the frame and the pill clear of what it shows. */
  const follow = useRef(() => {});
  follow.current = () => {
    const el = layer.current;
    const f = frame.current;
    const d = dock.current;
    if (!el || !f || !d) return;
    const r = f.getBoundingClientRect();
    const o = el.getBoundingClientRect();
    const [x, y] = (el.dataset.at ?? '0,0').split(',').map(Number);
    const nx = x + r.left - o.left;
    const ny = y + r.top - o.top;
    if (Math.abs(nx - x) > 0.2 || Math.abs(ny - y) > 0.2) {
      el.dataset.at = `${nx},${ny}`;
      el.style.translate = `${nx}px ${ny}px`;
    }
    const s = live.current;
    dodge(d, f, s ? s.d.marks.flatMap((m) => boxOf(s, m.spots) ?? []) : []);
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
    stop.current = () => {
      on = false;
      drop();
    };
    void found.ask.look(PATIENCE).then((seen) => {
      if (!on || !seen) return;
      const m = list.find((c) => c.touch)!.touch!.m;
      let d: Drawing;
      try {
        const find = locate(m.frame, m.seen, seen);
        d = arrange(
          list.map((c) => (c.touch ? find(c.touch.a, c.touch.targets, c.touch.set) : null)),
          aim.ask,
        );
      } catch {
        return;
      }
      const spots = spotsOf(d);
      if (!spots.length) return;
      const id = ++count.current;
      frame.current = found.iframe;
      drop = found.ask.hold(spots, (at) => {
        if (!on) return;
        const s: Shown = { id, aim, d, at: new Map(spots.map((k, i) => [k, at[i]])) };
        live.current = s;
        setLayers((l) => [...l.filter((x) => x.id !== id), s]);
        follow.current();
      });
    });
  }, [aim, dock]);

  useEffect(
    () => () => {
      stop.current();
      live.current = null;
      const f = frame.current;
      if (f && dock.current) dodge(dock.current, f, []);
    },
    [dock],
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

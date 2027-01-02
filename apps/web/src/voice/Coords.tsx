// Draws quiet row, column, and point labels over the board while voice is on.
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  coordMemory,
  coordsOf,
  type Edges,
  type Coords as Labels,
  mayHaveCoords,
} from 'zolvery/locate';
import { locatorIn } from '../app/locate';
import type { Control } from './control';
import { isDark } from './marks';
import { overlay, stageOf } from './room';
import './marks.css';

const PATIENCE = 1500;
/** How long the board gets to settle after a move. */
const SETTLE = 250;
/** Most extra room made beside the frame. */
const WIDEST = 24;

interface Shown {
  frame: HTMLIFrameElement;
  c: Labels;
  dx: number;
  dy: number;
}

/** The room beside and above a frame that labels can use. */
function edgesOf(f: HTMLIFrameElement): Edges {
  const r = f.getBoundingClientRect();
  const k = f.offsetWidth ? r.width / f.offsetWidth : 1;
  const stage = stageOf(f);
  const box = stage?.getBoundingClientRect() ?? { left: 0, right: innerWidth, top: -scrollY };
  const top = stage ? r.top - box.top + stage.scrollTop : r.top - box.top;
  return {
    left: Math.max(0, (r.left - box.left) / k),
    right: Math.max(0, (box.right - r.right) / k),
    top: Math.max(0, top / k),
    bottom: 0,
  };
}

function makeRoom(f: HTMLIFrameElement, left: number, top: number) {
  const box = f.parentElement;
  if (!box) return;
  box.toggleAttribute('data-coords', left > 0 || top > 0);
  box.style.setProperty('--coords-left', `${left}px`);
  box.style.setProperty('--coords-top', `${top}px`);
  if (!left && !top) {
    box.style.removeProperty('--coords-left');
    box.style.removeProperty('--coords-top');
  }
}

export function Coords({
  control,
  dock,
}: {
  control: Control | null;
  dock: RefObject<HTMLElement | null>;
}) {
  const [shown, setShown] = useState<Shown | null>(null);
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!control) return;
    const memory = coordMemory();
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let drop = () => {};
    let frame: HTMLIFrameElement | null = null;
    let room = { left: 0, top: 0 };
    let size = '';
    let turn = 0;
    let misses = 0;

    const sizeOf = (f: HTMLIFrameElement) => `${f.offsetWidth}x${f.offsetHeight}`;
    const later = (ms = SETTLE) => {
      clearTimeout(timer);
      timer = setTimeout(() => void look(), ms);
    };
    const sizes = new ResizeObserver(() => {
      if (frame && sizeOf(frame) !== size) later();
    });
    const clear = () => {
      drop();
      drop = () => {};
      setShown(null);
    };

    async function look() {
      const mine = ++turn;
      const m = await control!.moment();
      if (!live || mine !== turn) return;
      if (!m) return clear();
      if (!mayHaveCoords(m.seen)) return clear();
      const found = locatorIn(dock.current?.previousElementSibling);
      if (!found) {
        if (misses++ < 40) later(400);
        return;
      }
      const ask = found.ask.side;
      if (!ask) return;
      if (frame !== found.iframe) {
        if (frame) makeRoom(frame, 0, 0);
        frame = found.iframe;
        room = { left: 0, top: 0 };
        sizes.disconnect();
        sizes.observe(frame);
      }
      const f = found.iframe;
      drop();
      const seen = await ask.look(PATIENCE);
      if (!live || mine !== turn) return;
      if (!seen) {
        if (misses++ < 3) later(800);
        return;
      }
      misses = 0;
      size = sizeOf(f);
      let c: Labels;
      try {
        c = coordsOf(m.frame, m.seen, seen, memory, edgesOf(f));
      } catch {
        return clear();
      }
      const edges = edgesOf(f);
      // Room is made once and kept for the rest of the match.
      const more = (side: 'left' | 'top') =>
        c.need[side] > edges[side] + 0.5
          ? Math.min(WIDEST, room[side] + Math.ceil(c.need[side] - edges[side]) + 2)
          : room[side];
      const next = { left: more('left'), top: more('top') };
      if (next.left !== room.left || next.top !== room.top) {
        room = next;
        makeRoom(f, room.left, room.top);
        later(200);
        return;
      }
      if (!c.labels.length) return clear();
      const now: Shown = { frame: f, c, dx: 0, dy: 0 };
      setShown(now);
      drop = ask.hold(c.anchors, (at) => {
        if (!live || mine !== turn) return;
        const moves = at.flatMap((p, i) => {
          const was = seen.spots[c.anchors[i]];
          return p ? [{ dx: p.x - was.x, dy: p.y - was.y, same: Math.abs(p.w - was.w) < 3 }] : [];
        });
        const [a] = moves;
        if (
          !a ||
          moves.length < at.length ||
          moves.some((b) => !b.same || Math.abs(b.dx - a.dx) > 3 || Math.abs(b.dy - a.dy) > 3)
        ) {
          // The board was laid out anew.
          if (!a) setShown(null);
          later();
          return;
        }
        const still = Math.abs(a.dx) < 1.5 && Math.abs(a.dy) < 1.5;
        setShown(still ? now : { ...now, dx: a.dx, dy: a.dy });
      });
    }

    const off = control.onMove(() => later());
    later(100);
    return () => {
      live = false;
      off();
      clearTimeout(timer);
      sizes.disconnect();
      drop();
      if (frame) makeRoom(frame, 0, 0);
      setShown(null);
    };
  }, [control, dock]);

  const frame = shown?.frame;
  const [home, setHome] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!frame) return;
    let raf = 0;
    let at: HTMLElement | null | undefined;
    const tick = () => {
      const h = stageOf(frame) ?? dock.current?.parentElement ?? null;
      if (h !== at) {
        at = h;
        setHome(h);
      }
      overlay(layer.current, frame);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [frame, dock]);
  useLayoutEffect(() => {
    if (home && frame) overlay(layer.current, frame);
  }, [home, frame]);

  if (!shown || !home) return null;
  return createPortal(
    <div ref={layer} className="voice-coords" aria-hidden="true">
      <div
        data-dark={isDark(shown.c.light) || undefined}
        style={{ translate: `${shown.dx}px ${shown.dy}px` }}
      >
        {shown.c.labels.map((l) => (
          <span
            key={`${l.at}${l.x},${l.y}`}
            className="voice-coord"
            data-at={l.tag ? 'tag' : l.at}
            style={{ left: l.x, top: l.y }}
          >
            {l.text}
          </span>
        ))}
      </div>
    </div>,
    home,
  );
}

import {
  type KeyboardEvent,
  memo,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { Scene } from '../api';
import {
  DRAWING,
  type Drawing,
  type DrawingLimits,
  type DrawingStroke,
  unpack,
} from '../play/drawing';
import { penWidth } from '../play/outline';
import { dropDraft, keepDraft, keptDraft } from '../view/drafts';
import { useRoom } from '../view/room';
import { cx, vars } from './base';
import { Ink, inkBox, rawPath, strokePath } from './ink';
import { ToolButton } from './puzzle';
import { SceneShapes } from './scene';

export interface SketchPadOptions extends DrawingLimits {
  /**
   * Width over height, from 0.4 to 2.5. Defaults to 1, a square. `fill` takes
   * the shape of the space the pad is given, for drawings made on one device.
   */
  aspect?: number | 'fill';
  /** The drawing lasts until `key` changes, such as the round. Other players' moves leave it alone. */
  key?: string | number;
  /** A drawing to start from, such as a saved draft. Read when the pad starts or `key` changes. */
  initial?: Drawing | null;
  /** Hears the drawing after each stroke, undo, and clear. */
  onChange?: (drawing: Drawing) => void;
  /**
   * Hears the stroke under way each time it grows, and null when it ends,
   * before `onChange`. Its points are finer than the finished stroke's.
   */
  onStroke?: (stroke: DrawingStroke | null) => void;
  /** Starts with the thick pen. */
  thick?: boolean;
  /**
   * Names the drawing so it outlives a reload of an online match. Pads with a
   * `key` keep theirs as `sketch` by default. Give each pad its own name when
   * a view has several, or false to keep none.
   */
  keep?: string | false;
}

/** A drawing in progress, from `useSketchPad`. */
export interface SketchPadState {
  /** The finished strokes so far. */
  drawing: Drawing;
  /** Nothing is drawn. */
  empty: boolean;
  /** No more fits until the player undoes or clears. */
  full: boolean;
  /** Finishes a stroke still under way and returns the drawing. Use it when sending. */
  take: () => Drawing;
  undo: () => void;
  /** Wipes the drawing. Undo brings it back. */
  clear: () => void;
  /** Starts over on blank paper, without history. */
  reset: () => void;
}

const inks = new WeakMap<SketchPadState, Ink>();

/**
 * Holds a drawing while the player makes it. Pass the result to
 * `<SketchPad pad>` and send `pad.take()` in a move. It outlives the pad
 * being hidden.
 */
export function useSketchPad(options: SketchPadOptions = {}): SketchPadState {
  const { key, aspect, size, strokes, keep = key === undefined ? false : 'sketch' } = options;
  const name = keep === false ? null : `pad:${keep}`.slice(0, 100);
  const at = key ?? '';
  const id = `${typeof key}:${key}:${aspect}:${size}:${strokes}:${name}`;
  const held = useRef<{ id: string; ink: Ink } | null>(null);
  if (held.current?.id !== id) {
    const kept = name === null ? undefined : keptDraft(name, at);
    const initial = typeof kept === 'string' ? kept : options.initial;
    held.current = { id, ink: new Ink({ ...options, initial }, held.current?.ink) };
  }
  const ink = held.current.ink;
  ink.onStroke = options.onStroke;
  ink.onChange =
    name === null
      ? options.onChange
      : (d) => {
          if (ink.empty && !options.initial) dropDraft(name, at);
          else keepDraft(name, at, d);
          options.onChange?.(d);
        };
  useSyncExternalStore(ink.subscribe, ink.read, ink.read);
  const state: SketchPadState = {
    drawing: ink.drawing,
    empty: ink.empty,
    full: !!ink.full,
    take: ink.take,
    undo: ink.undo,
    clear: ink.clear,
    reset:
      name === null
        ? ink.reset
        : () => {
            dropDraft(name, at);
            ink.reset();
          },
  };
  inks.set(state, ink);
  return state;
}

const Mark = memo(function Mark({ stroke }: { stroke: DrawingStroke }) {
  return <path d={strokePath(stroke.points)} strokeWidth={penWidth(stroke)} />;
});

/**
 * Shows a finished drawing on paper. It takes the width it is given. Set a
 * height in CSS to fit it in a box.
 */
export function DrawingView({
  drawing,
  label = 'Drawing',
  crop,
  bare,
  className,
}: {
  drawing: Drawing;
  /** What the drawing shows, for screen readers. */
  label?: string;
  /** Zooms in on the ink, for thumbnails. */
  crop?: boolean;
  /** Leaves out the paper's frame. */
  bare?: boolean;
  className?: string;
}) {
  const shape = useMemo(
    () => unpack(drawing) ?? { width: DRAWING.side, height: DRAWING.side, strokes: [] },
    [drawing],
  );
  const box = crop ? inkBox(shape) : [0, 0, shape.width, shape.height];
  return (
    <svg
      className={cx('z-drawing', className)}
      data-bare={bare || undefined}
      viewBox={box.join(' ')}
      style={vars({ '--z-ratio': r3(box[2] / box[3]) })}
      role="img"
      aria-label={label}
    >
      {shape.strokes.map((s, i) => (
        <Mark key={i} stroke={s} />
      ))}
    </svg>
  );
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const KEY_STEP = 6;
/** Height of the tools and the gap above them. */
const TOOLS = 52;
/** Width the tools need on one row. */
const TOOLS_WIDE = 300;

/**
 * Paper for freehand drawing by finger, pen, or mouse, with a thin and a
 * thick pen, undo, and clear. Arrow keys move a pen and Space lowers and
 * lifts it. `children` lie over the paper.
 */
export function SketchPad({
  pad,
  locked,
  hint,
  label = 'Drawing pad',
  height,
  marks,
  tools = true,
  className,
  children,
}: {
  /** From `useSketchPad`. */
  pad: SketchPadState;
  /** Shows the drawing and takes no input. */
  locked?: boolean;
  /** Shown on empty paper. */
  hint?: string;
  label?: string;
  /** Most pixels the pad takes with its tools. By default it leaves room for a prompt and buttons. */
  height?: number;
  /** Shapes over the paper that the pen draws through, in the drawing's units. */
  marks?: Scene;
  /** False leaves out the pens, undo, and clear, for a game with controls of its own. */
  tools?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const ink = inks.get(pad)!;
  useSyncExternalStore(ink.subscribe, ink.read, ink.read);
  const room = useRoom();
  const area = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const line = useRef<SVGPathElement>(null);
  const pointer = useRef<number | null>(null);
  const pen = useRef(false);
  const [inking, setInking] = useState(false);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const fills = ink.fills;

  useLayoutEffect(() => {
    if (!fills) return;
    const el = area.current!;
    const fit = () => ink.fit(el.clientWidth, el.clientHeight);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ink, fills]);

  const paint = () => {
    const el = line.current;
    if (!el) return;
    el.setAttribute('d', ink.live ? rawPath(ink.live.points) : '');
    if (ink.live) el.setAttribute('stroke-width', String(penWidth(ink.live)));
  };
  const finish = () => {
    pointer.current = null;
    ink.end();
    paint();
    setInking(false);
  };
  const finishNow = useRef(finish);
  finishNow.current = finish;

  useEffect(() => {
    if (locked) finishNow.current();
  }, [locked]);
  useEffect(() => {
    // The game may take or reset the drawing in the middle of a stroke.
    const stop = ink.subscribe(() => {
      if (ink.live) return;
      pointer.current = null;
      line.current?.setAttribute('d', '');
      setInking(false);
    });
    return () => {
      stop();
      pointer.current = null;
      ink.end();
      setInking(false);
    };
  }, [ink]);
  useEffect(() => {
    if (locked) return;
    const undo = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (e.key.toLowerCase() !== 'z') return;
      if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea, [contenteditable]'))
        return;
      e.preventDefault();
      ink.undo();
    };
    addEventListener('keydown', undo);
    return () => removeEventListener('keydown', undo);
  }, [ink, locked]);

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const m = svg.current!.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  };
  const start = (x: number, y: number) => {
    if (locked || !ink.begin(x, y)) return false;
    paint();
    setInking(true);
    return true;
  };

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (locked || e.button !== 0) return;
    if (e.pointerType === 'pen') {
      // A resting palm may have touched first.
      if (!pen.current && pointer.current !== null) {
        ink.drop();
        pointer.current = null;
      }
      pen.current = true;
    } else if (pen.current && e.pointerType === 'touch') return;
    if (pointer.current !== null) return;
    e.preventDefault();
    if (ink.live) finish();
    setCursor(null);
    if (!start(...at(e))) {
      paint();
      setInking(false);
      return;
    }
    pointer.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerId !== pointer.current) return;
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    let grew = false;
    for (const one of all.length ? all : [e.nativeEvent]) if (ink.move(...at(one))) grew = true;
    if (grew) paint();
  };
  const up = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerId === pointer.current) finish();
  };

  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (locked || e.ctrlKey || e.metaKey || e.altKey) return;
    const here: [number, number] = cursor ?? [ink.width / 2, ink.height / 2];
    const dir = ARROWS[e.key];
    if (dir) {
      e.preventDefault();
      const k = e.shiftKey ? KEY_STEP * 5 : KEY_STEP;
      const next: [number, number] = [
        Math.max(0, Math.min(ink.width, here[0] + dir[0] * k)),
        Math.max(0, Math.min(ink.height, here[1] + dir[1] * k)),
      ];
      setCursor(next);
      if (pointer.current === null && ink.move(...next)) paint();
    } else if (e.key === ' ') {
      e.preventDefault();
      if (e.repeat || pointer.current !== null) return;
      setCursor(here);
      if (ink.live) finish();
      else start(...here);
    } else if (e.key === 'Escape' && ink.live && pointer.current === null) {
      e.preventDefault();
      finish();
    }
  };

  const most = height ?? Math.max(340, room.height - 200);
  const ratio = ink.width / ink.height;
  const wide = Math.round(Math.max(120, most - (tools ? TOOLS : 0)) * ratio);
  const style = fills
    ? height
      ? { height }
      : undefined
    : {
        ...vars({ '--z-ratio': r3(ratio), '--z-paper-width': `${wide}px` }),
        maxWidth: tools ? Math.max(wide, TOOLS_WIDE) : wide,
      };

  return (
    <div
      className={cx('z-sketchpad', className)}
      data-locked={locked || undefined}
      data-fill={fills || undefined}
      data-beside={
        (fills && tools && (room.landscape || (!room.portrait && room.height < 480))) || undefined
      }
      style={style}
    >
      <div className="z-sketchpad-paper" ref={area} data-full={ink.full || undefined}>
        <svg
          ref={svg}
          className="z-drawing"
          data-bare
          viewBox={`0 0 ${ink.width} ${ink.height}`}
          role="application"
          aria-roledescription="drawing pad"
          aria-label={`${label}. Arrow keys move the pen and Space lowers or lifts it.`}
          aria-disabled={locked || undefined}
          tabIndex={locked ? -1 : 0}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onLostPointerCapture={up}
          onKeyDown={key}
          onBlur={() => {
            if (pointer.current === null && ink.live) finish();
            setCursor(null);
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {ink.strokes.map((s, i) => (
            <Mark key={i} stroke={s} />
          ))}
          <path ref={line} />
          {marks && (
            <g pointerEvents="none">
              <SceneShapes scene={marks} t={marks.time ?? 0} />
            </g>
          )}
          {cursor && !locked && (
            <circle
              className="z-sketchpad-cursor"
              cx={cursor[0]}
              cy={cursor[1]}
              r={8}
              data-down={inking || undefined}
            />
          )}
        </svg>
        {hint && ink.empty && !inking && <p className="z-sketchpad-hint">{hint}</p>}
        {ink.full === 'ink' && !locked && (
          <p className="z-sketchpad-full" role="status">
            Out of ink. Undo or clear to keep drawing.
          </p>
        )}
        {children && <div className="z-sketchpad-over">{children}</div>}
      </div>
      {tools && (
        <fieldset className="z-sketchpad-tools" aria-label="Drawing tools" disabled={locked}>
          {[false, true].map((thick) => (
            <ToolButton
              key={String(thick)}
              className="z-sketchpad-pen"
              aria-label={thick ? 'Thick line' : 'Thin line'}
              title={thick ? 'Thick line' : 'Thin line'}
              aria-pressed={ink.thick === thick}
              onClick={() => ink.setThick(thick)}
            >
              <i data-thick={thick || undefined} />
            </ToolButton>
          ))}
          <ToolButton tool="undo" disabled={!ink.canUndo} onClick={ink.undo} />
          <ToolButton tool="clear" disabled={ink.empty} onClick={ink.clear} />
        </fieldset>
      )}
    </div>
  );
}

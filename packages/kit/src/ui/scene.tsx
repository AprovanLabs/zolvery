// Draws scenes. Styled inline, so the app around games draws them the same way.
import {
  memo,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Scene, ScenePaint, SceneShape } from '../api';
import { unpack } from '../play/drawing';
import { curves, lookOf, offsetAt, paintOf, sceneProblem, showsAt } from '../play/scene';
import { cx } from './base';
import { penWidth, strokePath } from './ink';
import { still } from './motion';

const r1 = (v: number) => Math.round(v * 10) / 10;

function pathOf(p: readonly number[], closed = false, smooth = false) {
  let d = `M${p[0]} ${p[1]}`;
  if (smooth && p.length > 4) {
    const c = curves(p, closed);
    for (let i = 0; i < c.length; i += 6)
      d += `C${c
        .slice(i, i + 6)
        .map(r1)
        .join(' ')}`;
  } else for (let i = 2; i < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`;
  return closed ? `${d}Z` : d;
}

const Body = memo(function Body({ scene, shape: h }: { scene: Scene; shape: SceneShape }) {
  const { fill, line, width } = lookOf(scene, h);
  const color = (p?: ScenePaint) => (p ? paintOf(p, scene.accent) : 'none');
  const paint = {
    fill: color(fill),
    stroke: color(line),
    strokeWidth: line ? width : 0,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  if ('circle' in h) return <circle cx={h.circle[0]} cy={h.circle[1]} r={h.circle[2]} {...paint} />;
  if ('oval' in h)
    return <ellipse cx={h.oval[0]} cy={h.oval[1]} rx={h.oval[2]} ry={h.oval[3]} {...paint} />;
  if ('rect' in h)
    return (
      <rect
        x={h.rect[0]}
        y={h.rect[1]}
        width={h.rect[2]}
        height={h.rect[3]}
        rx={h.rect[4]}
        {...paint}
      />
    );
  if ('path' in h) return <path d={pathOf(h.path, h.closed, h.smooth)} {...paint} />;
  if ('text' in h)
    return (
      <text
        x={h.at[0]}
        y={h.at[1]}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={h.size ?? Math.min(scene.width, scene.height) / 14}
        fontWeight={700}
        fontFamily='"DM Sans", system-ui, sans-serif'
        paintOrder="stroke"
        {...paint}
      >
        {h.text}
      </text>
    );
  const d = unpack(h.drawing);
  if (!d) return null;
  return (
    <g transform={`scale(${scene.width / d.width} ${scene.height / d.height})`} {...paint}>
      {d.strokes.map((s, i) => (
        <path key={i} d={strokePath(s.points)} strokeWidth={h.width ?? penWidth(s)} />
      ))}
    </g>
  );
});

/** The shapes of a scene at one moment, inside an `<svg>`. */
export function SceneShapes({ scene, t }: { scene: Scene; t: number }) {
  return (
    <>
      {scene.shapes.map((h, i) => {
        if (!showsAt(h, t)) return null;
        const body = <Body key={i} scene={scene} shape={h} />;
        if (!h.move) return body;
        const [x, y] = offsetAt(h.move, t);
        return (
          <g key={i} transform={`translate(${r1(x)} ${r1(y)})`}>
            {body}
          </g>
        );
      })}
    </>
  );
}

/**
 * Draws a scene. It takes the width it is given. A scene with `time` plays
 * once when shown and offers to play again. `onPoint` hears where the player
 * presses, in the scene's own units.
 */
export function SceneView({
  scene,
  label,
  play,
  calm,
  bare,
  onPoint,
  onEnd,
  className,
  children,
}: {
  scene: Scene;
  /** What the scene shows, for screen readers. Defaults to the scene's `label`. */
  label?: string;
  /** A new value plays the motion from the start. */
  play?: string | number;
  /** Shows the last moment without playing. */
  calm?: boolean;
  /** Leaves out the frame. */
  bare?: boolean;
  onPoint?: (x: number, y: number) => void;
  /** Hears that the motion finished. */
  onEnd?: () => void;
  className?: string;
  /** More SVG drawn over the shapes, in the scene's units. */
  children?: ReactNode;
}) {
  const key = JSON.stringify(scene);
  const s = useMemo(() => {
    const why = sceneProblem(scene);
    if (why) console.warn(why);
    return why ? null : scene;
  }, [key]);
  const time = s?.time ?? 0;
  const [t, setT] = useState(time && !calm && !still() ? 0 : time);
  const [run, setRun] = useState(0);
  const ended = useRef(onEnd);
  ended.current = onEnd;
  const loop = !!s?.loop;

  useEffect(() => {
    if (!time) return;
    if ((calm && !run) || (still() && !run)) {
      setT(time);
      if (!calm) ended.current?.();
      return;
    }
    let frame = 0;
    const from = performance.now();
    setT(0);
    const tick = (now: number) => {
      const at = Math.max(0, (now - from) / 1000);
      if (at >= time && !loop) {
        setT(time);
        ended.current?.();
        return;
      }
      setT(at % time);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [key, play, run, calm]);

  if (!s) return null;
  const again = !!time && !loop && !onPoint && t >= time;
  const press = (e: PointerEvent<SVGSVGElement>) => {
    const m = e.currentTarget.getScreenCTM();
    if (!onPoint || !m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    onPoint(r1(p.x), r1(p.y));
  };
  const svg = (
    <svg
      className={cx('z-scene', className)}
      viewBox={`0 0 ${s.width} ${s.height}`}
      role="img"
      aria-label={label ?? s.label ?? 'Picture'}
      onPointerDown={onPoint ? press : undefined}
      style={{
        display: 'block',
        boxSizing: 'border-box',
        width: '100%',
        height: 'auto',
        aspectRatio: `${s.width} / ${s.height}`,
        overflow: 'hidden',
        ...(bare ? {} : { border: '2px solid #161616', borderRadius: 14, background: '#ffffff' }),
        ...(onPoint ? { cursor: 'pointer' } : {}),
      }}
    >
      <SceneShapes scene={s} t={time ? t : 0} />
      {children}
    </svg>
  );
  if (!time || loop || onPoint) return svg;
  return (
    <div style={{ position: 'relative', width: '100%' }}>
      {svg}
      {again && (
        <button
          type="button"
          aria-label="Play again"
          title="Play again"
          onClick={() => setRun(run + 1)}
          style={{
            position: 'absolute',
            right: 8,
            bottom: 8,
            display: 'grid',
            placeItems: 'center',
            width: 36,
            height: 36,
            padding: 0,
            border: '2px solid #161616',
            borderRadius: '50%',
            background: '#ffffff',
            cursor: 'pointer',
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5"
              fill="none"
              stroke="#161616"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
    </div>
  );
}

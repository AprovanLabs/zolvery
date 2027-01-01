// Draws scenes. Styled inline, so the app around games draws them the same way.
import {
  memo,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Scene, ScenePaint, SceneShape } from '../api';
import { unpack } from '../play/drawing';
import {
  curves,
  cutLine,
  lineLength,
  lookOf,
  offsetAt,
  paintOf,
  sceneProblem,
  showsAt,
  tracedAt,
} from '../play/scene';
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

/** A path as straight pieces, for drawing part of it. */
function flat(p: readonly number[], closed = false, smooth = false): readonly number[] {
  if (!smooth || p.length <= 4) return closed ? [...p, p[0], p[1]] : p;
  const c = curves(p, closed);
  const out = [p[0], p[1]];
  for (let i = 0; i < c.length; i += 6) {
    const [x, y] = out.slice(-2);
    for (let k = 1; k <= 8; k++) {
      const u = k / 8;
      const v = 1 - u;
      for (let j = 0; j < 2; j++)
        out.push(
          v * v * v * (j ? y : x) +
            3 * v * v * u * c[i + j] +
            3 * v * u * u * c[i + 2 + j] +
            u * u * u * c[i + 4 + j],
        );
    }
  }
  return out;
}

const Body = memo(function Body({
  scene,
  shape: h,
  part = 1,
}: {
  scene: Scene;
  shape: SceneShape;
  part?: number;
}) {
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
  if ('path' in h && part < 1) {
    const p = flat(h.path, h.closed, h.smooth);
    const d = pathOf(cutLine(p, lineLength(p) * part).map(r1));
    // A filled shape without an outline fills in as its edge grows.
    return <path d={d} {...paint} />;
  }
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
  // Dots take a moment too.
  const lengths = part < 1 ? d.strokes.map((s) => Math.max(8, lineLength(s.points))) : [];
  let left = lengths.reduce((a, b) => a + b, 0) * part;
  return (
    <g transform={`scale(${scene.width / d.width} ${scene.height / d.height})`} {...paint}>
      {d.strokes.map((s, i) => {
        let points = s.points;
        if (part < 1) {
          if (left <= 0) return null;
          if (left < lengths[i]) points = cutLine(points, left);
          left -= lengths[i];
        }
        return <path key={i} d={strokePath(points)} strokeWidth={h.width ?? penWidth(s)} />;
      })}
    </g>
  );
});

/** The shapes of a scene at one moment, inside an `<svg>`. */
export function SceneShapes({ scene, t }: { scene: Scene; t: number }) {
  return (
    <>
      {scene.shapes.map((h, i) => {
        if (!showsAt(h, t)) return null;
        // Without motion, and once it is over, every line is whole.
        const part = scene.time && t < scene.time ? tracedAt(h, t) : 1;
        if (part <= 0) return null;
        const body = <Body key={i} scene={scene} shape={h} part={part} />;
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

/** How much of a waiting scene must show before it plays. */
const SEEN = 0.6;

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
  waits,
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
  /** Rests on the last moment until scrolled into view, then plays. */
  waits?: boolean;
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
  const root = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    if (!time) return;
    if ((calm && !run) || (still() && !run)) {
      setT(time);
      if (!calm) ended.current?.();
      return;
    }
    let frame = 0;
    let watch: IntersectionObserver | undefined;
    const start = () => {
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
    };
    const el = root.current;
    if (waits && !run && el && typeof IntersectionObserver !== 'undefined') {
      const r = el.getBoundingClientRect();
      const seen = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (r.height > 0 && seen >= r.height * SEEN) start();
      else {
        setT(time);
        watch = new IntersectionObserver(
          ([e]) => {
            if (!e.isIntersecting || e.intersectionRatio < SEEN - 0.01) return;
            watch?.disconnect();
            start();
          },
          { threshold: SEEN },
        );
        watch.observe(el);
      }
    } else start();
    return () => {
      watch?.disconnect();
      cancelAnimationFrame(frame);
    };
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
      ref={root}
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
          className="z-scene-again"
          aria-label="Play again"
          title="Play again"
          onClick={() => setRun(run + 1)}
          style={{
            position: 'absolute',
            right: 'var(--again-inset, 8px)',
            bottom: 'var(--again-inset, 8px)',
            display: 'grid',
            placeItems: 'center',
            boxSizing: 'border-box',
            width: 'var(--again, 36px)',
            height: 'var(--again, 36px)',
            padding: 0,
            border: 'var(--again-edge, 2px) solid #161616',
            borderRadius: '50%',
            background: '#ffffff',
            cursor: 'pointer',
          }}
        >
          <svg width="56%" height="56%" viewBox="0 0 24 24" aria-hidden="true">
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

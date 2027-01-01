import { useEffect, useRef } from 'react';
import { type Dir, ORTHO } from '../play/grid';

const KEYS: Record<string, number> = {
  ArrowUp: 0,
  ArrowRight: 1,
  ArrowDown: 2,
  ArrowLeft: 3,
  w: 0,
  d: 1,
  s: 2,
  a: 3,
};

/** The way an arrow key or W, A, S, D points. */
export function keyDir(key: string): Dir | undefined {
  const k = key.length === 1 ? key.toLowerCase() : key;
  return Object.hasOwn(KEYS, k) ? ORTHO[KEYS[k]] : undefined;
}

/** The way a drag of `dx` across and `dy` down points. */
export const dragDir = (dx: number, dy: number): Dir =>
  Math.abs(dx) > Math.abs(dy) ? ORTHO[dx > 0 ? 1 : 3] : ORTHO[dy > 0 ? 2 : 0];

const NAMES = ['Up', 'Right', 'Down', 'Left'];

/**
 * Four arrow buttons for walking a piece around a board, handy on touch
 * screens. Holding one repeats it. Pair it with `onSteer` on a `Grid`.
 */
export function SteerPad({
  onSteer,
  label = 'Move',
}: {
  onSteer: (dir: Dir) => void;
  label?: string;
}) {
  const latest = useRef(onSteer);
  latest.current = onSteer;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  const again = (d: Dir, wait: number) => {
    timer.current = setTimeout(() => {
      latest.current(d);
      again(d, 140);
    }, wait);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div className="z-steer" role="group" aria-label={label}>
      {[3, 0, 2, 1].map((i) => (
        <button
          key={i}
          type="button"
          aria-label={NAMES[i]}
          data-way={NAMES[i].toLowerCase()}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            stop();
            latest.current(ORTHO[i]);
            again(ORTHO[i], 380);
          }}
          onPointerUp={stop}
          onPointerLeave={stop}
          onPointerCancel={stop}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => {
            if (e.detail === 0) latest.current(ORTHO[i]);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${i * 90}deg` }}>
            <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
          </svg>
        </button>
      ))}
    </div>
  );
}

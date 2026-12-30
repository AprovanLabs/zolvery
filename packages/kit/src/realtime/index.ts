import { useEffect, useRef } from 'react';

/**
 * Calls `step` at a fixed `rate` per second while `running`. `step` receives
 * the index of the step. Stalls are capped so a hidden tab doesn't burst.
 */
export function useLoop(step: (index: number) => void, { rate = 60, running = true } = {}) {
  const latest = useRef(step);
  latest.current = step;
  const index = useRef(0);
  useEffect(() => {
    if (!running) return;
    const interval = 1000 / rate;
    let last = performance.now();
    let owed = 0;
    let frame = requestAnimationFrame(function tick(now) {
      owed = Math.min(owed + (now - last), 250);
      last = now;
      while (owed >= interval) {
        owed -= interval;
        latest.current(index.current++);
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [rate, running]);
}

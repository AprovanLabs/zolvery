import { useLayoutEffect, useRef, useState } from 'react';

/**
 * The largest cell that lets a square board of `cells` a side share `height`
 * with everything around it. Put the ref inside the board's frame. With
 * `hold` the size stays as it was.
 */
export function useFit(height: number, cells: number, hold: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(() => Math.max(28, Math.min(72, (height - 380) / cells)));
  const fitted = useRef(false);
  useLayoutEffect(() => {
    const box = ref.current;
    const frame = box?.closest<HTMLElement>('.z-board');
    const main = box?.closest<HTMLElement>('.z-beside-main');
    const side = main?.nextElementSibling as HTMLElement | null | undefined;
    if (!box || !frame || !main || !side || (hold && fitted.current)) return;
    const fit = () => {
      const grid = box.firstElementChild as HTMLElement | null;
      if (!grid) return;
      const wide = side.offsetLeft > main.offsetLeft + 10;
      const around =
        frame.offsetHeight - (wide ? main.parentElement!.offsetHeight : grid.offsetHeight);
      const next = Math.floor(Math.max(26, Math.min(72, (height - around - 8) / cells - 2)));
      fitted.current = true;
      setSize((was) => (Math.abs(was - next) < 1 ? was : next));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(frame);
    watch.observe(side);
    return () => watch.disconnect();
  }, [height, cells, hold]);
  return [ref, size] as const;
}

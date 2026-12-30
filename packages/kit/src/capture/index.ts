// Pictures of what a player sees, game frames included.
import { drawPage, toJpeg } from './draw';

/** Asks one frame for a picture of itself over a background given as six hex digits. */
export type FrameCapture = (scale: number, background: string) => Promise<string | null>;

const hex = (color: string) => {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color);
  if (!m || (m[4] !== undefined && Number(m[4]) < 1)) return null;
  return m
    .slice(1, 4)
    .map((v) => Number(v).toString(16).padStart(2, '0'))
    .join('');
};

/** The opaque color behind an element. */
function behind(el: Element | null) {
  for (let e = el; e; e = e.parentElement) {
    const c = hex(getComputedStyle(e).backgroundColor);
    if (c) return c;
  }
  return 'ffffff';
}

/**
 * A JPEG data URL of this window. `frames` finds the way to ask each iframe for
 * its picture. Rejects when a visible frame gives none, so no picture leaves
 * out the game.
 */
export async function capturePage(
  frames: (iframe: HTMLIFrameElement) => FrameCapture | undefined,
  { bytes, side }: { bytes: number; side: number },
): Promise<string> {
  const long = Math.max(innerWidth, innerHeight, 1);
  const scale = Math.min(devicePixelRatio || 1, 2, side / long);
  const pictures = new Map<HTMLIFrameElement, string>();
  await Promise.all(
    Array.from(document.querySelectorAll('iframe'), async (f) => {
      const ask = frames(f);
      const r = f.getBoundingClientRect();
      if (
        !ask ||
        !r.width ||
        !r.height ||
        r.bottom <= 0 ||
        r.top >= innerHeight ||
        r.right <= 0 ||
        r.left >= innerWidth
      )
        return;
      const picture = await ask(scale, behind(f));
      if (!picture) throw new Error("The game couldn't be captured");
      pictures.set(f, picture);
    }),
  );
  const canvas = await drawPage({
    scale,
    background: `#${behind(document.body)}`,
    frame: (f) => pictures.get(f) ?? null,
  });
  return toJpeg(canvas, bytes);
}

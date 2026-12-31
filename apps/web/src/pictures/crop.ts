// Choosing the square of a picture to keep, and drawing it at its stored size.
import { base64Of, PICTURE } from 'zolvery/platform';

export const MOST_ZOOM = 4;
const MOST_BYTES = 25 * 1024 * 1024;
const LEAST_SIDE = 64;
/** Larger pictures are scaled down first, so cropping stays quick. */
const WORK_SIDE = 1200;

/** The square kept, in pixels of the source: its center and how far it is zoomed in. */
export interface Crop {
  x: number;
  y: number;
  zoom: number;
}
export interface Size {
  width: number;
  height: number;
}

export const centered = ({ width, height }: Size): Crop => ({
  x: width / 2,
  y: height / 2,
  zoom: 1,
});
export const sideOf = ({ width, height }: Size, zoom: number) => Math.min(width, height) / zoom;

/** The nearest crop that stays inside the picture. */
export function clamp(size: Size, { x, y, zoom }: Crop): Crop {
  const z = Math.min(MOST_ZOOM, Math.max(1, zoom));
  const half = sideOf(size, z) / 2;
  return {
    x: Math.min(size.width - half, Math.max(half, x)),
    y: Math.min(size.height - half, Math.max(half, y)),
    zoom: z,
  };
}

function canvas(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  if (!g) throw new Error("This browser can't prepare pictures.");
  g.imageSmoothingQuality = 'high';
  return { c, g };
}

/** Reads a chosen file into pixels. Nothing else in the file, such as its location, comes along. */
export async function open(file: File): Promise<HTMLCanvasElement> {
  const unreadable = new Error(
    "That file couldn't be opened. Choose a JPEG, PNG, or WebP picture.",
  );
  if (file.type && (!file.type.startsWith('image/') || file.type === 'image/svg+xml'))
    throw unreadable;
  if (file.size > MOST_BYTES) throw new Error('That file is too large. Choose one under 25 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw unreadable;
    });
    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) throw unreadable;
    const short = Math.min(w, h);
    if (short < LEAST_SIDE)
      throw new Error(`That picture is too small. Choose one at least ${LEAST_SIDE} pixels wide.`);
    const k = Math.min(1, WORK_SIDE / short, 4096 / Math.max(w, h));
    const { c, g } = canvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Draws the kept square over the whole of `to`. */
export function draw(from: HTMLCanvasElement, crop: Crop, to: HTMLCanvasElement) {
  const g = to.getContext('2d')!;
  const side = sideOf(from, crop.zoom);
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, to.width, to.height);
  g.drawImage(from, crop.x - side / 2, crop.y - side / 2, side, side, 0, 0, to.width, to.height);
}

/** The kept square as the PNG an upload carries. */
export function encode(from: HTMLCanvasElement, crop: Crop): string {
  let source = from;
  let at = crop;
  // Halving in steps keeps fine detail from turning jagged.
  while (sideOf(source, at.zoom) > PICTURE.side * 2) {
    const side = Math.round(sideOf(source, at.zoom) / 2);
    const { c } = canvas(side, side);
    draw(source, at, c);
    source = c;
    at = centered(c);
  }
  const { c } = canvas(PICTURE.side, PICTURE.side);
  draw(source, at, c);
  const url = c.toDataURL('image/png');
  if (!url.startsWith('data:image/png')) throw new Error("This browser can't prepare pictures.");
  return base64Of(url);
}

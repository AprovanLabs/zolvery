// Zolvery's logo, read from its one drawing so that every icon shows the same mark.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** The drawing: a rounded tile holding the mark in a group. The web app shows it as it is. */
export const LOGO_FILE = 'apps/web/src/app/logo.svg';

const SHAPE =
  /^<svg [^>]*viewBox="0 0 100 100"[^>]*><rect width="100" height="100" rx="[\d.]+" fill="(#[0-9a-f]{6})"\/><g transform="translate\([\d.]+ [\d.]+\) scale\(([\d.]+)\)">(.+)<\/g><\/svg>$/;

/** How much of a square the mark fills where a round or squircle mask may crop it. */
export const CROPPED = 0.6;

const n = (v: number) => +v.toFixed(3);

export function readLogo(file = LOGO_FILE) {
  const svg = readFileSync(file, 'utf8').trim();
  const found = SHAPE.exec(svg);
  if (!found) throw new Error(`${file} must be one rounded tile holding the mark in a group`);
  const [, color, scale, mark] = found;
  /** The mark alone, centered on a point and `side` across. */
  const at = (x: number, y: number, side: number) =>
    `<g transform="translate(${n(x - side / 2)} ${n(y - side / 2)}) scale(${n(side / 100)})">${mark}</g>`;
  const canvas = (w: number, h: number, body: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
  return {
    color,
    /** The mark's shapes, on a 100 by 100 grid. */
    mark,
    digest: createHash('sha256').update(svg).digest('hex').slice(0, 8),
    /** The rounded tile as drawn. */
    tile: (side: number) =>
      svg.replace(/width="\d+" height="\d+">/, `width="${side}" height="${side}">`),
    /** The mark on a field of the tile's color that fills the picture. */
    field: (w: number, h: number, fill = Number(scale)) =>
      canvas(
        w,
        h,
        `<rect width="${w}" height="${h}" fill="${color}"/>${at(w / 2, h / 2, Math.min(w, h) * fill)}`,
      ),
    /**
     * The tile centered on a field of `ground`, for a wide picture that a pill-shaped
     * mask crops. `side` is the tile's share of the height, `round` its corners' share
     * of its side, and `fill` the mark's.
     */
    inset: (
      w: number,
      h: number,
      { ground, side, round, fill }: { ground: string; side: number; round: number; fill: number },
    ) => {
      const s = Math.min(w, h) * side;
      return canvas(
        w,
        h,
        `<rect width="${w}" height="${h}" fill="${ground}"/><rect x="${n((w - s) / 2)}" y="${n((h - s) / 2)}" width="${n(s)}" height="${n(s)}" rx="${n(s * round)}" fill="${color}"/>${at(w / 2, h / 2, s * fill)}`,
      );
    },
    /** The mark alone on nothing. */
    bare: (side: number) => canvas(side, side, at(side / 2, side / 2, side)),
  };
}

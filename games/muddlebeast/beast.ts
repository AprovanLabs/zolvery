// Puts a creature together from its parts.
import { placeShapes, type Scene, type SceneShape } from 'zolvery';
import { BODIES, type Body, type Part } from './bodies';
import { EXTRAS, type Extra } from './extras';
import { EYES, type Eyes } from './eyes';
import { LEGS, type Legs, legsOf } from './legs';
import { at, patch, type S, slab } from './pen';
import { backdrop, type Place } from './places';

export const ACCENT = 'clay';
export const W = 360;
export const H = 300;
export const GROUND = 262;

export type Kind = 'body' | 'legs' | 'eyes' | 'extra';
export const KINDS: Kind[] = ['body', 'legs', 'eyes', 'extra'];
export const PARTS: Record<Kind, Part[]> = { body: BODIES, legs: LEGS, eyes: EYES, extra: EXTRAS };

const index = <T extends Part>(list: T[]) => {
  const m: Record<string, T> = Object.create(null);
  for (const p of list) m[p.id] = p;
  return m;
};
export const body = index<Body>(BODIES);
export const legs = index<Legs>(LEGS);
export const eyes = index<Eyes>(EYES);
export const extra = index<Extra>(EXTRAS);
export const part: Record<string, Part> = index<Part>(KINDS.flatMap((k) => PARTS[k]));

export interface Build {
  body: string;
  legs: string;
  eyes: string;
  extras: string[];
}

export const partsOf = (b: Build): Part[] =>
  [b.body, b.legs, b.eyes, ...b.extras].map((id) => part[id]);

/** Face extras that leave the mouth showing. */
const OPEN = ['bowtie', 'bell', 'scarf', 'whiskers', 'claws'];

function extraAt(b: Body, x: Extra): S[] {
  const [fx, fy, fs] = b.face;
  switch (x.spot) {
    case 'top': {
      const [tx, ty] = b.top;
      const [s0, s1] = b.sink ?? [8, 8];
      if (x.ears)
        return [
          ...at(x.art, tx - b.brow, ty + s0, { flip: true, turn: -12 }),
          ...at(x.art, tx + b.brow, ty + s1, { turn: 12 }),
        ];
      return at(x.art, tx, ty + 4, { scale: b.brow < 24 && x.front ? 0.85 : 1 });
    }
    case 'back': {
      const [bx, by] = x.flank ? (b.flank ?? [b.tail[0] + 4, b.back[1] + 26]) : b.back;
      return at(x.art, bx, by);
    }
    case 'tail':
      return at(x.art, b.tail[0], b.tail[1]);
    case 'face':
      return x.mouth
        ? at(x.art, fx, fy, { scale: Math.max(fs, 0.85) })
        : at(x.art, b.nose[0], b.nose[1], { scale: Math.max(fs, 0.85) });
  }
}

const ORDER = ['back', 'tail', 'top', 'face'];

/** Every shape of a creature, standing on y = 0. */
export function assemble(build: Build): S[] {
  const b = body[build.body];
  const l = legs[build.legs];
  const e = eyes[build.eyes];
  const xs = build.extras
    .map((id) => extra[id])
    .sort((p, q) => ORDER.indexOf(p.spot) - ORDER.indexOf(q.spot));
  const [fx, fy, fs] = b.face;
  const [x0, x1, hy] = b.hips;
  const draw = (keep: (x: Extra) => boolean) => xs.filter(keep).flatMap((x) => extraAt(b, x));
  const covered = xs.some((x) => x.spot === 'face' && !OPEN.includes(x.id));
  return at(
    [
      ...draw((x) => !x.front),
      ...at(legsOf(l, x0, x1), 0, hy),
      ...b.art,
      ...at(covered ? e.art : [...e.mouth, ...e.art], fx, fy, { scale: fs }),
      ...draw((x) => !!x.front),
    ],
    0,
    -(hy + l.tall),
  );
}

/** Left, top, right, and bottom of some shapes. */
export function bounds(shapes: readonly SceneShape[]): [number, number, number, number] {
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x0: number, y0: number, x1: number, y1: number, m = 0) => {
    l = Math.min(l, x0 - m);
    t = Math.min(t, y0 - m);
    r = Math.max(r, x1 + m);
    b = Math.max(b, y1 + m);
  };
  for (const h of shapes) {
    const m = (h.width ?? 0) / 2;
    if ('circle' in h)
      add(
        h.circle[0] - h.circle[2],
        h.circle[1] - h.circle[2],
        h.circle[0] + h.circle[2],
        h.circle[1] + h.circle[2],
        m,
      );
    else if ('oval' in h)
      add(
        h.oval[0] - h.oval[2],
        h.oval[1] - h.oval[3],
        h.oval[0] + h.oval[2],
        h.oval[1] + h.oval[3],
        m,
      );
    else if ('rect' in h)
      add(h.rect[0], h.rect[1], h.rect[0] + h.rect[2], h.rect[1] + h.rect[3], m);
    else if ('path' in h)
      for (let i = 0; i < h.path.length; i += 2)
        add(h.path[i], h.path[i + 1], h.path[i], h.path[i + 1], m);
  }
  return [l, t, r, b];
}

/** Whole numbers keep entries small. */
function tidy(h: S): S {
  const r = (a: readonly number[]) => a.map((v) => Math.round(v) + 0) as any;
  const o: any = { ...h };
  if (o.width !== undefined) o.width = Math.round(o.width * 2) / 2;
  for (const key of ['circle', 'oval', 'rect', 'path']) if (o[key]) o[key] = r(o[key]);
  return o;
}

/**
 * A creature in its home. With `steady` it keeps one size and place while
 * parts change, as long as everything fits.
 */
export function portrait(build: Build, place: Place, label?: string, steady = false): Scene {
  const art = assemble(build);
  const [l, t, r] = bounds(art);
  const scale = Math.min(steady ? 1.05 : 1.2, (W - 40) / (r - l), (GROUND - 16) / -t);
  const b = body[build.body];
  const mid = (b.hips[0] + b.hips[1]) / 2;
  const x = steady
    ? Math.min(W - 20 - r * scale, Math.max(20 - l * scale, W / 2 - mid * scale))
    : W / 2 - ((l + r) / 2) * scale;
  const shadow = patch(
    x + mid * scale,
    GROUND + 2,
    ((b.hips[1] - b.hips[0]) / 2 + 30) * scale,
    8,
    'faint',
  );
  return {
    width: W,
    height: H,
    accent: ACCENT,
    ...(label ? { label } : {}),
    shapes: [...backdrop(place), shadow, ...placeShapes(art, { x, y: GROUND, scale })].map(tidy),
  };
}

/** One part on its own, for the tray. */
export function thumb(kind: Kind, id: string): Scene {
  let art: S[];
  if (kind === 'body') art = body[id].art;
  else if (kind === 'legs') art = legsOf(legs[id], -30, 30);
  else if (kind === 'eyes') {
    const e = eyes[id];
    art = [slab(-46, -42, 92, 86, 38, 'accent'), ...e.mouth, ...e.art];
  } else {
    const x = extra[id];
    art = x.ears
      ? [...at(x.art, -14, 0, { flip: true, turn: -12 }), ...at(x.art, 14, 0, { turn: 12 })]
      : x.art;
  }
  const [l, t, r, b] = bounds(art);
  const side = 100;
  const scale = Math.min(1.3, 88 / Math.max(r - l, b - t));
  const placed = placeShapes(art, {
    x: side / 2 - ((l + r) / 2) * scale,
    y: side / 2 - ((t + b) / 2) * scale,
    scale,
  });
  return {
    width: side,
    height: side,
    accent: ACCENT,
    shapes: placed.map((h) => (h.width ? { ...h, width: Math.max(h.width, 3) } : h)),
  };
}

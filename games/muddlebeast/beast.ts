// Puts a creature together from its parts.
import { placeShapes, type Scene } from 'zolvery';
import { BODIES, type Body, type Part } from './bodies';
import { EXTRAS, type Extra, type Fit, type Spot } from './extras';
import { EYES, type Eyes } from './eyes';
import { LEGS, type Legs, legsOf, type Stance } from './legs';
import { bounds, cover, Outline, shared } from './outline';
import { type At, at, cut, patch, type S, slab, star } from './pen';
import { backdrop, type Place } from './places';
import { posed, poseFor } from './poses';
import type { Trait } from './traits';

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

const outlines = new Map<string, { body: Outline; head: Outline }>();
function outlineOf(b: Body) {
  let o = outlines.get(b.id);
  if (!o) {
    const body = new Outline(b.art);
    const head = b.head === undefined ? body : new Outline([b.art[b.head]]);
    o = { body, head };
    outlines.set(b.id, o);
  }
  return o;
}

const spines = (keep: (deg: number) => boolean = () => true): S[] => {
  const p = star(0, 0, 80, 56, 14);
  const out: number[] = [];
  for (let i = 0; i < 28; i++) {
    const deg = (270 + (i * 360) / 28) % 360;
    if (i % 2 === 0 && !keep(deg)) out.push(p[i * 2] * 0.7, p[i * 2 + 1] * 0.7);
    else out.push(p[i * 2], p[i * 2 + 1]);
  }
  return [cut('deep', ...out)];
};

/** A body on its own. */
const whole = (b: Body): S[] => [
  ...(b.spines ? spines() : []),
  ...(b.arms?.flat() ?? []),
  ...b.art,
];

function topAt(b: Body, x: Extra, eyeTop: number): S[] {
  const [tx, ty] = b.top;
  const [s0, s1] = b.sink ?? [8, 8];
  if (x.ears)
    return [
      ...at(x.art, tx - b.brow, ty + s0, { flip: true, turn: -12 }),
      ...at(x.art, tx + b.brow, ty + s1, { turn: 12 }),
    ];
  if (!x.front) return at(x.art, tx, ty + 4);
  const scale = b.brow < 24 ? 0.85 : 1;
  // A hat's brim stays clear of the eyes.
  const brim = bounds(x.art)[3] * scale;
  const y = Math.max(ty - 6, Math.min(ty + 4, eyeTop - brim + 4));
  return at(x.art, tx, y, { scale });
}

/** Both wings, spread from either side of the body. */
function wingsAt(b: Body, x: Extra, lower: number): S[] {
  const [[lx, ly], [rx, ry], [t0, t1] = [0, 0]] = b.wings;
  const scale = b.head === undefined ? 0.86 : 1;
  return [
    ...at(x.art, rx, ry + lower * 0.6, { flip: true, turn: -t1 + lower, scale: scale * 0.94 }),
    ...at(x.art, lx, ly + lower * 0.6, { turn: t0 - lower, scale }),
  ];
}

/** A tail stretched out flat behind. */
const low = (art: S[]): S[] =>
  art.map((h) => {
    const f = (x: number, y: number) => [
      x * 1.15 - Math.max(0, -y) * 0.3,
      y < 0 ? y * 0.5 : y * 0.8,
    ];
    if ('circle' in h) {
      const [x, y] = f(h.circle[0], h.circle[1]);
      return { ...h, circle: [x, y, h.circle[2]] };
    }
    if (!('path' in h)) return h;
    const path: number[] = [];
    for (let i = 0; i < h.path.length; i += 2) path.push(...f(h.path[i], h.path[i + 1]));
    return { ...h, path };
  });

/** The first choice that sits clear, or the least crowded one. */
function choose(options: (() => S[])[], cost: (cells: Set<number>, art: S[]) => number): S[] {
  let best: S[] = [];
  let low = Infinity;
  for (let i = 0; i < options.length && low > 1; i++) {
    const art = options[i]();
    const c = cost(cover(art), art) + i;
    if (c < low) [best, low] = [art, c];
  }
  return best;
}

/** Every shape of a creature, with its feet at y = 0. */
export function assemble(build: Build, stance: Stance = 'stand'): S[] {
  const b = body[build.body];
  const l = legs[build.legs];
  const e = eyes[build.eyes];
  const o = outlineOf(b);
  const worn: Partial<Record<Spot, Extra>> = {};
  for (const id of build.extras) worn[extra[id].spot] = extra[id];
  const { top, face, back, tail } = worn;
  const [fx, fy, fs] = b.face;
  const [x0, x1, hy] = b.hips;
  const floor = stance === 'trail' ? Infinity : hy + l.tall;
  const eyeArt = at(e.art, fx, fy, { scale: fs });
  const fit = (p: At, more: Partial<Fit> = {}): Fit => ({
    at: p,
    body: o.body,
    head: o.head,
    face: b.face,
    floor,
    clear: [Infinity, Infinity, -Infinity],
    hatted: !!top,
    neck: b.neck,
    laden: !!back,
    tailed: !!tail,
    spine: [
      [b.tail[0], b.tail[1] - (tail ? 30 : 16)],
      b.head === undefined
        ? [b.top[0] - b.brow * 0.4, b.top[1]]
        : [o.head.box[0] - 4, b.top[1] + 20],
    ],
    ...more,
  });
  const below = (art: S[]) => Math.max(0, bounds(art)[3] - floor - 2);

  const hat = top ? topAt(b, top, bounds(eyeArt)[1]) : [];
  const taken = cover(hat);
  const [hl, ht, hr] = bounds(hat);
  const clear: Fit['clear'] = hat.length ? [hl, ht, hr] : [Infinity, Infinity, -Infinity];

  let front: S[] = [];
  let arms: S[] = [];
  if (face) {
    const scale = Math.max(fs, 0.85);
    const p: At = face.mouth ? [fx, fy] : b.nose;
    if (face.fit) {
      front = face.fit(fit(p, { clear }));
      if (face.behind) {
        arms = front.slice(0, face.behind);
        front = front.slice(face.behind);
      }
    } else front = at(face.art, p[0], p[1], { scale });
    if (!face.mouth) cover(front, taken);
  }

  let rear: S[] = [];
  const [px, py]: At = back?.flank ? (b.flank ?? [b.tail[0] + 4, b.back[1] + 26]) : b.back;
  // A pack rides higher to leave room for a tail.
  const raise = back?.flank && tail && back.id !== 'cape' ? 18 : 0;
  if (back?.wings) {
    rear = choose(
      [0, 10, 20].map((d) => () => wingsAt(b, back, d)),
      (c) => shared(c, taken),
    );
  } else if (back?.fit) {
    rear = back.fit(fit([px, py], { clear }));
  } else if (back) {
    const [bx, by] = [px + raise * 0.7, py - raise];
    // Moves along the edge of the back, out from under whatever is on the head.
    const slide = (d: number): At => {
      const y = by + d;
      return [bx + o.body.across(y)[0] - o.body.across(by)[0], y];
    };
    const room = b.tail[1] - by - (tail ? 34 : 10);
    const moves: [number, number, number][] = back.upright
      ? [
          [0, 0, 1],
          [12, 0, 1],
          [24, 0, 1],
          [36, 0, 0.95],
          [48, 0, 0.9],
        ]
      : back.flank
        ? [
            [0, 0, raise ? 0.9 : 1],
            [-12, 0, raise ? 0.9 : 1],
            [10, 0, 0.9],
            [-20, 0, 0.85],
          ]
        : [
            [0, 0, 1],
            [10, -12, 1],
            [20, -22, 1],
            [32, -32, 0.95],
          ];
    const opts = moves
      .filter(([d], i) => i === 0 || d <= room)
      .map(([d, turn, scale]) => () => {
        const [x, y] = d ? slide(d) : [bx, by];
        return at(back.art, x, y, { turn, scale });
      });
    rear = choose(opts, (c, art) => shared(c, taken) + below(art) / 4);
  }
  cover(rear, taken);

  let end: S[] = [];
  if (tail) {
    const [tx, ty] = b.tail;
    if (tail.fit) end = tail.fit(fit([tx, ty]));
    else {
      const drop = Math.max(0, Math.min(20, o.body.box[3] - ty - 14));
      const moves: [number, number, number][] = [
        [0, 0, 1],
        [drop, -14, 1],
        [0, 14, 1],
        [drop, -28, 0.95],
        [drop, -42, 0.9],
        [0, 28, 0.95],
        [drop, -30, 0.8],
      ];
      const place =
        (d: number, turn: number, scale: number, art = tail.art) =>
        () => {
          const x = d ? tx + o.body.across(ty + d)[0] - o.body.across(ty)[0] : tx;
          return at(art, x, ty + d, { turn, scale });
        };
      end = choose(
        [
          ...moves.slice(0, 4).map(([d, turn, scale]) => place(d, turn, scale)),
          // Held out low, under whatever is on the back.
          ...(back ? [place(drop, 0, 1, low(tail.art)), place(drop, -12, 0.9, low(tail.art))] : []),
          ...moves.slice(4).map(([d, turn, scale]) => place(d, turn, scale)),
        ],
        (c, art) => shared(c, taken) + below(art) / 3,
      );
    }
  }

  const [armL, armR] = b.arms ?? [[], []];
  const nose = !!face && !face.mouth;
  const skin = [
    ...(b.spines
      ? spines(
          (d) =>
            !(top && d > 225 && d < 325) &&
            !(nose && (d < 30 || d > 345)) &&
            !(tail && d > 145 && d < 185) &&
            !(back?.wings && ((d > 190 && d < 240) || d > 300 || d < 5)) &&
            !(back && !back.wings && d > 160 && d < 260),
        )
      : []),
    ...(back && back.id !== 'balloon' ? [] : armL),
    ...(back?.wings || nose ? [] : armR),
    ...b.art,
  ];
  const covered = !!face && !face.open;
  return at(
    [
      ...rear,
      ...end,
      ...arms,
      ...(top?.front ? [] : hat),
      ...at(legsOf(l, x0, x1, stance), 0, hy),
      ...skin,
      ...(covered ? [] : at(e.mouth, fx, fy, { scale: fs })),
      ...eyeArt,
      ...(top?.front ? hat : []),
      ...front,
    ],
    0,
    -(hy + l.tall),
  );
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
 * A creature in its home, showing off what it does for the day's needs. With
 * `steady` it keeps one size and place while parts change, as long as
 * everything fits.
 */
export function portrait(
  build: Build,
  place: Place,
  needs: Trait[] = [],
  label?: string,
  steady = false,
): Scene {
  const pose = poseFor(partsOf(build), needs, place);
  const art = assemble(build, pose.stance);
  const [l, t, r, low] = bounds(art);
  const { lift, sink, left, right } = pose;
  const foot = GROUND - lift + sink;
  const scale = Math.min(
    steady ? 1.05 : 1.2,
    (W - 40 - left - right) / (r - l),
    (foot - 16) / (Math.max(0, low) - t),
  );
  const b = body[build.body];
  const mid = (b.hips[0] + b.hips[1]) / 2;
  const [lo, hi] = [20 + left - l * scale, W - 20 - right - r * scale];
  const half = ((b.hips[1] - b.hips[0]) / 2 + 30) * scale;
  // Keep feet on the cliff top.
  const edge = place === 'cliff' ? Math.max(lo, 262 - (b.hips[1] + 14) * scale) : hi;
  const x = Math.min(
    hi,
    edge,
    Math.max(lo, steady ? W / 2 - mid * scale : W / 2 + (left - right) / 2 - ((l + r) / 2) * scale),
  );
  const y = foot - (lift ? Math.max(0, low) * scale : 0);
  const cx = x + mid * scale;
  const [bl, bt, br, bb] = outlineOf(b).body.box;
  const up = -(b.hips[2] + legs[build.legs].tall);
  const { behind, before } = posed(pose, {
    x: cx,
    half,
    all: [x + l * scale, y + t * scale, x + r * scale, y + low * scale],
    body: [x + bl * scale, y + (bt + up) * scale, x + br * scale, y + (bb + up) * scale],
    ground: GROUND,
  });
  const shadow = pose.wet
    ? []
    : [patch(cx, GROUND + (lift ? 6 : 2), lift ? half * 0.62 : half, lift ? 6 : 8, 'faint')];
  return {
    width: W,
    height: H,
    accent: ACCENT,
    ...(label ? { label } : {}),
    shapes: [
      ...backdrop(place),
      ...shadow,
      ...behind,
      ...placeShapes(art, { x, y, scale }),
      ...before,
    ].map(tidy),
  };
}

/** One part on its own, for the tray. */
export function thumb(kind: Kind, id: string): Scene {
  let art: S[];
  if (kind === 'body') art = whole(body[id]);
  else if (kind === 'legs') art = legsOf(legs[id], -30, 30);
  else if (kind === 'eyes') {
    const e = eyes[id];
    art = [slab(-46, -42, 92, 86, 38, 'accent'), ...e.mouth, ...e.art];
  } else {
    const x = extra[id];
    art = x.ears
      ? [...at(x.art, -14, 0, { flip: true, turn: -12 }), ...at(x.art, 14, 0, { turn: 12 })]
      : x.wings
        ? [...at(x.art, 4, 0, { flip: true }), ...at(x.art, -4, 0)]
        : x.art;
  }
  const [l, t, r, b] = bounds(art);
  const side = 100;
  const scale = Math.min(1.6, 94 / Math.max(r - l, b - t));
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

// The drawings `Animal` knows, which `Figure` and mini mode draw too.
import { FIGURE_PAINTS, type FigurePaint } from './figures';

/** The animals `Animal` draws. */
export type AnimalName = 'bear' | 'duck' | 'fox' | 'goat' | 'mouse' | 'owl' | 'rabbit' | 'turtle';
/** How an `Animal` feels. */
export type AnimalMood = 'calm' | 'happy' | 'sad';

const n = (v: number) => Math.round(v * 100) / 100;

type Seg = [cmd: string, pts: number[]];
/** Reads a path of absolute M, L, Q, C, and Z commands. */
const read = (d: string): Seg[] =>
  [...d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)].map(([, c, rest]) => [
    c,
    (rest.match(/-?[\d.]+/g) ?? []).map(Number),
  ]);
const write = (segs: Seg[]) => segs.map(([c, p]) => c + p.map(n).join(' ')).join('');
const flip = (p: number[]) => p.map((v, i) => (i % 2 ? v : 48 - v));

/** The left part and its mirror on the right. */
const pair = (d: string) => d + write(read(d).map(([c, p]) => [c, flip(p)]));

/** A whole outline from its left half, drawn from the middle line back to it. */
function whole(half: string) {
  const segs = read(half);
  const back: Seg[] = [];
  for (let i = segs.length - 1; i > 0; i--) {
    const [c, p] = segs[i];
    const from = segs[i - 1][1].slice(-2);
    const ctrl: number[] = [];
    for (let k = p.length - 4; k >= 0; k -= 2) ctrl.push(p[k], p[k + 1]);
    back.push([c, flip([...ctrl, ...from])]);
  }
  return `${write([...segs, ...back])}Z`;
}

const oval = (x: number, y: number, rx: number, ry = rx) => {
  const [a, b] = [rx * 0.552, ry * 0.552];
  return write([
    ['M', [x, y - ry]],
    ['C', [x + a, y - ry, x + rx, y - b, x + rx, y]],
    ['C', [x + rx, y + b, x + a, y + ry, x, y + ry]],
    ['C', [x - a, y + ry, x - rx, y + b, x - rx, y]],
    ['C', [x - rx, y - b, x - a, y - ry, x, y - ry]],
    ['Z', []],
  ]);
};

// Layers on a 48 by 48 canvas, drawn in order. A capital letter fills with an
// outline and a small one without: B body, L light body, A accent, P paper,
// K ink, r blush. `s` is a line and `m` a finer line for the face.

function eye(mood: AnimalMood, e: number, y: number, o: number, r: number): string {
  if (mood === 'happy') {
    const w = r * 0.95;
    return `sM${n(e - w)} ${n(y + r * 0.5)}C${n(e - w * 0.85)} ${n(y - r * 1.05)} ${n(e + w * 0.85)} ${n(y - r * 1.05)} ${n(e + w)} ${n(y + r * 0.5)}`;
  }
  if (mood === 'sad')
    // A lid that slopes down to the outside.
    return `KM${n(e - o * r)} ${n(y - r)}L${n(e + o * r)} ${y}C${n(e + o * r)} ${n(y + r * 1.5)} ${n(e - o * r)} ${n(y + r * 1.5)} ${n(e - o * r)} ${n(y + r * 0.2)}Z`;
  return `k${oval(e, y, r, r * 1.15)}`;
}
const eyes = (mood: AnimalMood, y: number, gap: number, x = 24, r = 2.7) => [
  eye(mood, n(x - gap), y, -1, r),
  eye(mood, n(x + gap), y, 1, r),
];

function mouth(mood: AnimalMood, y: number, w = 3.4, x = 24): string {
  if (mood === 'happy')
    return `KM${n(x - w)} ${n(y - 0.5)}Q${x} ${n(y + 0.5)} ${n(x + w)} ${n(y - 0.5)}C${n(x + w * 0.9)} ${n(y + w * 1.35)} ${n(x - w * 0.9)} ${n(y + w * 1.35)} ${n(x - w)} ${n(y - 0.5)}Z`;
  if (mood === 'sad')
    return `mM${n(x - w * 0.85)} ${n(y + 2)}Q${x} ${n(y - 1.4)} ${n(x + w * 0.85)} ${n(y + 2)}`;
  return `mM${n(x - w)} ${y}Q${x} ${n(y + w * 1.1)} ${n(x + w)} ${y}`;
}

/** A mouth below a nose at `y`. */
const muzzle = (mood: AnimalMood, y: number, w = 3.2) => mouth(mood, y + 4.2, w);

const nose = (y: number, w = 2.8, paint = 'k') =>
  `${paint}${whole(`M24 ${n(y - w * 0.6)}C${n(24 - w * 1.2)} ${n(y - w * 0.7)} ${n(24 - w * 1.2)} ${n(y + w * 0.1)} ${n(24 - w * 0.6)} ${n(y + w * 0.5)}C${n(24 - w * 0.3)} ${n(y + w * 0.7)} ${n(24 - w * 0.2)} ${n(y + w * 0.8)} 24 ${n(y + w * 0.8)}`)}`;

const blush = (y: number, gap: number) => `r${pair(oval(24 - gap, y, 2.8, 1.8))}`;

/** A color of an animal: one of the fixed paints, or an exact one. */
export type AnimalPaint = FigurePaint | `#${string}`;

interface Drawing {
  body: AnimalPaint;
  accent?: AnimalPaint;
  draw: (mood: AnimalMood) => string[];
}

const FOX_LOW = 'C4.5 34 10 37 14.5 39.5C18.5 41.8 21 44 24 44';
const FOX = whole(
  `M24 12.5C21.8 12.5 20 12.8 18.3 13.4C15.5 9.8 11.8 6 9.5 4.5C8.3 3.8 7 4.3 6.8 5.8C6.2 10.5 6.4 16 7.8 20.3C6.8 22.8 5.2 25 3.6 26.8C2.8 27.8 2.8 29 3.5 30.5${FOX_LOW}`,
);

export const ANIMALS: Record<AnimalName, Drawing> = {
  fox: {
    body: 'seat-1',
    draw: (m) => [
      `b${FOX}`,
      `k${pair('M6.6 12.5C6.4 10 6.6 8 6.8 5.8C7 4.3 8.3 3.8 9.5 4.5C11 5.5 12.5 7 14 8.8C11.5 9.5 9 10.8 6.6 12.5Z')}`,
      `p${whole(`M24 32C21.5 32 20.5 30 17.5 29.8C12.5 29.5 8 28.8 4.2 26.2L3.2 28.5L3.5 30.5${FOX_LOW}`)}`,
      `s${FOX}`,
      ...eyes(m, 24.5, 8),
      muzzle(m, 33, 2.9),
      nose(33.2, 3),
    ],
  },
  rabbit: {
    body: '#e4dcef',
    accent: 'seat-4',
    draw: (m) => [
      'BM14 25C10 19 10 6 14.5 4C19 2.5 22 13 22 22Z',
      'aM16.3 20.5C14.3 16.5 14 10 15.5 9.2C17.3 8.5 19 14 19.3 20Z',
      'BM26 22C26 13 29 6 35 6C40 6 43 10 43.5 14C43.7 16 41.5 16.5 40 15C38.5 13.5 37 13 36 14C34.5 16 34 20 34 25Z',
      'aM28.8 20C29 14 31 10 34.5 9.5C33 12 32 16 31.8 20.5Z',
      `B${whole('M24 18.5C15.5 18.5 10 23 8.5 29C7 34 7.5 38 11 41C14 43.5 19 44.5 24 44.5')}`,
      blush(36, 10.8),
      ...eyes(m, 31, 7.2),
      m === 'calm' ? 'mM20.6 37.6Q22.3 40.2 24 37.4Q25.7 40.2 27.4 37.6' : muzzle(m, 34.6, 3.2),
      nose(35, 2.1),
    ],
  },
  turtle: {
    body: 'leaf',
    accent: 'wood',
    draw: (m) => [
      'BM7 33L7 38.5C7 43.5 14.5 43.5 14.5 38.5L14.5 33ZM18 33L18 38.5C18 43.5 25.5 43.5 25.5 38.5L25.5 33Z',
      'AM3 32C3 18 9 8.5 17 8.5C25 8.5 31 18 31 32Z',
      'mM11.5 32L10.5 25L16 21L21.5 25M16 21L16 9M10.5 25L5 22.5',
      'LM5.5 30.5L28 30.5C31.5 30.5 31.5 36 28 36L5.5 36C2 36 2 30.5 5.5 30.5Z',
      `B${oval(33.8, 22.5, 12.3, 12)}`,
      ...eyes(m, 21, 5.5, 34, 2.4),
      mouth(m, 27, 3.3, 34),
    ],
  },
  bear: {
    body: 'wood',
    draw: (m) => [
      `B${pair(oval(11.5, 13.5, 7))}`,
      `l${pair(oval(11.5, 13.5, 3.2))}`,
      `B${whole('M24 10C13 10 5.5 17 5.5 27C5.5 37 13 43.5 24 43.5')}`,
      `l${oval(24, 33.8, 8.8, 7.2)}`,
      ...eyes(m, 24.5, 8.8),
      muzzle(m, 31.2, 3.3),
      nose(31, 3.2),
    ],
  },
  duck: {
    body: 'gold',
    accent: 'seat-1',
    draw: (m) => [
      'BM4 21.5C8 24.5 12 25.5 16 24.8C14.8 22.5 14.2 20 14.2 17.5C14.2 10.5 19.7 5.5 26.3 5.5C33 5.5 38 10.5 38 17C38 20.5 36.5 23 35.5 25C39.5 27 41.5 30 41.5 34C41.5 40 35.5 43.5 24 43.5C11 43.5 4 35 4 21.5Z',
      m === 'happy'
        ? 'AM36.5 14C40.5 13.8 45.5 14.5 45.5 16.8C45.5 18.3 43 18.8 41.5 19.3C43 20.3 44.3 21.5 43.8 23.2C43 25.3 38.5 24 36 21.8Z'
        : m === 'sad'
          ? 'AM37 16C40.5 16.5 45 18.5 45 21.3C45 23.3 40.5 22.8 36 21.5Z'
          : 'AM37 15.3C40.5 15.8 45.5 16.3 45.5 19C45.5 21.8 40.5 22.8 36 21.5Z',
      `r${oval(25, 22.5, 2.8, 1.8)}`,
      eye(m, 29.5, 16.8, 1, 2.8),
      'mM14 32C17 37 24 37.5 28 33',
    ],
  },
  goat: {
    body: '#efe8dc',
    accent: 'wood',
    draw: (m) => [
      `A${pair('M20 14C19.5 8 15 4 9.5 4C8 4 7.8 5.8 9 6.5C12 8.5 13.5 12 13.5 16Z')}`,
      `B${pair('M13 20C8.5 19.5 4.5 21.5 3 25C2.6 26 3 27 4 27.3C8 28.3 11.5 27 13.5 25Z')}`,
      `K${whole('M24 37L20 38C20 42 22 44.5 24 46')}`,
      `B${whole('M24 12C16 12 11 16.5 11 23C11 29 13.5 32 15 35.5C16.5 39.5 19.5 41.3 24 41.3')}`,
      blush(30, 8.5),
      ...eyes(m, 24.5, 6.2, 24, 2.5),
      mouth(m, 35, 2.9),
      nose(31.5, 2.2),
    ],
  },
  mouse: {
    body: '#c9cfdc',
    accent: 'seat-4',
    draw: (m) => [
      `B${pair(oval(12, 15, 9))}`,
      `a${pair(oval(12, 15, 5))}`,
      `B${whole('M24 16C15.5 16 9.5 22 9.5 29.5C9.5 37 17 43.5 24 43.5')}`,
      blush(34, 9.8),
      ...eyes(m, 28.5, 6.5),
      muzzle(m, 33.3, 2.9),
      nose(33.5, 2.4),
    ],
  },
  owl: {
    body: '#c49a78',
    accent: 'gold',
    draw: (m) => [
      `B${whole('M24 10C20 10 17 10.6 14.5 11.6L8.5 7C7.5 6.3 6.3 7 6.5 8.2L8 17C7 19.5 6.5 22 6.5 25.5C6.5 37 13 44 24 44')}`,
      `l${oval(24, 37, 9, 4.5)}`,
      `p${pair(oval(16.8, 23.5, 6.6))}`,
      ...eyes(m, 23.5, 7.2, 24, 3.1),
      `A${whole(m === 'happy' ? 'M24 29C21.5 29 20.8 30.5 21.5 32L24 36.5' : 'M24 29.5C22 29.5 21.2 30.8 21.8 32L24 35.5')}`,
    ],
  },
};

export const isAnimal = (name: string): name is AnimalName => Object.hasOwn(ANIMALS, name);

/** How much of the body color the light body holds over paper. */
export const LIGHT_BODY = 0.35;

/** One layer of an animal, ready to draw. */
export interface AnimalLayer {
  d: string;
  /** b body, l light body, a accent, p paper, k ink, r blush. Unset for a line. */
  fill?: 'b' | 'l' | 'a' | 'p' | 'k' | 'r';
  /** Whether it has an ink outline. */
  lined: boolean;
  width?: number;
  opacity?: number;
}

const made = new Map<string, AnimalLayer[]>();
/** The layers of one animal in one mood. */
export function animalLayers(name: AnimalName, mood: AnimalMood): AnimalLayer[] {
  const id = `${name} ${mood}`;
  let out = made.get(id);
  if (!out) {
    out = ANIMALS[name].draw(mood).map((l) => {
      const c = l[0];
      const low = c.toLowerCase();
      const fill = 'blapkr'.includes(low) ? (low as AnimalLayer['fill']) : undefined;
      return {
        d: l.slice(1),
        fill,
        lined: !fill || c !== low,
        width: c === 'm' ? 2.4 : c === 'K' ? 1.6 : undefined,
        opacity: c === 'r' ? 0.75 : undefined,
      };
    });
    made.set(id, out);
  }
  return out;
}

/** The hex color of an animal's paint. */
export const animalHex = (p: AnimalPaint): string =>
  Object.hasOwn(FIGURE_PAINTS, p) ? FIGURE_PAINTS[p as FigurePaint] : p;

/**
 * The name mini mode knows an animal by: `'fox'` when calm, and `'happy-fox'`
 * or `'sad-fox'` in another mood.
 */
export type AnimalArt = AnimalName | `${Exclude<AnimalMood, 'calm'>}-${AnimalName}`;

/** Every animal in every mood, by the name mini mode knows it by. */
export const animalArts = () =>
  (Object.keys(ANIMALS) as AnimalName[]).flatMap((n): AnimalArt[] => [n, `happy-${n}`, `sad-${n}`]);
/** The animal and mood a name stands for. */
export function animalOf(art: string): [AnimalName, AnimalMood] | undefined {
  if (isAnimal(art)) return [art, 'calm'];
  const [, mood, name] = /^(happy|sad)-(\w+)$/.exec(art) ?? [];
  return name && isAnimal(name) ? [name, mood as AnimalMood] : undefined;
}

/** One animal as an SVG document, whose fur is `currentColor`. */
export function animalSvg(name: AnimalName, mood: AnimalMood): string {
  const { ink, paper } = FIGURE_PAINTS;
  const accent = ANIMALS[name].accent;
  const fills = {
    b: 'currentColor',
    l: paper,
    a: accent ? animalHex(accent) : 'none',
    p: paper,
    k: ink,
    r: FIGURE_PAINTS['seat-4'],
  };
  const paths = animalLayers(name, mood).map(({ d, fill, lined, width, opacity }) => {
    const path = `<path d="${d}" fill="${fill ? fills[fill] : 'none'}"${lined ? '' : ' stroke="none"'}${width ? ` stroke-width="${width}"` : ''}${opacity ? ` opacity="${opacity}"` : ''}/>`;
    if (fill !== 'l') return path;
    // The fur laid thinly over paper mixes the two, whatever color the fur takes.
    const wash = `<path d="${d}" fill="currentColor" fill-opacity="${LIGHT_BODY}" stroke="none"/>`;
    return lined ? path + wash + `<path d="${d}" fill="none"/>` : path + wash;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" stroke="${ink}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</svg>`;
}

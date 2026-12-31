// Rebuilds a drawn icon from the few SVG parts the house style uses, so nothing
// else a model wrote reaches a browser, and holds it to the house palette.
import { BadAnswer } from './prompt';

export const INK = '#161616';
export const PAPER = '#fff';

/** The accent colors an icon may use. */
export const ACCENTS = {
  blue: '#7aa2ff',
  green: '#5fcf95',
  purple: '#c3a6ff',
  yellow: '#ffd84d',
  orange: '#ff9a62',
  pink: '#ff9ec4',
  teal: '#6fd3e0',
} as const;
export type Accent = keyof typeof ACCENTS;

/** The root element for a square canvas `size` units wide. */
export const rootOf = (size = 256) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" fill="#fff" stroke="${INK}" stroke-width="${Math.round(((size * 14) / 256) * 100) / 100}" stroke-linejoin="round" stroke-linecap="round">`;
export const ROOT = rootOf();

const MAX_SHAPES = 60;
const MAX_DEPTH = 6;
const MAX_PATH = 3000;

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as Rgb;
};
const hue = ([r, g, b]: Rgb) => {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const NAMED: Record<string, string> = {
  white: PAPER,
  black: INK,
  ...ACCENTS,
  red: '#ff7b72',
  gold: ACCENTS.yellow,
  cyan: ACCENTS.teal,
};

const isHex = (c: string) => /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(c);

/** Ink, paper, `none`, or another color as six hex digits. */
function paint(v: string): string {
  const c = v.trim().toLowerCase();
  if (c === 'none' || c === 'transparent') return 'none';
  const hex = Object.hasOwn(NAMED, c) ? NAMED[c] : c;
  if (!isHex(hex)) throw new BadAnswer(`"${v.slice(0, 30)}" isn't a flat hex color.`);
  const p = rgb(hex);
  const spread = Math.max(...p) - Math.min(...p);
  if (spread < 40) return (p[0] + p[1] + p[2]) / 3 < 128 ? INK : PAPER;
  return `#${p.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}
const colored = (c: string) => c !== INK && c !== PAPER && c !== 'none';

/** The accent nearest in hue to `color`. */
export function nearest(color: string): Accent {
  const h = hue(rgb(color));
  const off = (a: Accent) => {
    const d = Math.abs(hue(rgb(ACCENTS[a])) - h);
    return Math.min(d, 360 - d);
  };
  return (Object.keys(ACCENTS) as Accent[]).reduce((a, b) => (off(b) < off(a) ? b : a));
}

/** The color other than ink and paper used most. */
function commonest(colors: string[]): string | null {
  const uses = new Map<string, number>();
  for (const c of colors) if (colored(c)) uses.set(c, (uses.get(c) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** The accent color any SVG uses most. */
export const accentIn = (svg: string) =>
  commonest(
    [...svg.matchAll(/(?:fill|stroke)\s*[:=]\s*["']?\s*(#[0-9a-fA-F]{3,6})\b/g)]
      .map((m) => m[1].toLowerCase())
      .filter(isHex)
      .map(paint),
  );

const NUM = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?`;
const ONE = new RegExp(`^${NUM}$`);
const numbers = (v: string) => (v.match(new RegExp(NUM, 'g')) ?? []).map(Number);
/** The numbers in a list, or none when it holds anything else. */
const list = (v: string) =>
  v.length <= MAX_PATH && !v.replace(new RegExp(NUM, 'g'), ' ').replace(/[\s,]/g, '')
    ? numbers(v)
    : [];
const round = (n: number) => String(Math.round(n * 100) / 100);

function number(k: string, v: string) {
  const n = Number(v.trim().replace(/px$/, ''));
  if (!ONE.test(v.trim().replace(/px$/, '')) || !(Math.abs(n) <= 2000))
    throw new BadAnswer(`${k}="${v.slice(0, 30)}" isn't a usable number.`);
  return n;
}

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Whether `d` is path data a browser draws to the end. */
function isPath(d: string) {
  if (d.length > MAX_PATH || !/^\s*[mM]/.test(d)) return false;
  const num = new RegExp(`[\\s,]*(${NUM})`, 'y');
  const flag = /[\s,]*[01]/y;
  const gap = /[\s,]*/y;
  let i = 0;
  const skip = () => {
    gap.lastIndex = i;
    gap.exec(d);
    i = gap.lastIndex;
  };
  while (i < d.length) {
    const c = d[i++].toLowerCase();
    if (!Object.hasOwn(ARGS, c)) return false;
    skip();
    const n = ARGS[c];
    if (!n) continue;
    do {
      for (let k = 0; k < n; k++) {
        const arc = c === 'a' && (k === 3 || k === 4);
        const re = arc ? flag : num;
        re.lastIndex = i;
        const m = re.exec(d);
        if (!m || (!arc && !(Math.abs(Number(m[1])) <= 2000))) return false;
        i = re.lastIndex;
      }
      skip();
    } while (i < d.length && !/[a-z]/i.test(d[i]));
  }
  return true;
}

const MOVES: Record<string, number[]> = {
  translate: [1, 2],
  scale: [1, 2],
  rotate: [1, 3],
  matrix: [6],
  skewX: [1],
  skewY: [1],
};

function transform(v: string) {
  const out: string[] = [];
  const rest = v.replace(/([a-zA-Z]+)\s*\(([^()]*)\)[\s,]*/g, (_, f: string, a: string) => {
    const n = list(a);
    if (
      !Object.hasOwn(MOVES, f) ||
      !MOVES[f].includes(n.length) ||
      n.some((x) => !(Math.abs(x) <= 2000))
    )
      throw new BadAnswer(`transform="${v.slice(0, 40)}" isn't usable.`);
    out.push(`${f}(${n.map(round).join(' ')})`);
    return '';
  });
  if (rest.trim() || !out.length || out.length > 6)
    throw new BadAnswer(`transform="${v.slice(0, 40)}" isn't usable.`);
  return out.join(' ');
}

const SHAPES: Record<string, { need: string[]; may?: string[] }> = {
  g: { need: [] },
  rect: { need: ['width', 'height'], may: ['x', 'y', 'rx', 'ry'] },
  circle: { need: ['r'], may: ['cx', 'cy'] },
  ellipse: { need: ['rx', 'ry'], may: ['cx', 'cy'] },
  line: { need: [], may: ['x1', 'y1', 'x2', 'y2'] },
  polygon: { need: ['points'] },
  path: { need: ['d'] },
};
/** Parts that change nothing drawn. */
const SKIPPED = new Set(['title', 'desc', 'metadata']);
const IGNORED = new Set([
  'id',
  'class',
  'role',
  'stroke-linejoin',
  'stroke-linecap',
  'stroke-miterlimit',
  'vector-effect',
  'shape-rendering',
  'stroke-dashoffset',
  'clip-rule',
]);

interface Node {
  tag: string;
  attrs: [string, string][];
  kids: Node[];
}

function attribute(tag: string, k: string, v: string): [string, string] | null {
  const shape = SHAPES[tag];
  if (IGNORED.has(k) || k.startsWith('aria-') || k.startsWith('data-')) return null;
  if (k === 'd' && tag === 'path') {
    if (!isPath(v.trim())) throw new BadAnswer(`The path "${v.slice(0, 40)}" isn't valid.`);
    return [k, v.trim().replace(/\s+/g, ' ')];
  }
  if (k === 'points' && shape.need.includes(k)) {
    const n = list(v);
    if (n.length < 4 || n.length % 2 || n.some((x) => !(Math.abs(x) <= 2000)))
      throw new BadAnswer(`The points "${v.slice(0, 40)}" aren't valid.`);
    return [k, n.map(round).join(' ')];
  }
  if (shape.need.includes(k) || shape.may?.includes(k)) return [k, round(number(k, v))];
  switch (k) {
    case 'fill':
    case 'stroke':
      return [k, paint(v)];
    case 'stroke-width':
      return [k, round(Math.min(200, Math.max(0, number(k, v))))];
    case 'stroke-dasharray': {
      if (v.trim() === 'none') return [k, 'none'];
      const n = v.length <= 60 ? list(v) : [];
      if (!n.length || n.some((x) => !(x >= 0 && x <= 500)))
        throw new BadAnswer("A stroke-dasharray isn't valid.");
      return [k, n.map(round).join(' ')];
    }
    case 'transform':
      return [k, transform(v)];
    case 'fill-rule':
      return v === 'evenodd' ? [k, v] : null;
    case 'opacity':
    case 'fill-opacity':
    case 'stroke-opacity':
      if (number(k, v) >= 1) return null;
      throw new BadAnswer('Use flat, opaque colors without opacity.');
  }
  throw new BadAnswer(`The attribute ${k.slice(0, 30)} isn't supported.`);
}

const TAG = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATTR = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function forbid(k: string, v: string) {
  if (/^on|href$|^style$/i.test(k) || /url\s*\(/i.test(v))
    throw new BadAnswer(`The attribute ${k.slice(0, 30)} isn't allowed.`);
}

/** Reads the shapes of one `<svg>` element. */
function parse(svg: string): { root: Node; head: string } {
  const root: Node = { tag: 'svg', attrs: [], kids: [] };
  let head = ROOT;
  const open: Node[] = [];
  let skipping: string | null = null;
  let shapes = 0;
  let i = 0;
  let begun = false;
  while (i < svg.length) {
    const at = svg.indexOf('<', i);
    const text = svg.slice(i, at < 0 ? svg.length : at);
    if (text.trim() && !skipping) throw new BadAnswer('Draw with shapes only, without text.');
    if (at < 0) break;
    if (svg.startsWith('<!--', at)) {
      const end = svg.indexOf('-->', at);
      if (end < 0) throw new BadAnswer('A comment is not closed.');
      i = end + 3;
      continue;
    }
    TAG.lastIndex = at;
    const m = TAG.exec(svg);
    if (!m) throw new BadAnswer(`"${svg.slice(at, at + 30)}" isn't valid SVG.`);
    i = TAG.lastIndex;
    const [, close, tag, raw, self] = m;
    if (skipping) {
      if (close && tag === skipping) skipping = null;
      continue;
    }
    if (close) {
      if (open.pop()?.tag !== tag) throw new BadAnswer(`</${tag.slice(0, 20)}> closes nothing.`);
      if (!open.length) break;
      continue;
    }
    const attrs = [...raw.matchAll(ATTR)].map((a) => [a[1], a[2] ?? a[3]] as [string, string]);
    if (!begun) {
      begun = true;
      if (tag !== 'svg' || self) throw new BadAnswer('The drawing is empty.');
      // An edited icon may keep the canvas it had.
      const box = attrs.find(([k]) => k === 'viewBox')?.[1];
      if (box !== undefined) {
        const [x, y, w, h, ...rest] = list(box);
        if (x !== 0 || y !== 0 || w !== h || rest.length || !(w >= 16 && w <= 1024))
          throw new BadAnswer('Use viewBox="0 0 256 256".');
        head = rootOf(w);
      }
      // Other defaults on the root carry over to the shapes.
      for (const [k, v] of attrs) {
        forbid(k, v);
        const a = ['fill', 'stroke', 'stroke-width', 'fill-rule'].includes(k)
          ? attribute('g', k, v)
          : null;
        if (a && !head.includes(` ${a[0]}="${a[1]}"`)) root.attrs.push(a);
      }
      open.push(root);
      continue;
    }
    if (SKIPPED.has(tag)) {
      if (!self) skipping = tag;
      continue;
    }
    if (!Object.hasOwn(SHAPES, tag))
      throw new BadAnswer(
        `<${tag.slice(0, 20)}> isn't supported. Use only g, path, rect, circle, ellipse, line, and polygon.`,
      );
    const parent = open.at(-1)!;
    if (parent.tag !== 'svg' && parent.tag !== 'g')
      throw new BadAnswer(`Only <g> can hold other shapes.`);
    const node: Node = { tag, attrs: [], kids: [] };
    for (const [k, v] of attrs) {
      forbid(k, v);
      const a = attribute(tag, k, v);
      if (a && !node.attrs.some(([o]) => o === k)) node.attrs.push(a);
    }
    for (const k of SHAPES[tag].need)
      if (!node.attrs.some(([o]) => o === k)) throw new BadAnswer(`A <${tag}> has no ${k}.`);
    if (tag !== 'g' && ++shapes > MAX_SHAPES)
      throw new BadAnswer(`Use fewer shapes, at most ${MAX_SHAPES}.`);
    parent.kids.push(node);
    if (!self) {
      if (open.length > MAX_DEPTH) throw new BadAnswer('Nest fewer groups.');
      open.push(node);
    }
  }
  if (open.length) throw new BadAnswer('The SVG is not closed.');
  if (shapes < 2) throw new BadAnswer('Draw the icon with at least two shapes.');
  return { root, head };
}

const print = (n: Node, depth: number): string => {
  const pad = '  '.repeat(depth);
  const head = `${pad}<${n.tag}${n.attrs.map(([k, v]) => ` ${k}="${v}"`).join('')}`;
  return n.kids.length
    ? `${head}>\n${n.kids.map((k) => print(k, depth + 1)).join('\n')}\n${pad}</${n.tag}>`
    : `${head}/>`;
};

/**
 * An icon in the house style, rebuilt from `svg`. Every color becomes ink,
 * paper, or the one `accent`, by default the nearest to the one used most.
 * Throws `BadAnswer`.
 */
export function cleanIcon(svg: string, most = 6 * 1024, accent?: string): string {
  if (svg.length > most * 2) throw new BadAnswer('The drawing is too detailed. Simplify it.');
  const { root, head } = parse(svg.trim());
  const all: Node[] = [];
  const walk = (n: Node) => {
    all.push(n);
    n.kids.forEach(walk);
  };
  walk(root);
  const painted = (k: string) => k === 'fill' || k === 'stroke';
  const used = commonest(all.flatMap((n) => n.attrs.filter(([k]) => painted(k)).map(([, v]) => v)));
  const one = accent ?? (used && ACCENTS[nearest(used)]);
  for (const n of all)
    n.attrs = n.attrs.map(([k, v]) => [k, one && painted(k) && colored(v) ? one : v]);
  const body = root.attrs.length
    ? [print({ ...root, tag: 'g' }, 1)]
    : root.kids.map((k) => print(k, 1));
  const out = `${head}\n${body.join('\n')}\n</svg>\n`;
  if (out.length > most) throw new BadAnswer('The drawing is too detailed. Simplify it.');
  return out;
}

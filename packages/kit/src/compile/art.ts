// Pictures a game keeps in `art/`, which its view and its mini view both name.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { SOURCE_LIMITS } from '../platform/editor';
import { isId } from '../runtime/check';
import type { ArtShape, KeptArt } from '../ui/kept';

export const ART_DIR = 'art';
export const ART_LIMITS = {
  /** Pictures in one game. */
  files: SOURCE_LIMITS.artFiles,
  /** Bytes of all of them together. They travel inside the view. */
  bytes: 128 * 1024,
} as const;

const TYPES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export interface ArtFile {
  type: string;
  data: string | Uint8Array;
  /** Set when the SVG paints with `currentColor`, which takes the color it is shown in. */
  tinted?: Exclude<KeptArt, string>;
}

const textOf = (body: string | Uint8Array) =>
  typeof body === 'string' ? body : new TextDecoder().decode(body);

/**
 * Whether a game shares the pictures in `art/`: it has a mini view, or shows
 * them with `<Figure art>`. Other games may keep ordinary images there.
 */
export function sharesArt(files: Record<string, string | Uint8Array>): boolean {
  let figure = false;
  let art = false;
  for (const [path, body] of Object.entries(files)) {
    if (!/\.[jt]sx?$/.test(path)) continue;
    const code = textOf(body);
    if (/^mini\.[jt]s$/.test(path) && code.includes('defineMini')) return true;
    figure ||= /\bFigure\b/.test(code);
    art ||= /\bart\s*[=:]/.test(code);
  }
  return figure && art;
}

/** The pictures under `art/` by name. Throws on one that can't be used. */
export function artFiles(files: Record<string, string | Uint8Array>): Record<string, ArtFile> {
  const out: Record<string, ArtFile> = {};
  const paths = Object.keys(files).filter((f) => posix.dirname(f) === ART_DIR);
  if (!paths.length || !sharesArt(files)) return out;
  let bytes = 0;
  for (const path of paths.sort()) {
    const ext = posix.extname(path);
    if (!TYPES[ext]) {
      if (/^\.(jpe?g|webp|gif)$/.test(ext)) throw new Error(`${path}: use .svg or .png in art/`);
      continue;
    }
    const name = posix.basename(path, ext);
    if (!isId(name))
      throw new Error(`${path}: name pictures like rosette.svg, starting with a letter`);
    if (Object.hasOwn(out, name)) throw new Error(`${path}: another picture is named ${name}`);
    out[name] = { type: TYPES[ext], data: files[path] };
    const svg = ext === '.svg' ? textOf(files[path]) : '';
    if (svg.includes('currentColor')) {
      try {
        out[name].tinted = tintedSvg(svg);
      } catch (e) {
        throw new Error(`${path}: ${(e as Error).message}`);
      }
    }
    bytes += files[path].length;
  }
  if (Object.keys(out).length > ART_LIMITS.files)
    throw new Error(`A game has at most ${ART_LIMITS.files} pictures in art/`);
  if (bytes > ART_LIMITS.bytes)
    throw new Error(
      `The pictures in art/ take ${Math.ceil(bytes / 1024)} KB, over the limit of ${ART_LIMITS.bytes / 1024} KB`,
    );
  return out;
}

const SHAPES = new Set(['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
const TRAITS = new Set(
  (
    'd cx cy r rx ry x y x1 y1 x2 y2 width height points transform fill fill-opacity fill-rule ' +
    'stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit ' +
    'stroke-dasharray stroke-dashoffset opacity paint-order'
  ).split(' '),
);
const UNREAD = new Set(['xmlns', 'version', 'id', 'class', 'role', 'aria-hidden', 'aria-label']);
const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
/** What an SVG starts with where its root says nothing. */
const BARE = {
  fill: '#000',
  stroke: 'none',
  strokeWidth: '1',
  strokeLinecap: 'butt',
  strokeLinejoin: 'miter',
};

/**
 * Reads an SVG that paints with `currentColor` into plain shapes, which a
 * view draws in place so that the color can change. `color` on the root is
 * the color it usually has.
 */
function tintedSvg(svg: string): Exclude<KeptArt, string> {
  const body = svg.replace(/<\?xml[^>]*\?>|<!--[\s\S]*?-->|<title>[^<]*<\/title>/g, '');
  const tag =
    /\s*(?:<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>)/y;
  const open: ArtShape[] = [];
  let root: ArtShape | undefined;
  let usual: string | undefined;
  let at = 0;
  while (body.slice(at).trim()) {
    tag.lastIndex = at;
    const m = tag.exec(body);
    if (!m) throw new Error('an SVG with currentColor holds only plain shapes');
    at = tag.lastIndex;
    if (m[1]) {
      if (open.pop()?.[0] !== m[1]) throw new Error(`</${m[1]}> closes nothing`);
      continue;
    }
    const name = m[2];
    const top = !open.length;
    if (top ? name !== 'svg' || root : !SHAPES.has(name))
      throw new Error(`an SVG with currentColor can't hold <${name}> here`);
    const traits: Record<string, string> = top ? { ...BARE } : {};
    for (const [, k, a, b] of m[3].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const v = (a ?? b).trim();
      if (UNREAD.has(k) || k.startsWith('xmlns:') || (top && (k === 'width' || k === 'height')))
        continue;
      if (top && k === 'color') {
        const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(v)?.[1].toLowerCase();
        if (!hex) throw new Error('give color on <svg> as a hex color, such as #ff9a62');
        usual = `#${hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex}`;
        continue;
      }
      if (!(top ? k === 'viewBox' || TRAITS.has(k) : TRAITS.has(k)))
        throw new Error(`an SVG with currentColor can't use ${k}`);
      if (!/^[\w\s.,#%()+-]*$/.test(v) || /url\s*\(/i.test(v))
        throw new Error(`${k}="${v.slice(0, 40)}" isn't a plain value`);
      traits[camel(k)] = v;
    }
    const shape: ArtShape = [name, traits];
    if (top) root = shape;
    else {
      const parent = open[open.length - 1];
      parent[2] ??= [];
      parent[2].push(shape);
    }
    if (!m[4]) open.push(shape);
  }
  if (!root || open.length) throw new Error('this SVG is cut short');
  const { viewBox: box, ...traits } = root[1];
  if (!box) throw new Error('give <svg> a viewBox');
  const shapes: ArtShape = ['g', traits, root[2] ?? []];
  return usual ? { box, shapes, usual } : { box, shapes };
}

/** What a mini view learns of the pictures: their names, and the usual color of those that have one. */
export const artNames = (art: Record<string, ArtFile>): (string | [string, string])[] =>
  Object.entries(art).map(([name, f]) => (f.tinted?.usual ? [name, f.tinted.usual] : name));

/** Each picture as a view shows it: an address, or shapes whose color can change. */
export function artAddresses(art: Record<string, ArtFile>): Record<string, KeptArt> {
  return Object.fromEntries(
    Object.entries(art).map(([name, { type, data, tinted }]): [string, KeptArt] => [
      name,
      tinted ?? `data:${type};base64,${Buffer.from(data).toString('base64')}`,
    ]),
  );
}

/** The pictures a game folder on disk shares with its mini view. */
export function readArt(dir: string): Record<string, ArtFile> {
  const at = join(dir, ART_DIR);
  if (!existsSync(at)) return {};
  const files: Record<string, string | Uint8Array> = { 'mini.ts': 'defineMini' };
  for (const f of readdirSync(at))
    if (/\.(svg|png|jpe?g|webp|gif)$/.test(f)) files[`${ART_DIR}/${f}`] = readFileSync(join(at, f));
  return artFiles(files);
}

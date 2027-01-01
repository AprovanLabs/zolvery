// Pictures a game keeps in `art/`, which its view and its mini view both name.
import { posix } from 'node:path';
import { isId } from '../runtime/check';

export const ART_DIR = 'art';
export const ART_LIMITS = {
  /** Pictures in one game. */
  files: 32,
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
    out[name] = { type: TYPES[posix.extname(path)], data: files[path] };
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

/** Each picture as an address a view can show. */
export function artAddresses(art: Record<string, ArtFile>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(art).map(([name, { type, data }]) => [
      name,
      `data:${type};base64,${Buffer.from(data).toString('base64')}`,
    ]),
  );
}

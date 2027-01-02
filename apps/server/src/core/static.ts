import { readFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import type { Config } from './config';
import { type Body, fileBody, HttpError, IMMUTABLE, Reply } from './http';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * The app's own policy. `frame-src` keeps game frames from navigating away.
 * `connect` adds outside origins the app may reach. It is the same on every
 * page, since the service worker compares policies across pages.
 */
export function appPolicy(config: Config, path: string, connect: readonly string[] = []): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    ["connect-src 'self'", ...connect].join(' '),
    "worker-src 'self'",
    `frame-src ${config.frameOrigin ?? "'self'"}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    `frame-ancestors ${path.startsWith('/embed/') ? '*' : "'none'"}`,
  ].join('; ');
}

export const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** Rewrites the app's page for one address. */
export type Dress = (html: string) => Promise<{ html: string; headers?: Record<string, string> }>;

/** Applies each rewrite in turn. */
export const dressAll =
  (all: Dress[]): Dress =>
  async (html) => {
    let out: Awaited<ReturnType<Dress>> = { html };
    for (const dress of all) {
      const next = await dress(out.html);
      out = {
        html: next.html,
        headers: out.headers ? { ...out.headers, ...next.headers } : next.headers,
      };
    }
    return out;
  };

export async function serveStatic(
  config: Config,
  path: string,
  dress?: Dress,
  connect?: readonly string[],
): Promise<Reply> {
  const root = join(config.distDir, 'web');
  let file: string;
  try {
    file = join(root, decodeURIComponent(path));
  } catch {
    throw new HttpError(400, 'Bad address');
  }
  if (file !== root && !file.startsWith(root + sep)) throw new HttpError(404, 'Not found');
  const immutable = path.startsWith('/assets/');
  let body: Body | null = await fileBody(file, immutable);
  let more: Record<string, string> | undefined;
  if (!body) {
    if (immutable || extname(path)) throw new HttpError(404, 'Not found');
    file = join(root, 'index.html');
    body = await fileBody(file, false);
    if (!body) throw new HttpError(404, 'Not found');
    if (dress) ({ html: body, headers: more } = await dress(await readFile(file, 'utf8')));
  }
  return new Reply(body, {
    ...more,
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': immutable ? IMMUTABLE : 'no-cache',
    'content-security-policy': appPolicy(config, path, connect),
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  });
}

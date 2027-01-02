// One local server for capture and compositing.
// /w/ is WORK, /r/ the repo, /k/ this toolkit, /i/<slug> a game's icon, /p/<id> a page held in memory.
import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { KIT, REPO, WORK, catalog } from './env.mjs';
import { css } from './brand.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.mp3': 'audio/mpeg' };
const ROOTS = { w: WORK, r: REPO, k: KIT };
const pages = new Map();
let running, n = 0;

const gameDir = (v) => [`${REPO}/dist/games/${v}`, `${WORK}/games/${v}`].find(existsSync);
let games;
const game = (v) => {
  if (!games?.has(v)) games = new Map(catalog().flatMap((g) => [[g.slug, g], [g.version, g]]));
  return games.get(v);
};
export const icon = (slug) => `${base()}/i/${slug}`;

function find(p) {
  if (p === '/brand.css') return ['text/css', css];
  if (p === '/cap') return ['text/html', '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>html,body{margin:0;background:#fff;overflow:hidden}iframe{display:block;border:0;width:100%;height:300px}</style><div id=stage></div><script src="/w/build/host.js"></script>'];
  if (p.startsWith('/p/')) return pages.has(p) ? ['text/html', pages.get(p)] : null;
  let m = p.match(/^\/i\/([\w-]+)$/);
  if (m) {
    const own = `${REPO}/games/${m[1]}/icon.svg`;
    const g = existsSync(own) ? null : game(m[1]);
    const f = g ? `${g.root}/${g.version}/icon` : own;
    return existsSync(f) ? [g?.iconType ?? 'image/svg+xml', readFileSync(f)] : null;
  }
  if ((m = p.match(/^\/f\/(\w+)$/))) { const g = game(m[1]); return g && ['text/html', readFileSync(`${g.root}/${g.version}/frame.html`), g.frameHeaders]; }
  if ((m = p.match(/^\/g\/(\w+)\/([\w\/.-]+)$/)) && !p.includes('..')) {
    const f = `${gameDir(m[1])}/${m[2]}`;
    return existsSync(f) ? [f.endsWith('.json') ? 'application/json' : 'text/plain', readFileSync(f)] : null;
  }
  m = p.match(/^\/([wrk])\/(.*)$/);
  let f;
  if (m) {
    f = resolve(ROOTS[m[1]], m[2]);
    if (!f.startsWith(ROOTS[m[1]] + sep)) return null;
  }
  if (!f || !existsSync(f) || !statSync(f).isFile()) return null;
  return [TYPES[extname(f)] ?? 'application/octet-stream', readFileSync(f)];
}

/** Starts the server once per process. */
export function serve() {
  running ??= new Promise((ok) => {
    const s = http.createServer((req, res) => {
      const hit = find(decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!hit) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': hit[0], ...hit[2] });
      res.end(hit[1]);
    });
    s.listen(0, '127.0.0.1', () => { running.base = `http://127.0.0.1:${s.address().port}`; s.unref(); ok(running.base); });
  });
  return running;
}
export const base = () => running.base;
/** Serves an HTML string and returns its URL. */
export function page(html) { const p = `/p/${n++}`; pages.set(p, html); return base() + p; }

let browser;
async function start(more = []) {
  const { chromium } = await import('@playwright/test');
  return chromium.launch({ args: ['--disable-features=IsolateOrigins,site-per-process', '--disable-site-isolation-trials', '--hide-scrollbars', '--font-render-hinting=none', ...more] });
}
export async function launch() {
  browser ??= start().catch((e) => { browser = undefined; throw e; }); // setup installs the browser after a failed launch
  return browser;
}
/**
 * A browser of its own whose one window is w×h at a true scale. Emulated scaling can drop
 * composited layers beside a scaled game frame. Open its context with `viewport: null`.
 */
export const launchWindow = (w, h, dpr) => start([`--force-device-scale-factor=${dpr}`, `--window-size=${w},${h}`]);
export async function quit() { if (browser) await (await browser).close(); browser = undefined; }

// Filming the real web app. Starts a throwaway local server whose AI builder replays
// recorded answers, signs in made-up people, and records pages.
import type { Page, Locator } from '@playwright/test';
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { pathToFileURL } from 'node:url';
import { ANDROID_SHELL, SHELL_PARAM, botName, sharePath } from 'zolvery/platform';
import { periodEnd } from 'zolvery/runtime';
import { FPS, KIT, REPO, WORK, dir, frameFile, sleep } from '../kit/env.mjs';
import { launch } from '../kit/server.mjs';
import { fresh, saveMeta, stillFile } from '../kit/takes.mjs';
import { open, type Cap } from './lib';
import { clockScript, extend, grabber, recorder } from './recorder';
import { config } from './setup';
import { sim } from './sim';

let server: ChildProcess | null = null, APP = '', data = '';
const invited = new Set<string>();

const freePort = () => new Promise<number>((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address() as net.AddressInfo; s.close(() => ok(port)); }); });

/** Starts the local server once and returns its address. */
export async function app() {
  if (server) return APP;
  const port = await freePort();
  APP = `http://127.0.0.1:${port}`;
  data = `${WORK}/app-${process.pid}`;
  rmSync(data, { recursive: true, force: true });
  dir(data);
  const log = openSync(`${WORK}/app.log`, 'w');
  // A clean environment, so no real keys or settings reach this server. The key is a placeholder.
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port), HOST: '127.0.0.1', ORIGIN: APP, DATA_DIR: data,
    ZOLVERY_DEV: '1', ZOLVERY_MODERATOR: 'mod@example.test', OPENROUTER_API_KEY: 'replay-only', ZOLVERY_AI_BUDGET: '20' };
  server = fork(`${REPO}/dist/server.mjs`, [], { cwd: REPO, env, execArgv: ['--import', pathToFileURL(`${KIT}/capture/replay.mjs`).href], stdio: ['ignore', log, log, 'ipc'] });
  process.on('exit', stopApp);
  for (let i = 0; i < 150; i++) {
    if (server.exitCode !== null) break;
    if (await fetch(`${APP}/health`).then((r) => r.ok, () => false)) return APP;
    await sleep(200);
  }
  throw new Error('The local server did not start:\n' + readFileSync(`${WORK}/app.log`, 'utf8').slice(-2000));
}
export function stopApp() {
  if (!server) return;
  server.kill(); server = null;
  rmSync(data, { recursive: true, force: true });
}
/** Controls recorded AI answers: 'hold' queues them, 'next' lets one through, 'release' lets all go. */
export async function replay(cmd: 'hold' | 'next' | 'release') { const done = once(server!, 'message'); server!.send(cmd); await done; }

export const post = async (p: Page, path: string, body: any = {}) => {
  let r = await p.request.post('/api' + path, { data: body });
  for (let i = 0; i < 10 && r.status() === 429; i++) { await sleep(1500); r = await p.request.post('/api' + path, { data: body }); }
  const j = await r.json();
  if (!r.ok()) throw new Error(path + ' ' + JSON.stringify(j));
  return j;
};
export const get = async (p: Page, path: string) => (await p.request.get('/api' + path)).json();
export const ready = async (p: Page, ms = 600) => { await p.locator('.game-frame[data-ready]').first().waitFor({ timeout: 30000 }); await sleep(ms); };
export const shot = (p: Page, name: string, o: any = {}) => p.screenshot({ path: stillFile(name), ...o });

async function signIn(p: Page, code: string, name = code) {
  const start = await p.request.get('/api/auth/signin', { maxRedirects: 0 });
  const state = new URL(start.headers().location, 'http://x').searchParams.get('state')!;
  await p.request.get(`/api/auth/callback?${new URLSearchParams({ state, code })}`, { maxRedirects: 0 });
  const { actor } = await get(p, '/session');
  if (actor.terms) await post(p, '/account/terms', { version: actor.terms.version });
  await post(p, '/account/name', { name }).catch((e) => console.error(e.message));
}

/**
 * Opens the app as a signed-in person, or as a guest when `name` is null.
 * `maker` invites them to the AI builder. `clock` installs the virtual clock for `film()`.
 * `touch` acts as a phone. `android` opens the site as the Android app does, with only the games
 * that app offers, less any slugs in `hide` and with the slugs in `first` leading the list.
 * `left` sets the minutes left before the next daily games.
 */
export async function person(name: string | null, o: any = {}) {
  const b = await launch();
  const ctx = await b.newContext({ baseURL: await app(), viewport: { width: o.w ?? 400, height: o.h ?? 720 }, deviceScaleFactor: o.dpr ?? 2, serviceWorkers: 'block', colorScheme: 'light', hasTouch: !!o.touch, isMobile: !!o.touch });
  await ctx.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem('zolvery.known', '"all"');
    (window as any).got = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void (window as any).got.push(t) } });
  });
  if (o.clock) await ctx.addInitScript({ content: clockScript() + `;(() => { const now = Date.now; window.__at = 0; Date.now = () => window.__at || now(); ${o.random ? `if (window === top) Math.random = () => ${o.random};` : ''} })();` });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  if (name) {
    const code = o.code ?? name.toLowerCase();
    await signIn(page, code, name);
    if (o.maker && !invited.has(code)) {
      invited.add(code);
      const mod = await person('Mod', { code: 'mod' });
      const { token } = await post(mod, '/invites', { note: code });
      await mod.context().close();
      await post(page, '/invites/accept', { token });
    }
  }
  if (o.left) await ctx.addInitScript((shift: number) => {
    if (window !== window.top) return;
    const now = Date.now; Date.now = () => now() + shift;
  }, periodEnd('day', Date.now())! - Date.now() - o.left * 60000);
  if (o.android) {
    const offered = await offeredGames();
    for (const slug of o.hide ?? []) offered.delete(slug);
    await page.route(/\/api\/games(\?.*)?$/, async (r) => {
      const res = await r.fetch();
      const rank = (g: any) => { const i = (o.first ?? []).indexOf(g.slug); return i < 0 ? Infinity : i; };
      const list = (await res.json()).filter((g: any) => offered.has(g.slug));
      if (o.first) list.sort((a: any, b: any) => rank(a) - rank(b) || 0);
      await r.fulfill({ response: res, json: list });
    });
    // The app's own launch address. The tab remembers it from here on.
    await page.goto(`/?${SHELL_PARAM}=${ANDROID_SHELL}`);
  }
  if (o.day) await page.route('**/api/session', async (r) => { const res = await r.fetch(); const j = await res.json(); j.day = o.day; await r.fulfill({ response: res, json: j }); });
  return page;
}

/** Slugs of the games the phone apps offer. */
async function offeredGames(): Promise<Set<string>> {
  const r = await fetch(`${await app()}/api/app/catalog`);
  if (!r.ok) throw new Error('This build has no app catalog (/api/app/catalog). Run pnpm build on a checkout that has it');
  return new Set((await r.json()).games.map((g: any) => g.slug));
}

/**
 * Opens a game on this device, already played through `log`. `o` takes the same seed, seats,
 * and settings as `sim().start()`. The first seat is the player unless `shared` is set.
 */
export async function resume(p: Page, slug: string, o: any, log: any[]) {
  const { version } = await get(p, `/games/${slug}`);
  // Seats carry the names the app gives them.
  const cfg = await config(slug, sim(slug).m, o), n = cfg.seats.length;
  cfg.seats.forEach((s: any, i: number) => { s.name = o.names?.[i] ?? (s.bot ? botName(i, n - 1) : n > 1 ? `Player ${i + 1}` : 'You'); });
  if (!p.url().startsWith(APP)) await p.goto('/terms');
  await p.evaluate(([slug, kept]: any) => {
    localStorage.setItem(`zolvery.kept.${slug}`, JSON.stringify(kept));
    localStorage.setItem('zolvery.kept', JSON.stringify([slug]));
  }, [slug, { version, config: cfg, log, at: Date.now() }]);
  await p.goto(`/play/${slug}?mode=local`);
  await ready(p, 1200);
}

/**
 * Saves a still of a game inside the app, for moments only the capture harness can set up,
 * such as a chosen deal or a goal about to happen. `act` brings the harness to that moment.
 */
export async function staged(p: Page, slug: string, name: string, o: any, act: (c: Cap) => Promise<any>) {
  await p.goto(`/play/${slug}?mode=local`);
  await ready(p, 800);
  const box = (await p.locator('iframe').first().boundingBox())!;
  const w = Math.round(box.width), h = Math.round(p.viewportSize()!.height - box.y);
  const c = await open(slug, { w, h, dpr: await p.evaluate(() => devicePixelRatio), touch: true, ...o });
  let png: string;
  try { await act(c); png = (await c.page.screenshot()).toString('base64'); } finally { await c.close(); }
  await p.evaluate(([src, x, y, w]: any) => {
    const i = new Image();
    i.src = `data:image/png;base64,${src}`;
    i.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${w}px;z-index:50`;
    document.body.append(i);
    return i.decode();
  }, [png, box.x, box.y, w]);
  await shot(p, name);
}

/** Has the AI builder make a game from a recorded prompt and returns its id. */
export async function build(p: Page, prompt: string) {
  let job = await post(p, '/assist/games', { prompt });
  while (['thinking', 'checking', 'drawing'].includes(job.status)) { await sleep(300); job = await get(p, `/assist/jobs/${job.id}`); }
  if (!job.game) throw new Error('The builder failed: ' + JSON.stringify(job).slice(0, 500));
  return job.game as string;
}

/** Opens a table between two people. */
export async function table(a: Page, b: Page, game: string, o: any = { pace: 'unhurried' }) {
  const t = await post(a, '/tables', { game, ...o });
  await post(b, `/tables/${t.id}/join`);
  const pages: Page[] = [];
  for (const p of [a, b]) pages[(await get(p, `/tables/${t.id}`)).match.observation.me] = p;
  const S = sim(game);
  let local = await S.start({ shared: true, settings: o.settings });
  const now = async () => (await get(a, `/tables/${t.id}`)).match;
  const sync = async () => { const m = await now(); return { ...local, state: m.observation.state, turn: m.observation.turn, result: m.observation.result }; };
  const move = async (mv?: any, strength = 'medium') => {
    const m = await now(); const seat = m.observation.turn[0];
    const cur = await sync();
    mv ??= await S.bot(cur, seat, strength);
    const r = await post(pages[seat], `/matches/${m.id}/moves`, { move: mv, seq: m.observation.seq });
    if (!r.ok) throw new Error(JSON.stringify(r));
    try { local = await S.move(cur, mv, seat); } catch {}
    return mv;
  };
  const link = async () => { const m = await now(); return sharePath(t.id, m.id, m.observation.seq); };
  return { id: t.id, pages, now, move, link, S };
}
/** Saves the picture and words a messenger would show for a link. */
export async function preview(path: string, name: string) {
  const html = await (await fetch(APP + path)).text();
  const tag = (k: string) => (new RegExp(`property="${k}" content="([^"]*)"`).exec(html)?.[1] ?? '').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const info = { title: tag('og:title'), description: tag('og:description') };
  writeFileSync(stillFile(name), Buffer.from(await (await fetch(new URL(tag('og:image'), APP))).arrayBuffer()));
  writeFileSync(`${WORK}/stills/${name}.json`, JSON.stringify(info));
  return info;
}

/** Records a page in real time, for things that depend on the server, such as online tables. */
export async function record(p: Page, name: string, act: (r: any) => Promise<void>, o: any = {}) {
  fresh(name);
  const clip = o.clip ?? { x: 0, y: 0, ...p.viewportSize()! };
  const scale = o.scale ?? 2;
  const { grab, close } = await grabber(p, scale, 90);
  const frames: { t: number; b: Buffer }[] = [];
  const marks: any = {}, taps: any[] = [], sounds: any[] = [];
  const t0 = Date.now(), at = () => Math.round(((Date.now() - t0) * FPS) / 1000);
  let on = true;
  const loop = (async () => { while (on) { const t = at(); frames.push({ t, b: await grab(clip) }); } })();
  const r = {
    mark: (k: string) => (marks[k] = at()),
    sound: (n: string, force = 0.6) => sounds.push({ f: at(), play: [{ name: n, force, pitch: 0, delay: 0 }] }),
    tap: async (loc: Locator, snd?: string) => {
      const bb = (await loc.boundingBox())!;
      taps.push({ f: at(), x: (bb.x + bb.width / 2 - clip.x) / clip.width, y: (bb.y + bb.height / 2 - clip.y) / clip.height });
      if (snd) r.sound(snd);
      await loc.click();
    },
  };
  try { await act(r); } finally { on = false; await loop; }
  const n = at(); let k = 0;
  for (let i = 0; i < n; i++) { while (k + 1 < frames.length && frames[k + 1].t <= i) k++; writeFileSync(`${WORK}/${frameFile(name, i)}`, frames[k].b); }
  await close();
  return saveMeta(name, { slug: o.slug ?? '', frames: n, clip, dpr: scale, marks, taps, sounds });
}

/** Frame-by-frame recording of an app page opened with `clock: true`. */
export async function film(page: Page) {
  const { width: w, height: h } = page.viewportSize()!;
  const dpr = await page.evaluate(() => devicePixelRatio);
  const clock = (fn: string, arg?: any) => Promise.all(page.frames().map((f) => f.evaluate(([fn, arg]: any) => (window as any).__clock?.[fn](arg), [fn, arg]).catch(() => {})));
  const r = await recorder(page, { label: 'app', w, h, dpr, scope: page, clock, step: (_, ms) => clock('step', ms), rest: [1, h - 1], settleMs: [40, 15] });
  const freeze = r.freeze, start = r.start;
  const job = { at: 0, force: null as string | null };
  await page.route(/\/api\/assist\/games(\/[^/]+)?$/, async (q) => {
    if (q.request().method() !== 'POST') return q.fallback();
    const res = await q.fetch(), j = await res.json(); job.at = j.at;
    await q.fulfill({ response: res, json: j });
  });
  // Holds a brief step, such as "checking", on screen long enough to read.
  await page.route(/\/api\/assist\/jobs\/[^/]+$/, async (q) => {
    const res = await q.fetch(), j = await res.json();
    if (job.force) { j.status = job.force; delete j.changes; delete j.accepted; delete j.summary; }
    await q.fulfill({ response: res, json: j });
  });
  const setClock = (sec: number) => page.evaluate((at) => { (window as any).__at = at; return (window as any).__clock.tick(); }, job.at + sec * 1000 + 50);
  const u = extend(r, {
    job,
    btn: (name: string) => page.getByRole('button', { name, exact: true }),
    async start(name: string, c?: any) { await freeze(); await start(name, c); },
    stop: () => r.save(),
    async wait(fn: () => Promise<any>) { for (let i = 0; i < 300; i++) { if (await fn()) return r.settle(); await clock('step', 100); await sleep(40); } throw new Error('timeout'); },
    /** Films the tap, then clicks. */
    async press(l: Locator, sound = 'click') {
      await r.rec(0.01);
      const p = await r.mid(l); r.tap(p.x, p.y); r.cue(sound, 0.8);
      await r.rec(0.3); await l.click(); await page.mouse.move(1, h - 1); await r.settle();
    },
    /** Fills the first `from` characters and returns a function that types the rest over `sec` seconds. */
    async type(l: Locator, text: string, from: number, sec: number) {
      await l.fill(text.slice(0, from)); await l.focus();
      await l.evaluate((e: any) => e.setSelectionRange(e.value.length, e.value.length));
      await r.settle();
      return async () => {
        let at = from;
        await r.rec(sec, async (i, total) => {
          const to = Math.round(from + ((text.length - from) * (i + 1)) / total);
          if (to > at) { await page.keyboard.insertText(text.slice(at, to)); at = to; }
          if (i % 3 === 0) r.cue('knockLight', 0.25 + ((i * 7) % 5) / 30, ((i * 13) % 7) - 3);
        });
      };
    },
    /** Runs the builder's elapsed-seconds counter forward as a time-lapse. */
    lapse: (from: number, to: number, sec: number) => r.rec(sec, (i, total) => setClock(from + ((to - from) * (i + 1)) / total)),
    zero: () => setClock(0),
    /** Lets the builder finish and returns the page to real time. */
    async finish() { await page.evaluate(() => { (window as any).__at = 0; }); await r.thaw(); await replay('release'); },
    close: () => page.context().close(),
  });
  return u;
}
export type Film = Awaited<ReturnType<typeof film>>;

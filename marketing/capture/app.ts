// Filming the real web app. Starts a throwaway local server whose AI builder replays
// recorded answers, signs in made-up people, and records pages.
import type { Page, Locator } from '@playwright/test';
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { pathToFileURL } from 'node:url';
import { ANDROID_SHELL, BRIDGE_HANDLER, BRIDGE_VERSION, IOS_AGENT, SHELL_PARAM, botName, sharePath } from 'zolvery/platform';
import { periodEnd } from 'zolvery/runtime';
import { FPS, KIT, REPO, WORK, dir, frameFile, sleep } from '../kit/env.mjs';
import { launch, launchWindow } from '../kit/server.mjs';
import { PHONES } from '../kit/phones.mjs';
import { fresh, saveMeta, stillFile } from '../kit/takes.mjs';
import { ease, type Surround } from './lib';
import { clockScript, extend, grabber, recorder } from './recorder';
import { config } from './setup';
import { sim } from './sim';

let server: ChildProcess | null = null, APP = '', data = '', flags = '';
let decider: ((ask: any) => Promise<any>) | null = null;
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
    ZOLVERY_DEV: '1', ZOLVERY_MODERATOR: 'mod@example.test', OPENROUTER_API_KEY: 'replay-only', ZOLVERY_AI_BUDGET: '20', ...(flags ? { ZOLVERY_FLAGS: flags } : {}) };
  const child = (server = fork(`${REPO}/dist/server.mjs`, [], { cwd: REPO, env, execArgv: ['--import', pathToFileURL(`${KIT}/capture/replay.mjs`).href], stdio: ['ignore', log, log, 'ipc'] }));
  child.on('message', async (m: any) => {
    if (!m?.ask) return;
    const answers = await decider?.(m.ask).catch((e) => { console.error(e.message); return null; });
    if (child.connected) child.send({ id: m.id, answers: answers ?? null });
  });
  process.off('exit', stopApp); process.on('exit', stopApp);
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
/**
 * Runs `fn` on a server of its own with these flags on, so other captures keep the usual app.
 * `decide` answers the questions voice control puts to a model.
 */
export async function flagged<T>(names: string, decide: (ask: any) => Promise<any>, fn: () => Promise<T>): Promise<T> {
  const reset = (f: string, d: typeof decider) => { stopApp(); invited.clear(); flags = f; decider = d; };
  reset(names, decide);
  try { await app(); return await fn(); } finally { reset('', null); }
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
 * `touch` acts as a phone. `phone` (a name in kit/phones.mjs) opens the site as that device's app does,
 * with only the games the phone apps offer, less any slugs in `hide` and with the slugs in `first`
 * leading the list. `root` opens it as the catalog at the root of the iOS app's Games tab.
 * `left` sets the minutes left before the next daily games, and `day` the date that picks what home features.
 * `native` opens a window of its own at a true scale, for filming the whole page.
 * With `phone`, `day` may be a function that chooses the date from the games listed.
 */
export async function person(name: string | null, o: any = {}) {
  const b = o.native ? await launchWindow(o.w, o.h, o.dpr ?? 2) : await launch();
  const shell = o.phone && (PHONES as any)[o.phone]?.app;
  if (o.phone && !shell) throw new Error(`No phone named "${o.phone}"`);
  const ctx = await b.newContext({ baseURL: await app(), ...(o.native ? { viewport: null } : { viewport: { width: o.w ?? 400, height: o.h ?? 720 }, deviceScaleFactor: o.dpr ?? 2 }), serviceWorkers: 'block', colorScheme: 'light', hasTouch: !!o.touch, isMobile: !!o.touch,
    ...(shell === 'ios' ? { userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ${IOS_AGENT}${BRIDGE_VERSION}` } : {}) });
  if (o.native) ctx.on('close', () => void b.close().catch(() => {}));
  await ctx.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem('zolvery.known', '"all"');
    // Keeps the offer of notifications off the table screen.
    localStorage.setItem('zolvery.alerts.quiet', String(Date.now() + 864e5));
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
  let day = o.day;
  if (o.phone) {
    const offered = await offeredGames();
    for (const slug of o.hide ?? []) offered.delete(slug);
    const listed = (all: any[]) => {
      const rank = (g: any) => { const i = (o.first ?? []).indexOf(g.slug); return i < 0 ? Infinity : i; };
      const list = all.filter((g: any) => offered.has(g.slug));
      if (o.first) list.sort((a: any, b: any) => rank(a) - rank(b) || 0);
      return list;
    };
    if (typeof day === 'function') day = day(listed(await get(page, '/games')));
    await page.route(/\/api\/games(\?.*)?$/, async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, json: listed(await res.json()) });
    });
    if (shell === 'ios') await ctx.addInitScript({ content: iosBridge(APP, !!o.root) });
    else {
      // Android's share sheet, which takes a link and closes.
      await ctx.addInitScript(() => { if (window === window.top) Object.defineProperty(navigator, 'share', { value: async (d: any) => void (window as any).got.push(d.url) }); });
      // The app's own launch address. The tab remembers it from here on.
      await page.goto(`/?${SHELL_PARAM}=${ANDROID_SHELL}`);
    }
  }
  if (day) await page.route('**/api/session', async (r) => { const res = await r.fetch(); const j = await res.json(); j.day = day; await r.fulfill({ response: res, json: j }); });
  return page;
}

// What the iOS app answers, from Bridge.capabilities in apps/ios/Shared/Bridge.swift.
const IOS_CALLS = ['hello', 'route', 'ready', 'sessionChanged', 'share', 'unavailable', 'close', 'openApp', 'openOutside', 'haptic', 'appTransaction',
  'pushState', 'enablePush', 'disablePush', 'badge', 'seen', 'orientation'];
/** Stands in for the iOS app on bridge v2 (docs/app-contract.md). */
function iosBridge(origin: string, root: boolean) {
  const host = { v: BRIDGE_VERSION, origin, surface: 'app', platform: 'ios', build: root ? '1.1 (1)' : '1.0 (1)', ...(root ? { root } : {}) };
  const says = { hello: { v: BRIDGE_VERSION, capabilities: root ? [...IOS_CALLS, 'refreshed'] : IOS_CALLS, style: 'expanded' }, share: { outcome: 'sent' }, appTransaction: { jws: null },
    pushState: { state: 'off' }, enablePush: { state: 'on' }, disablePush: { state: 'off' } };
  return `if (window === window.top) {
    window.__zolveryHost = ${JSON.stringify(host)};
    const says = ${JSON.stringify(says)};
    window.webkit = { messageHandlers: { ${BRIDGE_HANDLER}: { postMessage: async (s) => JSON.stringify({ ok: true, result: says[JSON.parse(s).call] ?? {} }) } } };
  }`;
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
  cfg.seats.forEach((s: any, i: number) => { s.name = o.names?.[i] ?? (s.bot ? botName(i, n - 1) : n > 1 && o.shared ? `Player ${i + 1}` : 'You'); });
  if (!p.url().startsWith(APP)) await p.goto('/terms');
  await p.evaluate(([slug, kept]: any) => {
    localStorage.setItem(`zolvery.kept.${slug}`, JSON.stringify(kept));
    localStorage.setItem('zolvery.kept', JSON.stringify([slug]));
  }, [slug, { version, config: cfg, log, at: Date.now() }]);
  await p.goto(`/play/${slug}?mode=local`);
  await ready(p, 1200);
}

/** The app's screen for a game with the game itself left out, and the place it takes. */
export async function surround(p: Page, slug: string, path = `/play/${slug}?mode=local`): Promise<Surround> {
  await p.goto(path);
  await ready(p, 800);
  await p.mouse.move(1, 1);
  await p.evaluate(readFileSync(`${WORK}/build/room.js`, 'utf8'));
  const box = p.locator('.game-frame').first();
  const at = (await box.locator('iframe').first().boundingBox())!;
  // The app's own measure, so a game fills the same space here.
  const room: number = await box.evaluate((e: any) => { e.setAttribute('data-fill', ''); return (window as any).__room(e); });
  await box.evaluate((e: any) => (e.style.visibility = 'hidden'));
  const png = await p.screenshot();
  const { width: w, height: h } = p.viewportSize()!;
  return { w, h, dpr: await p.evaluate(() => devicePixelRatio), png, at, room };
}

/** Has the AI builder make a game from a recorded prompt and returns its id. */
export async function build(p: Page, prompt: string) {
  let job = await post(p, '/assist/games', { prompt });
  while (['thinking', 'checking', 'drawing'].includes(job.status)) { await sleep(300); job = await get(p, `/assist/jobs/${job.id}`); }
  if (!job.game) throw new Error('The builder failed: ' + JSON.stringify(job).slice(0, 500));
  return job.game as string;
}

/** Opens a table between two people. With `o.id`, `b` joins a table `a` already opened.
 * `o.run` names the recorded AI run behind a game published on this server. */
export async function table(a: Page, b: Page, game: string, { run, ...o }: any = { pace: 'unhurried' }) {
  const t = o.id ? { id: o.id } : await post(a, '/tables', { game, ...o });
  await post(b, `/tables/${t.id}/join`);
  const pages: Page[] = [];
  for (const p of [a, b]) pages[(await get(p, `/tables/${t.id}`)).match.observation.me] = p;
  const S = sim(run ?? game);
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

/**
 * Records a page in real time, for things that depend on the server, such as online tables.
 * `o.regions` names boxes on the page to keep with the take, for cropping later.
 */
export async function record(p: Page, name: string, act: (r: any) => Promise<void>, o: any = {}) {
  fresh(name);
  const clip = o.clip ?? { x: 0, y: 0, ...p.viewportSize()! };
  const scale = o.scale ?? 2;
  let g = await grabber(p, scale, 90, true);
  const frames: { t: number; b: Buffer }[] = [];
  const marks: any = {}, taps: any[] = [], sounds: any[] = [];
  let t0 = Date.now(), paused = 0, cuts = 0;
  const at = () => Math.round((((paused || Date.now()) - t0) * FPS) / 1000);
  let on = true;
  let missed = 0;
  const loop = (async () => {
    while (on) {
      if (paused) { await sleep(10); continue; }
      const t = at(), era = cuts;
      try {
        // A grab caught by a full page load may never answer.
        const b = await Promise.race([g.grab(clip), sleep(800).then(() => null)]);
        if (!b) { g.close().catch(() => {}); g = await grabber(p, scale, 90, true); continue; }
        if (era === cuts) frames.push({ t, b });
        missed = 0;
      } catch (e) {
        // A page that is being replaced has no frame to give.
        if (++missed > 50) throw e;
        await sleep(30);
      }
    }
  })();
  const r = {
    mark: (k: string) => (marks[k] = at()),
    sound: (n: string, force = 0.6) => sounds.push({ f: at(), play: [{ name: n, force, pitch: 0, delay: 0 }] }),
    hold: (sec: number) => sleep(sec * 1000),
    /** Leaves out whatever `wait` takes, such as a page loading, and cuts to what follows. */
    async skip<T>(wait: () => Promise<T>): Promise<T> {
      paused = Date.now(); cuts++;
      try { return await wait(); } finally {
        const b = await g.grab(clip).catch(() => null);
        t0 += Date.now() - paused; paused = 0;
        if (b) frames.push({ t: at(), b });
      }
    },
    tap: async (loc: Locator, snd?: string) => {
      await loc.waitFor();
      const bb = (await loc.boundingBox())!;
      taps.push({ f: at(), x: (bb.x + bb.width / 2 - clip.x) / clip.width, y: (bb.y + bb.height / 2 - clip.y) / clip.height });
      if (snd) r.sound(snd);
      await loc.click();
    },
    /** Taps, then leaves the result on screen for `sec` seconds. */
    async press(loc: Locator, sec = 1, snd = 'click') {
      await loc.waitFor();
      const bb = (await loc.boundingBox())!;
      if (bb.y < 0 || bb.y + bb.height > clip.height) await r.scroll(bb.y - clip.height / 2, 0.8);
      await r.tap(loc, snd);
      await p.mouse.move(1, clip.height - 1);
      await r.hold(sec);
    },
    /** Scrolls the page `by` pixels over `sec` seconds. */
    scroll: (by: number, sec: number) => p.evaluate(([by, ms]) => new Promise<void>((done) => {
      const from = scrollY, t0 = performance.now();
      const go = (now: number) => {
        const k = Math.min(1, Math.max(0, (now - t0) / ms));
        scrollTo({ top: from + by * (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2), behavior: 'instant' });
        if (k < 1) requestAnimationFrame(go); else done();
      };
      requestAnimationFrame(go);
    }), [by, sec * 1000]),
    async type(text: string, pace = 0.12) {
      for (const [i, ch] of [...text].entries()) {
        await p.keyboard.insertText(ch);
        sounds.push({ f: at(), play: [{ name: 'knockLight', force: 0.3, pitch: ((i * 13) % 7) - 3, delay: 0 }] });
        await r.hold(pace);
      }
    },
  };
  try { await act(r); } finally { on = false; await loop; }
  const n = at(); let k = 0;
  for (let i = 0; i < n; i++) { while (k + 1 < frames.length && frames[k + 1].t <= i) k++; writeFileSync(`${WORK}/${frameFile(name, i)}`, frames[k].b); }
  await g.close();
  const regions = Object.fromEntries(Object.entries<any>(o.regions ?? {}).map(([k, b]) => [k, { x: (b.x - clip.x) / clip.width, y: (b.y - clip.y) / clip.height, w: b.width / clip.width, h: b.height / clip.height }]));
  return saveMeta(name, { slug: o.slug ?? '', frames: n, clip, dpr: scale, marks, taps, sounds, regions });
}

/** Frame-by-frame recording of an app page opened with `clock: true`. */
export async function film(page: Page) {
  const view = page.viewportSize();
  const { width: w, height: h } = view ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const dpr = await page.evaluate(() => devicePixelRatio);
  const clock = (fn: string, arg?: any) => Promise.all(page.frames().map((f) => f.evaluate(([fn, arg]: any) => (window as any).__clock?.[fn](arg), [fn, arg]).catch(() => {})));
  const r = await recorder(page, { label: 'app', w, h, dpr, scope: page, clock, step: (_, ms) => clock('step', ms), rest: [1, h - 1], settleMs: [40, 15], scrolls: true, native: !view });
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
    /** Scrolls the page `by` pixels over `sec` seconds. */
    async scroll(by: number, sec: number) {
      const from = await page.evaluate(() => scrollY);
      await r.rec(sec, (i, n) => page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), from + by * ease((i + 1) / n)));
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

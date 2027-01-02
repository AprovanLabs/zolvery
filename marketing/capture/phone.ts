// Whole screens of the apps on phones and tablets. A scene is written once and recorded on each
// screen in kit/phones.mjs, as that device's app shows it. compose/store.mjs finds the results by scene name.
import type { Page } from '@playwright/test';
import { arrange, type Shelves } from 'zolvery/browse';
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { FPS, WORK, dir, ff, json, sleep } from '../kit/env.mjs';
import { EVERY, PHONES, sceneStill, sceneTake } from '../kit/phones.mjs';
import { launch, page as serveHtml, serve } from '../kit/server.mjs';
import { stillFile } from '../kit/takes.mjs';
import { film, person, record, resume, surround, type Film } from './app';
import { sim } from './sim';
import { ease, open, within, type Cap, type Surround } from './lib';
import { inApp, type Capture } from './spec';

export type PhoneName = keyof typeof PHONES;
type Act = (p: Phone) => Promise<any>;

/** One moment in the app. `film` records footage and `still` saves a screenshot. */
export type Scene = {
  film?: Act;
  still?: Act;
  /** The screens to record it on. Both phones by default. */
  on?: PhoneName[];
  /** Shows the catalog at the root of the iOS app's Games tab, under the tab bar. */
  root?: boolean;
};

export type Phone = {
  phone: PhoneName;
  /** Size of the page inside the app, in CSS pixels. */
  w: number; h: number; dpr: number;
  /** Name of the take or still this run saves. */
  name: string;
  /** Opens the app as a signed-in player. Takes the options of app.person(). */
  player(name?: string, o?: any): Promise<Page>;
  /** Someone off camera, to play against. */
  friend(name: string): Promise<Page>;
  /** Saves the page as this scene's still. */
  snap(p: Page, ms?: number): Promise<void>;
  /** Films the page in real time as this scene's take. See app.record(). */
  record(p: Page, act: (r: any) => Promise<void>, slug?: string): Promise<any>;
  /** Films a page opened with `clock: true` frame by frame as this scene's take. See app.film(). */
  film(p: Page, act: (r: Film) => Promise<void>): Promise<any>;
  /**
   * Runs harness code with each game shown inside the app's screen. Whatever take or still
   * that code saves becomes this scene's, so captures written for other sets work here too.
   */
  inside<T>(run: () => Promise<T>): Promise<T>;
  /** Opens a game in the harness inside the app's screen, on a frozen clock. */
  game(slug: string, o: any, act: (c: Cap) => Promise<any>): Promise<void>;
};

/**
 * A scene played in the harness. `open` gives the harness options, `setup` brings the game to
 * the moment, `film` plays on camera, and `still` poses the screenshot (the setup as it is by default).
 */
export function gameScene(slug: string, s: {
  open: any | (() => Promise<any>);
  setup?: (c: Cap) => Promise<any>;
  film?: (c: Cap, name: string) => Promise<any>;
  still?: ((c: Cap) => Promise<any>) | boolean;
  on?: PhoneName[];
}): Scene {
  const run = (act: (c: Cap, name: string) => Promise<any>): Act => (p) => p.game(slug, s.open, async (c) => {
    await s.setup?.(c);
    await act(c, p.name);
  });
  const scene: Scene = s.on ? { on: s.on } : {};
  if (s.film) scene.film = run(async (c, name) => { await c.start(name); await s.film!(c, name); await c.stop(); });
  if (s.still) scene.still = run(async (c, name) => { if (typeof s.still === 'function') await s.still(c); await c.still(name); });
  return scene;
}

/** A still of pass and play in the app itself, `at` moves into a match between the named players. */
export const sharedScene = (slug: string, o: any, names: string[], at: number): Scene => ({
  async still(p) {
    const open = { ...o, count: names.length };
    const s = sim(slug), r = await s.play(await s.start({ ...open, level: 'medium' }), undefined, at);
    const page = await p.player();
    await resume(page, slug, { ...open, shared: true, names }, r.log);
    await p.snap(page, 1500);
  },
});

/**
 * The home page at the root of the iOS app's Games tab. `first` orders the games listed, and
 * `score` rates what a day features there. The best-rated day is shown, so the page holds steady
 * from one recording to the next. The film scrolls down a little and turns the featured carousel.
 */
export function homeScene({ first, score }: { first: string[]; score: (s: Shelves) => number }): Scene {
  const day = (games: any[]) => {
    let best = '', top = -Infinity;
    for (let i = 0; i < 365; i++) {
      const d = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), v = score(arrange(games, d, [], true, { columns: 3 }));
      if (v > top) [best, top] = [d, v];
    }
    return best;
  };
  const home = async (p: Phone, clock = false) => {
    // A player of her own, so tables from other captures stay off the page.
    const page = await p.player('Nora', { first, day, clock });
    await page.goto('/');
    await page.locator('html[data-root] .spots').waitFor({ timeout: 20000 }).catch(() => { throw new Error('This build has no home page for the root of the Games tab. Run pnpm build'); });
    await page.evaluate(() => document.fonts.ready);
    await sleep(1500);
    return page;
  };
  return {
    root: true,
    async still(p) { await p.snap(await home(p)); },
    async film(p) {
      const page = await home(p, true), track = page.locator('.spots');
      // Down to the first shelf, so no card is cut at the top.
      const down = (await page.locator('main .section').first().boundingBox())!.y - 20;
      await p.film(page, async (r) => {
        await r.rec(0.8);
        await r.scroll(down, 0.9);
        r.mark('turn');
        const at = await r.mid(r.btn('Next featured'));
        r.tap(at.x, at.y);
        r.cue('whoosh', 0.6);
        await r.rec(0.2);
        // The browser's own smooth scrolling ignores the virtual clock, so the track is moved by hand.
        const by = await track.evaluate((e: HTMLElement) => {
          e.style.scrollSnapType = 'none';
          const cards = [...e.children] as HTMLElement[], n = cards.filter((c) => c.hasAttribute('data-current')).length;
          return Math.min(cards[n].offsetLeft - cards[0].offsetLeft, e.scrollWidth - e.clientWidth);
        });
        await r.rec(0.7, (i, n) => track.evaluate((e, x) => { e.scrollLeft = x; }, by * ease((i + 1) / n)));
        await r.rec(1.6);
      });
    },
  };
}

/** Turns scenes into captures. `o` holds app.person() options for every player, and `on` the screens for scenes that name none. */
export function scenes(all: Record<string, Scene>, o: any = {}, on: PhoneName[] = EVERY): Record<string, Capture> {
  const out: Record<string, Capture> = {};
  for (const [id, s] of Object.entries(all)) for (const phone of s.on ?? on) {
    for (const kind of ['film', 'still'] as const) {
      const act = s[kind];
      if (!act) continue;
      const name = (kind === 'film' ? sceneTake : sceneStill)(phone, id);
      out[name] = inApp([name], async () => {
        const { p, close } = onPhone(phone, kind, name, o, { root: s.root });
        try { await act(p); } finally { await close(); }
      });
    }
  }
  return out;
}

/**
 * One phone for one take or still. `scenes()` covers most uses. `screen.path` opens the app page
 * that surrounds a game, such as a table, `screen.time` sets the clock, `screen.dpr` the sharpness,
 * and `screen.root` shows the catalog at the root of the Games tab.
 */
export function onPhone(phone: PhoneName, kind: 'film' | 'still', name: string, base: any = {}, screen: { path?: (p: Phone, host: Page, slug: string) => Promise<string>; time?: string; dpr?: number; root?: boolean } = {}) {
  const D: any = PHONES[phone];
  if (!D) throw new Error(`No phone named "${phone}"`);
  if (screen.root && !D.bars?.tabs) throw new Error(`${phone} has no tab bar for the root of the Games tab`);
  const P = screen.root ? { ...D, bars: { ...D.bars, back: D.bars.tabs, root: true } } : D;
  const { w, h: full } = P[kind], dpr = screen.dpr ?? P[kind].dpr;
  const top = P.bars ? P.bars.status + P.bars.back : 0, bottom = P.bars?.bottom ?? 0, h = full - top - bottom;
  const pages: Page[] = [];
  const keep = (p: Page) => (pages.push(p), p);
  let host: Page | null = null;

  const around = async (slug: string): Promise<Surround> => {
    host ??= await p.player();
    const S = await surround(host, slug, await screen.path?.(p, host, slug));
    if (!P.bars) return S;
    const file = `${dir(`${WORK}/tmp`)}/${name.replaceAll('/', '-')}-around.png`;
    writeFileSync(file, S.png);
    await frame(P, dpr, file, file, false, screen.time);
    return { ...S, h: full, png: readFileSync(file), at: { ...S.at, y: S.at.y + top } };
  };
  const framed = async (m: any) => {
    if (!P.bars) return m;
    const d = `${WORK}/takes/${name}`;
    await frame(P, dpr, `${d}/%05d.jpg`, `${d}/%05d.jpg`, true);
    const meta = json(`${d}/meta.json`), y = (v: number) => (top + v * h) / full;
    meta.clip = { x: 0, y: 0, width: w, height: full };
    meta.taps = meta.taps.map((t: any) => ({ ...t, y: y(t.y) }));
    writeFileSync(`${d}/meta.json`, JSON.stringify(meta));
    return meta;
  };
  const p: Phone = {
    phone, w, h, dpr, name,
    player: async (who = 'Maya', o = {}) => keep(await person(who, { ...base, w, h, dpr, touch: true, phone, root: screen.root, ...o })),
    friend: async (who) => keep(await person(who)),
    async snap(page, ms = 1200) {
      await page.mouse.move(1, 1);
      await sleep(ms);
      const file = stillFile(name);
      await page.screenshot({ path: file });
      if (P.bars) await frame(P, dpr, file, file);
    },
    record: async (page, act, slug = '') => framed(await record(page, name, act, { slug, scale: dpr })),
    async film(page, act) {
      const r = await film(page);
      await r.start(name);
      await act(r);
      return framed(r.stop());
    },
    inside: (run) => within({ around, name: (_, k) => (k === 'take' ? name : kind === 'still' ? name : null) }, run),
    game: (slug, o, act) => p.inside(async () => {
      const c = await open(slug, typeof o === 'function' ? await o() : o);
      try { await c.freeze(); await c.skip(600, 100); await act(c); } finally { await c.close(); }
    }),
  };
  return { p, close: async () => { for (const x of pages) await x.context().close().catch(() => {}); } };
}

/** The status bar and the back bar or tab bar of the iOS app (apps/ios/App/ZolveryApp.swift), drawn as HTML. */
function barsHtml({ status, back, tablet, root }: any, w: number, time = '9:41') {
  return `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/brand.css"><script src="/k/capture/statusbar.js"></script><style>
    .abs{position:absolute} svg{display:block;fill:#000}
    .back{left:14px;top:${status}px;height:${back}px;display:flex;align-items:center;gap:5px;font:400 15px Inter;color:#18181b;letter-spacing:-.2px}
    .tabs{left:50%;top:${status}px;transform:translateX(-50%);display:flex;padding:4px;border-radius:22px;background:#fff;box-shadow:0 0 0 .5px rgba(0,0,0,.06),0 2px 10px rgba(0,0,0,.08);font:400 16px/36px Inter;color:#191919;letter-spacing:-.3px;white-space:nowrap}
    .tabs span{padding:0 16px;border-radius:18px} .tabs span:first-child{background:#e9e9eb;font-weight:600}
  </style><body style="width:${w}px;height:${status + back}px;position:relative">
  <script>document.write(${tablet ? `tabletBar(${w}, ${status}, '${time}')` : `statusBar(${w}, '${time}')`})</script>
  ${root ? '<div class="abs tabs"><span>Games</span><span>Your turn</span><span>You</span></div>' : `<div class="abs back"><svg width="9" height="14" viewBox="0 0 9 14"><path d="M7.3 1.3 1.6 7l5.7 5.7" fill="none" stroke="#18181b" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>Back</div>`}`;
}

const drawn = new Map<string, string>();
async function barsFile(P: any, dpr: number, time = '9:41') {
  const key = `${P.still.w}-${dpr}-${time.replace(':', '')}${P.bars.root ? '-tabs' : ''}`;
  if (drawn.has(key)) return drawn.get(key)!;
  await serve();
  const ctx = await (await launch()).newContext({ viewport: { width: P.still.w, height: P.bars.status + P.bars.back }, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  await page.goto(serveHtml(barsHtml(P.bars, P.still.w, time)));
  await page.evaluate(() => document.fonts.ready);
  const file = `${dir(`${WORK}/tmp`)}/bars-${key}-${process.pid}.png`;
  await page.screenshot({ path: file });
  await ctx.close();
  drawn.set(key, file);
  return file;
}

/** Puts a picture, or a run of frames, between the phone's bars. Mixed in RGB, where white stays white. */
async function frame(P: any, dpr: number, from: string, to: string, many = false, time?: string) {
  const bars = await barsFile(P, dpr, time);
  const top = Math.round((P.bars.status + P.bars.back) * dpr), full = Math.round(P.still.h * dpr);
  const tmp = to.replace(/(%05d)?(\.\w+)$/, '.framed$1$2');
  const seq = many ? ['-framerate', FPS, '-start_number', 0] : [];
  ff(...seq, '-i', from, '-i', bars, '-filter_complex', `[0]format=rgb24,pad=iw:${full}:0:${top}:white[a];[a][1]overlay=0:0:format=rgb`,
    ...(many ? ['-q:v', 2, '-pix_fmt', 'yuvj420p', '-start_number', 0] : ['-frames:v', 1, '-pix_fmt', 'rgb24']), tmp);
  if (!many) return renameSync(tmp, to);
  const d = to.slice(0, to.lastIndexOf('/'));
  for (const f of readdirSync(d)) if (f.startsWith('.framed')) renameSync(`${d}/${f}`, `${d}/${f.slice(7)}`);
}

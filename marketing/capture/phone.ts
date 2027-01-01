// Whole screens of the apps on phones and tablets. A scene is written once and recorded on each
// screen in kit/phones.mjs, as that device's app shows it. compose/store.mjs finds the results by scene name.
import type { Page } from '@playwright/test';
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { FPS, WORK, dir, ff, json, sleep } from '../kit/env.mjs';
import { EVERY, PHONES, sceneStill, sceneTake } from '../kit/phones.mjs';
import { launch, page as serveHtml, serve } from '../kit/server.mjs';
import { stillFile } from '../kit/takes.mjs';
import { person, record, resume, surround } from './app';
import { sim } from './sim';
import { open, within, type Cap, type Surround } from './lib';
import { inApp, type Capture } from './spec';

export type PhoneName = keyof typeof PHONES;
type Act = (p: Phone) => Promise<any>;

/** One moment in the app. `film` records footage and `still` saves a screenshot. */
export type Scene = {
  film?: Act;
  still?: Act;
  /** The screens to record it on. Both phones by default. */
  on?: PhoneName[];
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

/** Turns scenes into captures. `o` holds app.person() options for every player, and `on` the screens for scenes that name none. */
export function scenes(all: Record<string, Scene>, o: any = {}, on: PhoneName[] = EVERY): Record<string, Capture> {
  const out: Record<string, Capture> = {};
  for (const [id, s] of Object.entries(all)) for (const phone of s.on ?? on) {
    for (const kind of ['film', 'still'] as const) {
      const act = s[kind];
      if (!act) continue;
      const name = (kind === 'film' ? sceneTake : sceneStill)(phone, id);
      out[name] = inApp([name], async () => {
        const { p, close } = onPhone(phone, kind, name, o);
        try { await act(p); } finally { await close(); }
      });
    }
  }
  return out;
}

/** One phone for one take or still. `scenes()` covers most uses. */
export function onPhone(phone: PhoneName, kind: 'film' | 'still', name: string, base: any = {}) {
  const P: any = PHONES[phone];
  if (!P) throw new Error(`No phone named "${phone}"`);
  const { w, h: full, dpr } = P[kind];
  const top = P.bars ? P.bars.status + P.bars.back : 0, bottom = P.bars?.bottom ?? 0, h = full - top - bottom;
  const pages: Page[] = [];
  const keep = (p: Page) => (pages.push(p), p);
  let host: Page | null = null;

  const around = async (slug: string): Promise<Surround> => {
    const S = await surround((host ??= await p.player()), slug);
    if (!P.bars) return S;
    const file = `${dir(`${WORK}/tmp`)}/${name}-around.png`;
    writeFileSync(file, S.png);
    await frame(P, dpr, file, file);
    return { ...S, h: full, png: readFileSync(file), at: { ...S.at, y: S.at.y + top } };
  };
  const p: Phone = {
    phone, w, h, dpr, name,
    player: async (who = 'Maya', o = {}) => keep(await person(who, { ...base, w, h, dpr, touch: true, phone, ...o })),
    friend: async (who) => keep(await person(who)),
    async snap(page, ms = 1200) {
      await page.mouse.move(1, 1);
      await sleep(ms);
      const file = stillFile(name);
      await page.screenshot({ path: file });
      if (P.bars) await frame(P, dpr, file, file);
    },
    async record(page, act, slug = '') {
      const m = await record(page, name, act, { slug, scale: dpr });
      if (!P.bars) return m;
      const d = `${WORK}/takes/${name}`;
      await frame(P, dpr, `${d}/%05d.jpg`, `${d}/%05d.jpg`, true);
      const meta = json(`${d}/meta.json`), y = (v: number) => (top + v * h) / full;
      meta.clip = { x: 0, y: 0, width: w, height: full };
      meta.taps = meta.taps.map((t: any) => ({ ...t, y: y(t.y) }));
      writeFileSync(`${d}/meta.json`, JSON.stringify(meta));
      return meta;
    },
    inside: (run) => within({ around, name: (_, k) => (k === 'take' ? name : kind === 'still' ? name : null) }, run),
    game: (slug, o, act) => p.inside(async () => {
      const c = await open(slug, typeof o === 'function' ? await o() : o);
      try { await c.freeze(); await c.skip(600, 100); await act(c); } finally { await c.close(); }
    }),
  };
  return { p, close: async () => { for (const x of pages) await x.context().close().catch(() => {}); } };
}

const WIFI = `<svg width="17" height="12.5" viewBox="0 0 17 12.5"><g fill="none" stroke="#000" stroke-width="2.1" stroke-linecap="round"><path d="M1.3 4.3a10.4 10.4 0 0 1 14.4 0"/><path d="M4.1 7.2a6.4 6.4 0 0 1 8.8 0"/></g><path d="M8.5 12.2 6.3 9.9a3.1 3.1 0 0 1 4.4 0z"/></svg>`;
const BATTERY = `<svg width="27.5" height="13" viewBox="0 0 27.5 13"><rect x=".5" y=".5" width="24" height="12" rx="3.8" fill="none" stroke="#000" stroke-opacity=".35"/><rect x="2" y="2" width="21" height="9" rx="2.5"/><path d="M26 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2z" fill-opacity=".4"/></svg>`;

/** An iPhone's status bar around its island. */
function phoneStatus(w: number) {
  const mid = 32.5;
  const signal = [4, 6.5, 9, 12].map((t, i) => `<rect x="${i * 5}" y="${12 - t}" width="3.2" height="${t}" rx="1"/>`).join('');
  return `<div class="abs time" style="left:40px;width:66px;top:${mid - 11}px;text-align:center;font-size:17px">9:41</div>
  <div class="abs" style="left:${(w - 125) / 2}px;top:14px;width:125px;height:37px;border-radius:19px;background:#000"></div>
  <div class="abs icons" style="right:34px;top:${mid - 6.5}px;gap:7px"><svg width="18.2" height="12">${signal}</svg>${WIFI}${BATTERY}</div>`;
}
/** An iPad's status bar: the time and date at the left, the charge at the right. */
const tabletStatus = (h: number) => `<div class="abs time" style="left:24px;top:${h / 2 - 11}px;font-size:14px">9:41 AM&ensp;Wed Apr 1</div>
  <div class="abs icons time" style="right:24px;top:${h / 2 - 11}px;height:22px;gap:6px;font-size:14px">${WIFI}<span>100%</span>${BATTERY}</div>`;

/** The status bar and back bar of the iOS app (apps/ios/App/ZolveryApp.swift), drawn as HTML. */
function barsHtml({ status, back, tablet }: any, w: number) {
  return `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/brand.css"><style>
    .abs{position:absolute} svg{display:block;fill:#000}
    .time{font:600 17px/22px Inter;color:#000;letter-spacing:-.3px;white-space:nowrap}
    .icons{display:flex;align-items:center}
    .back{left:14px;top:${status}px;height:${back}px;display:flex;align-items:center;gap:5px;font:400 15px Inter;color:#18181b;letter-spacing:-.2px}
  </style><body style="width:${w}px;height:${status + back}px;position:relative">
  ${tablet ? tabletStatus(status) : phoneStatus(w)}
  <div class="abs back"><svg width="9" height="14" viewBox="0 0 9 14"><path d="M7.3 1.3 1.6 7l5.7 5.7" fill="none" stroke="#18181b" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>Back</div>`;
}

const drawn = new Map<string, string>();
async function barsFile(P: any, dpr: number) {
  const key = `${P.still.w}-${dpr}`;
  if (drawn.has(key)) return drawn.get(key)!;
  await serve();
  const ctx = await (await launch()).newContext({ viewport: { width: P.still.w, height: P.bars.status + P.bars.back }, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  await page.goto(serveHtml(barsHtml(P.bars, P.still.w)));
  await page.evaluate(() => document.fonts.ready);
  const file = `${dir(`${WORK}/tmp`)}/bars-${key}-${process.pid}.png`;
  await page.screenshot({ path: file });
  await ctx.close();
  drawn.set(key, file);
  return file;
}

/** Puts a picture, or a run of frames, between the phone's bars. */
async function frame(P: any, dpr: number, from: string, to: string, many = false) {
  const bars = await barsFile(P, dpr);
  const top = Math.round((P.bars.status + P.bars.back) * dpr), full = Math.round(P.still.h * dpr);
  const tmp = to.replace(/(%05d)?(\.\w+)$/, '.framed$1$2');
  const seq = many ? ['-framerate', FPS, '-start_number', 0] : [];
  ff(...seq, '-i', from, '-i', bars, '-filter_complex', `[0]pad=iw:${full}:0:${top}:white[a];[a][1]overlay=0:0`,
    ...(many ? ['-q:v', 2, '-start_number', 0] : ['-frames:v', 1, '-pix_fmt', 'rgb24']), tmp);
  if (!many) return renameSync(tmp, to);
  const d = to.slice(0, to.lastIndexOf('/'));
  for (const f of readdirSync(d)) if (f.startsWith('.framed')) renameSync(`${d}/${f}`, `${d}/${f.slice(7)}`);
}

// The recorder every capture uses. It steps the virtual clock in clock.js and writes
// takes/<name>/NNNNN.jpg plus meta.json, and stills/<name>.png, under WORK.
import type { Page, Frame, Locator } from '@playwright/test';
import { existsSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { FPS, KIT, WORK, dir as mkdir, ff, frameFile, json, sleep } from '../kit/env.mjs';

export type Rect = { x: number; y: number; width: number; height: number };
type Target = string | Locator;

export const clockScript = () => readFileSync(`${KIT}/capture/clock.js`, 'utf8');
/** Adds members to a recorder, keeping its getters. */
export const extend = <A extends object, B extends object>(a: A, b: B) => Object.defineProperties(a, Object.getOwnPropertyDescriptors(b)) as A & B;

/** Empties and returns the folder for a take. */
export function fresh(name: string) {
  const d = `${WORK}/takes/${name}`;
  rmSync(d, { recursive: true, force: true });
  return mkdir(d);
}
export function saveMeta(name: string, m: any) {
  const meta = { slug: '', fps: FPS, marks: {}, taps: [], drags: [], sounds: [], regions: {}, ...m };
  writeFileSync(`${WORK}/takes/${name}/meta.json`, JSON.stringify(meta));
  console.log(`take ${name}: ${(meta.frames / FPS).toFixed(1)}s, ${meta.sounds.reduce((a: number, s: any) => a + s.play.length, 0)} sounds`, JSON.stringify(meta.marks));
  return meta;
}
export const stillFile = (name: string) => `${mkdir(`${WORK}/stills`)}/${name}.png`;

/** Contact sheet of a take for review. */
export function sheet(name: string, cols = 6, rows = 2) {
  const d = `${WORK}/takes/${name}`;
  if (!existsSync(`${d}/meta.json`)) return;
  const step = Math.max(1, Math.floor(json(`${d}/meta.json`).frames / (cols * rows)));
  ff('-framerate', FPS, '-i', `${d}/%05d.jpg`, '-vf', `select='not(mod(n\\,${step}))',scale=300:-2,tile=${cols}x${rows}:padding=4:color=gray`, '-frames:v', 1, `${mkdir(`${WORK}/review/takes`)}/${name}.jpg`);
}

export async function grabber(page: Page, scale: number, quality = 93) {
  const cdp = await page.context().newCDPSession(page);
  const grab = async (clip: Rect, type: 'jpeg' | 'png' = 'jpeg') => {
    const r = await cdp.send('Page.captureScreenshot', { format: type, ...(type === 'jpeg' ? { quality } : {}), clip: { ...clip, scale }, optimizeForSpeed: true } as any);
    return Buffer.from(r.data, 'base64');
  };
  return { grab, close: () => cdp.detach() };
}

type Options = {
  label: string; slug?: string; w: number; h: number; dpr: number;
  /** Where selectors resolve. */
  scope: Page | Frame;
  /** Runs a clock command in every frame that has one. */
  clock: (fn: string, arg?: any) => Promise<any>;
  step: (frame: number, ms: number) => Promise<any>;
  /** Where the pointer rests after a click. */
  rest?: [number, number];
  /** Regions may be measured before the next take starts. */
  keepRegions?: boolean;
  settleMs?: [number, number];
};

export async function recorder(page: Page, o: Options) {
  const { w, h, clock } = o;
  const { grab } = await grabber(page, o.dpr);
  let take = '', n = 0, frozen = false;
  let clip: Rect = { x: 0, y: 0, width: w, height: h };
  const marks: Record<string, number> = {};
  const taps: any[] = [], drags: any[] = [], cues: any[] = [];
  let regions: any = {};
  const [s1, s2] = o.settleMs ?? [30, 10];
  const find = (t: Target) => (typeof t === 'string' ? o.scope.locator(t).first() : t);
  const shoot = async (file: string, type: 'jpeg' | 'png' = 'jpeg', r = clip) => writeFileSync(file, await grab(r, type));
  const rel = (x: number, y: number) => [(x - clip.x) / clip.width, (y - clip.y) / clip.height];
  const r = {
    page, w, h, marks, dry: false, cropped: false,
    get n() { return n; },
    get frozen() { return frozen; },
    get clip() { return clip; },
    async freeze() { await clock('freeze'); frozen = true; },
    async thaw() { await clock('thaw'); frozen = false; },
    async settle(ms = s1) { await sleep(ms); await clock('settle'); await sleep(s2); await clock('settle'); },
    /** Advance virtual time without recording. */
    async skip(ms: number, by = 50) {
      for (let k = 0; k < ms; k += by) { await clock('step', by); await sleep(2); }
      await r.settle();
    },
    async until(fn: () => Promise<any>, max = 15000, by = 50, pause = 4) {
      for (let k = 0; k < max; k += by) { if (await fn()) return true; await clock('step', by); await sleep(pause); }
      console.error(o.label, 'until timed out'); return false;
    },
    async box(t: Target) { return (await find(t).boundingBox())!; },
    async mid(t: Target) { const b = await r.box(t); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; },
    setClip(c: Rect) { r.cropped = true; clip = { x: Math.round(c.x), y: Math.round(c.y), width: Math.round(c.width), height: Math.round(c.height) }; },
    /** The box around several elements, padded and kept inside the viewport. */
    async bounds(sels: Target[], pad = 10, extra = 0, full = false): Promise<Rect> {
      const bs = await Promise.all(sels.map((s) => r.box(s)));
      const x = full ? 0 : Math.max(0, Math.min(...bs.map((b) => b.x)) - pad), y = Math.max(0, Math.min(...bs.map((b) => b.y)) - pad);
      const right = full ? w : Math.min(w, Math.max(...bs.map((b) => b.x + b.width)) + pad), b = Math.min(h, Math.max(...bs.map((b) => b.y + b.height)) + pad + extra);
      return { x: Math.round(x), y: Math.round(y), width: Math.round(right - x), height: Math.round(b - y) };
    },
    /** Crops to the union of several elements. */
    async around(sels: Target[], pad = 10, extra = 0, full = false) { r.setClip(await r.bounds(sels, pad, extra, full)); return clip; },
    /** Crops from the top of one element to the bottom of another. */
    async between(a: Target, b: Target, pad = 10, full = false): Promise<Rect> {
      const A = await r.box(a), B = await r.box(b);
      const x = full ? 0 : Math.max(0, Math.min(A.x, B.x) - pad), right = full ? w : Math.min(w, Math.max(A.x + A.width, B.x + B.width) + pad);
      const y = Math.max(0, A.y - pad), bot = Math.min(h, B.y + B.height + pad);
      return { x: Math.round(x), y: Math.round(y), width: Math.round(right - x), height: Math.round(bot - y) };
    },
    async start(name: string, c?: Rect) {
      if (c) r.setClip(c);
      if (!frozen) await r.freeze();
      take = name; fresh(name);
      n = 0; taps.length = 0; drags.length = 0; cues.length = 0; for (const k in marks) delete marks[k];
      if (!o.keepRegions) regions = {};
    },
    mark(k: string) { marks[k] = n; },
    async rec(sec: number, each?: (i: number, total: number) => any) {
      const total = Math.max(1, Math.round(sec * FPS));
      for (let i = 0; i < total; i++) {
        if (each) await each(i, total);
        await o.step(n, 1000 / FPS);
        if (!r.dry) await shoot(`${WORK}/${frameFile(take, n)}`);
        n++;
      }
    },
    async recUntil(fn: () => Promise<any>, max = 8) {
      for (let i = 0; i < max * FPS; i++) { if (await fn()) return true; await r.rec(1 / FPS); }
      console.error(o.label, 'recUntil timed out'); return false;
    },
    save(sounds: any[] = [], extra: any = {}) {
      return saveMeta(take, { slug: o.slug ?? '', frames: n, clip, dpr: o.dpr, marks: { ...marks }, taps: [...taps], drags: [...drags], sounds: [...sounds, ...cues], regions, ...extra });
    },
    /** Add a sound from the kit's catalog where the game itself is quiet. */
    cue(name: string, force = 0.7, pitch = 0, delay = 0) { cues.push({ f: n, play: [{ name, force, pitch, delay: delay * 1000 }] }); },
    async region(k: string, t: Target) { const b = await r.box(t); const [x, y] = rel(b.x, b.y); regions[k] = { x, y, w: b.width / clip.width, h: b.height / clip.height }; },
    /** Notes where a finger is during a drag. */
    finger(x: number, y: number, first = false) { if (first || !drags.length) drags.push([]); drags[drags.length - 1].push([n, ...rel(x, y)]); },
    tap(x: number, y: number, drag = false) { const [u, v] = rel(x, y); taps.push({ f: n, x: u, y: v, ...(drag ? { drag } : {}) }); },
    /** Click an element, noting where for an optional touch mark. */
    async click(t: Target, opt: { mark?: boolean; dom?: boolean } = {}) {
      const l = find(t), p = await r.mid(l);
      if (opt.mark !== false && take) r.tap(p.x, p.y);
      if (opt.dom) await l.evaluate((e: any) => e.click());
      else { await page.mouse.click(p.x, p.y); await page.mouse.move(...(o.rest ?? [1, 1])); }
      await r.settle();
    },
    async key(k: string) { await page.keyboard.press(k); await r.settle(); },
    async still(name: string, c?: Rect) { await shoot(stillFile(name), 'png', c); },
  };
  return r;
}

// Game capture: opens a game in the harness (host.ts), records frames and the game's own sounds.
import type { Locator } from '@playwright/test';
import { FPS, KIT, REPO, WORK, catalog, sleep } from '../kit/env.mjs';
import { launch, quit, serve } from '../kit/server.mjs';
import { sheet } from '../kit/takes.mjs';
import { clockScript, extend, recorder, type Rect } from './recorder';
import { sim } from './sim';

export { FPS, KIT, REPO, WORK, sleep, launch, quit, serve, sheet };

export type Cap = Awaited<ReturnType<typeof open>>;

/** A whole app screen around the harness: its picture, where the game goes, and how tall it may grow. */
export type Surround = { w: number; h: number; dpr: number; png: Buffer; at: Rect; room: number };
type Framing = { around: (slug: string) => Promise<Surround>; name: (take: string, kind: 'take' | 'still') => string | null };
let framing: Framing | null = null;

/**
 * Runs any capture script with each game it opens shown inside a whole app screen. Crops are
 * ignored, so takes and stills show the full screen, and `name` renames them or, with null, drops a still.
 */
export async function within<T>(f: Framing, run: () => Promise<T>): Promise<T> {
  framing = f;
  try { return await run(); } finally { framing = null; }
}

export async function open(slug: string, o: any = {}) {
  const b = await launch();
  const game = catalog().find((g: any) => g.slug === slug);
  if (!game) throw new Error('no game ' + slug);
  const F = framing, S = F && (await F.around(slug));
  // Inside the app a game looks as players see it, so styling meant for a crop is dropped.
  if (S) o = { ...o, css: undefined, w: S.w, h: S.h, dpr: S.dpr, touch: true, room: S.room, portrait: S.h > S.w, at: S.at };
  const w = o.w ?? 460, h = o.h ?? 820, dpr = o.dpr ?? 2.25;
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: !!o.touch, isMobile: !!o.touch });
  await ctx.addInitScript({ content: clockScript() });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(slug, 'pageerror', e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) console.error(slug, m.text().slice(0, 300)); });
  await page.goto((await serve()) + '/cap');
  if (S) await page.evaluate(async ([src, at]: any) => {
    const i = new Image();
    i.src = `data:image/png;base64,${src}`;
    i.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%';
    document.body.prepend(i);
    document.getElementById('stage')!.style.cssText = `position:absolute;left:${at.x}px;top:${at.y}px;width:${at.width}px`;
    await i.decode();
  }, [S.png.toString('base64'), S.at]);
  const manifest = await page.evaluate((o) => (window as any).open(o), { slug, ...o, game });
  await sleep(o.settle ?? 900);
  const frame = page.frames().find((f) => f !== page.mainFrame())!;
  if (o.css) await frame.addStyleTag({ content: o.css }).catch(() => frame.evaluate((c) => { const s = new CSSStyleSheet(); s.replaceSync(c); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; }, o.css));
  const clock = (fn: string, arg?: any) => Promise.all([page, frame].map((f: any) => f.evaluate(([fn, arg]: any) => (window as any).__clock[fn](arg), [fn, arg])));
  const r = await recorder(page, {
    label: slug, slug, w, h, dpr, scope: frame, clock, keepRegions: true, whole: !!S, unfocused: !!S,
    async step(f, ms) {
      await page.evaluate(([f, ms]) => { (window as any).frameNo = f; return (window as any).__clock.step(ms); }, [f, ms]);
      await frame.evaluate((ms) => (window as any).__clock.step(ms), ms);
    },
  });
  const start = r.start, shoot = r.still;
  let live: Promise<any> | undefined;
  // The kit keeps a real-time run in a React context above the game's view.
  const findRun = () => (live ??= frame.evaluateHandle(() => {
    for (const el of document.querySelectorAll('*') as any) {
      const key = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
      if (!key) continue;
      for (let f = el[key]; f; f = f.return) {
        const v = f.memoizedProps?.value;
        if (v && typeof v.tick === 'function' && typeof v.input === 'function') return v;
      }
      break;
    }
    throw new Error('This game has no live real-time run');
  }));
  const c = extend(r, {
    frame, manifest, slug,
    loc: (s: string) => frame.locator(s),
    btn: (name: string | RegExp, exact = typeof name === 'string') => frame.getByRole('button', { name, exact }),
    ev: <T = any>(fn: any, arg?: any): Promise<T> => page.evaluate(fn, arg),
    fev: <T = any>(fn: any, arg?: any): Promise<T> => frame.evaluate(fn, arg),
    state: () => page.evaluate(() => (window as any).cap.host.match.state),
    /**
     * Reaches the live run of a real-time game. Without `fn` it returns the run's state. Otherwise `fn` runs
     * inside the view with the run (`state`, `step`, `rate`, `tick`, `input`) and `arg`, and may change them.
     */
    run: async <T = any>(fn: (run: any, arg: any) => T = (run) => run.state, arg?: any): Promise<T> => (await findRun()).evaluate(fn, arg),
    /** Starts a real-time match between several seats. `linger` keeps the last moment on screen for 3 seconds when it ends. */
    async kickoff(linger = false) {
      await r.click(c.btn(/^Start/).first(), { mark: false });
      await r.until(() => c.loc('.z-arena[data-live]').count());
      if (linger) await c.run((run) => { run.many.delay(3000); run.many.delay = () => {}; });
    },
    content: () => page.evaluate(() => (window as any).cap.host.match.content),
    obs: () => page.evaluate(() => (window as any).cap.host.get()),
    text: () => frame.evaluate(() => document.body.innerText),
    async fit(sel: string | Locator = '.z-board', pad = 12) {
      const b = await r.box(sel);
      const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
      r.setClip({ x, y, width: Math.min(w - x, b.width + 2 * pad), height: Math.min(h - y, b.height + 2 * pad) });
      return r.clip;
    },
    /** Crops to whatever the game draws, for games without a chosen crop. */
    async autoFit(pad = 10) {
      const b = await frame.evaluate(() => {
        let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
        for (const e of document.querySelectorAll('body *')) {
          const b = e.getBoundingClientRect();
          if (b.width < 4 || b.height < 4 || e.closest('[aria-hidden=true] > *, .sr-only')) continue;
          const st = getComputedStyle(e);
          if (st.visibility === 'hidden' || st.opacity === '0') continue;
          const leaf = !e.children.length || e.tagName === 'svg' || e.tagName === 'CANVAS' || e.tagName === 'BUTTON';
          if (!leaf) continue;
          x0 = Math.min(x0, b.left); y0 = Math.min(y0, b.top); x1 = Math.max(x1, b.right); y1 = Math.max(y1, b.bottom);
        }
        return x1 > x0 ? { x0, y0, x1, y1 } : null;
      });
      if (!b) return r.clip;
      const x = Math.max(0, b.x0 - pad), y = Math.max(0, b.y0 - pad);
      c.setClip({ x, y, width: Math.min(w, b.x1 + pad) - x, height: Math.min(h, b.y1 + pad) - y });
      return r.clip;
    },
    async still(name: string, clip?: Rect) { const to = F ? F.name(name, 'still') : name; if (to) await shoot(to, clip); },
    async start(name: string) {
      await start(F ? F.name(name, 'take')! : name);
      await page.evaluate(() => { (window as any).frameNo = 0; });
    },
    async stop(extra: any = {}) {
      const all = await page.evaluate(() => { (window as any).frameNo = -1; const s = (window as any).sounds; return s.splice(0); });
      let loops: any[] = [];
      for (const s of all) if (s.f < 0 && s.loops) loops = s.loops;
      // Inside the app, `area` is the part of the screen below its header, where the game draws.
      const area = S && { x: S.at.x / w, y: S.at.y / h, w: S.at.width / w, h: (h - S.at.y) / h };
      return r.save(all.filter((s: any) => s.f >= 0), { loops0: loops, ...(area ? { area } : {}), ...extra });
    },
    async move(mv: any) { const r = await page.evaluate((mv) => (window as any).cap.host.move(mv), mv); if (!r.ok) throw new Error(`${slug} refused ${JSON.stringify(mv)}: ${r.reason}`); await c.settle(); return r; },
    async auto(s = 'hard') { const r = await page.evaluate((s) => (window as any).cap.auto(s), s); await c.settle(); return r; },
    myTurn: () => page.evaluate(() => { const o = (window as any).cap.host.get(); return !!o.result || o.turn.includes(o.me); }),
    over: () => page.evaluate(() => !!(window as any).cap.host.get().result),
    delay: (d: number) => page.evaluate((d) => (window as any).cap.setDelay(d), d),
    /** Play ahead with bots in every seat. */
    async ahead(k: number, s = 'hard') {
      await c.delay(20);
      for (let i = 0; i < k; i++) {
        for (let j = 0; j < 400 && !(await c.myTurn()); j++) { if (r.frozen) await clock('step', 40); await sleep(r.frozen ? 3 : 25); }
        if (await c.over()) break;
        await page.evaluate((s) => (window as any).cap.auto(s), s);
      }
      for (let j = 0; j < 400 && !(await c.myTurn()); j++) { if (r.frozen) await clock('step', 40); await sleep(r.frozen ? 3 : 25); }
      await c.delay(o.botDelay ?? 700);
      if (r.frozen) await c.skip(3000, 100); else await sleep(1500);
    },
    /** Releases one move of a held opponent (open with `hold: true`). */
    async bot(mv: any) {
      const moved = () => c.ev(() => (window as any).cap.moved);
      const before = await moved();
      await c.ev((mv) => (window as any).cap.bot(mv), mv);
      await r.recUntil(async () => (await moved()) > before, 3);
    },
    close: () => ctx.close(),
  });
  return c;
}

export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Drag along points while recording. */
export async function drag(c: Cap, pts: { x: number; y: number }[], sec: number, o: { hold?: number; end?: number; release?: boolean; each?: (k: number) => any } = {}) {
  const m = c.page.mouse;
  await m.move(pts[0].x, pts[0].y);
  await m.down();
  c.tap(pts[0].x, pts[0].y, true);
  c.finger(pts[0].x, pts[0].y, true);
  await o.each?.(0);
  if (o.hold) await c.rec(o.hold, () => c.finger(pts[0].x, pts[0].y));
  let seen = 0;
  await c.rec(sec, async (i, n) => {
    const t = ease((i + 1) / n) * (pts.length - 1);
    const k = Math.min(pts.length - 2, Math.floor(t)), u = t - k;
    while (seen < Math.floor(t + 1e-6)) { seen++; await m.move(pts[seen].x, pts[seen].y); await o.each?.(seen); }
    const x = pts[k].x + (pts[k + 1].x - pts[k].x) * u, y = pts[k].y + (pts[k + 1].y - pts[k].y) * u;
    await m.move(x, y);
    c.finger(x, y);
  });
  const z = pts[pts.length - 1];
  if (o.end) await c.rec(o.end, () => c.finger(z.x, z.y));
  if (o.release !== false) { await m.up(); await m.move(1, 1); await c.settle(); }
}
/** Clip from the top of one element to the bottom of another. */
export async function span(c: Cap, a: string | Locator, b: string | Locator, pad = 10, full = false) {
  c.setClip(await c.between(a, b, pad, full));
}
/** Set a range input the way a user would. */
export const slide = (c: Cap, v: number, sel = 'input[type=range]') => c.fev(([v, sel]: any) => {
  const el = document.querySelector(sel) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, [v, sel]);

/**
 * Pre-plays a match with bots and returns open options that start at move
 * `at` and have every seat follow the same log afterwards.
 */
export async function scripted(s: any, o: any, at: number | ((r: any) => number), max = 400, choose?: any) {
  const r = await s.play(await s.start(o), undefined, max, choose);
  const i = typeof at === 'number' ? (at < 0 ? r.log.length + at : at) : at(r);
  if (i < 0 || i >= r.log.length) throw new Error('no such moment in the match');
  return { r, i, open: { replay: r.log.slice(0, i), script: r.log } };
}

/**
 * Plays the next `n` moves of a scripted match on camera. `before` runs ahead
 * of each of your moves, for a tap mark. Each move is marked m0, m1, ...
 */
export async function follow(c: Cap, n: number, gap: number | ((k: number) => number), o: { before?: (k: number) => any; after?: (k: number) => any; think?: number } = {}) {
  const count = () => c.ev(() => (window as any).cap.host.log.length);
  for (let k = 0; k < n && !(await c.over()); k++) {
    const was = await count();
    if (await c.myTurn()) {
      if (o.think) await c.rec(o.think);
      await o.before?.(k);
      c.mark('m' + k);
      await c.auto();
    } else {
      await c.recUntil(async () => (await count()) > was, 8);
      c.mark('m' + k);
    }
    await o.after?.(k);
    await c.rec(typeof gap === 'number' ? gap : gap(k));
  }
}

/**
 * Any turn-based game with a bot: plays `at` moves ahead, then films the next `n`.
 * `gap` is seconds after each move, or a function of (move, k, state).
 * `tap(move, state)` returns a selector for a touch mark. With `n` unset it saves only a still.
 */
export async function turns(name: string, slug: string, o: any = {}) {
  const s = sim(slug);
  const { at = 20, n = 0, gap = 0.9, clip, full, pad = 12, region, tap, tapX = 999, tapY = 999, cue, pre = 1500, hold = 0.5, tail = 0.8, ...rest } = o;
  const r = await s.play(await s.start(rest), undefined, at + n + 1);
  const c = await open(slug, { w: 460, h: 760, dpr: 2.2, speed: 'normal', ...rest, replay: r.log.slice(0, at), hold: true });
  try {
    await c.freeze();
    await c.skip(pre, 100);
    if (clip) await c.around([clip].flat(), pad, 0, full); else await c.autoFit(pad);
    if (region) await c.region('board', region);
    await c.still(name);
    if (!n) return;
    await c.start(name);
    await c.rec(hold);
    for (let k = at; k < Math.min(at + n, r.log.length); k++) {
      const { seat, move } = r.log[k];
      c.mark('m' + (k - at));
      if (seat === 0) {
        const sel = tap?.(move, r.hist[k].state);
        if (sel) {
          const l = c.loc(sel).first();
          if (await l.count()) { const b = await c.box(l); c.tap(b.x + Math.min(b.width / 2, tapX), b.y + Math.min(b.height / 2, tapY)); }
        }
        if (cue) c.cue(cue, 0.7);
        await c.move(move);
      } else await c.bot(move);
      await c.rec(typeof gap === 'function' ? gap(move, k - at, r.hist[k + 1].state) : gap);
    }
    await c.rec(tail);
    await c.stop();
  } finally { await c.close(); }
}

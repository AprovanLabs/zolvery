// Opens real games in the marketing capture harness and reads their controls.
import { readFileSync, existsSync } from 'node:fs';
import { bundle, pack } from '../kit/bundle.mjs';
import { launch, quit, serve } from '../kit/server.mjs';
import { catalog, sleep, REPO } from '../kit/env.mjs';

export { quit, sleep, REPO, launch, serve };
const CONTROLS = readFileSync(`${REPO}/marketing/voice/controls.js`, 'utf8');

export async function setup() { await bundle(); await pack(); return catalog(); }
export const game = (slug) => catalog().find((g) => g.slug === slug);
export const rulesText = (slug) => { const f = `${REPO}/games/${slug}/rules.md`; return existsSync(f) ? readFileSync(f, 'utf8') : ''; };

export async function open(slug, o = {}) {
  const b = await launch();
  const g = game(slug);
  const ctx = await b.newContext({ viewport: { width: o.w ?? 430, height: o.h ?? 900 }, deviceScaleFactor: o.dpr ?? 1 });
  const page = await ctx.newPage();
  page.on('pageerror', () => {});
  await page.goto((await serve()) + '/cap');
  await page.evaluate((o) => window.open(o), { slug, botDelay: 30, speed: 'fast', ...o, game: g });
  const frame = page.frames().find((f) => f !== page.mainFrame());
  await frame.evaluate(CONTROLS);
  await sleep(o.settle ?? 500);
  const c = {
    slug, g, page, frame, ctx,
    obs: () => page.evaluate(() => window.cap.host.get()),
    async read() {
      // Wait for animations: two equal readings in a row.
      let r = await frame.evaluate(() => window.__voice.read());
      for (let k = 0; k < 12; k++) {
        await sleep(250);
        const n = await frame.evaluate(() => window.__voice.read());
        const same = JSON.stringify(n.controls) === JSON.stringify(r.controls) && !/Waiting…/.test(n.text);
        r = n;
        if (same && (n.controls.length || k > 5)) break;
      }
      return r;
    },
    async wait(ms = 6000) {
      const end = Date.now() + ms;
      for (;;) { const ob = await c.obs(); if (ob.result || ob.turn.includes(ob.me) || Date.now() > end) return ob; await sleep(60); }
    },
    async ahead(k) {
      for (let i = 0; i < k; i++) {
        const ob = await c.wait();
        if (ob.result || !ob.turn.includes(ob.me)) break;
        const r = await page.evaluate(() => window.cap.auto('medium'));
        if (!r) break;
      }
      await c.wait();
      await sleep(o.after ?? 700);
    },
    async tap(i) {
      const p = await frame.evaluate((i) => window.__voice.at(i), i);
      if (!p) return false;
      const box = await (await frame.frameElement()).boundingBox();
      if (p.covered || (await frame.evaluate((i) => window.__voice.native(i), i))) await frame.evaluate((i) => window.__voice.click(i), i);
      else await page.mouse.click(box.x + p.x, box.y + p.y);
      await sleep(350);
      return true;
    },
    shot: (path) => page.screenshot({ path, type: 'jpeg', quality: 80 }),
    close: () => ctx.close(),
  };
  return c;
}

export async function pool(list, n, fn) {
  const q = [...list.entries()], out = [];
  await Promise.all(Array.from({ length: n }, async () => {
    while (q.length) { const [i, x] = q.shift(); try { out[i] = await fn(x, i); } catch (e) { out[i] = { error: String(e.message ?? e).slice(0, 300) }; } }
  }));
  return out;
}

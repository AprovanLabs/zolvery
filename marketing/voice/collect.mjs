// Snapshots the controls of games at several points in a match.
// node marketing/voice/collect.mjs <outdir> [slug...]   STEPS=0,3,8
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { setup, open, pool, quit, sleep, REPO } from './harness.mjs';

const [out, ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const steps = (process.env.STEPS ?? '0,4').split(',').map(Number);
const all = (await setup()).filter((g) => !g.manifest.realtime && (!only.length || only.includes(g.slug)));
const limit = (p, ms) => Promise.race([p, sleep(ms).then(() => { throw new Error('timeout'); })]);

await pool(all, +(process.env.JOBS ?? 4), async (g) => {
  const file = `${out}/${g.slug}.json`;
  if (existsSync(file)) return;
  const lf = `${REPO}/games/${g.slug}/listing.json`;
  const listing = existsSync(lf) ? JSON.parse(readFileSync(lf, 'utf8')) : {};
  const rec = { slug: g.slug, name: g.manifest.name, description: g.manifest.description, category: listing.category ?? (g.slug.startsWith('ai-') ? 'maker' : ''), tags: listing.tags ?? [], manifest: { seats: g.manifest.seats, group: !!g.manifest.group, hasBot: g.manifest.hasBot, hidden: g.manifest.hidden ?? g.manifest.hasView, daily: !!g.manifest.daily }, snaps: [] };
  let c;
  try {
    await limit((async () => {
      c = await open(g.slug, { seed: +(process.env.SEED ?? 3) });
      let done = 0;
      for (const s of steps) {
        if (s > done) { if (!g.manifest.hasBot) break; await c.ahead(s - done); done = s; } else { await c.wait(); await sleep(300); }
        const ob = await c.obs();
        if (ob.result) break;
        let r = await c.read();
        if (process.env.DEEP && s > 0 && s % 2 === 0) {
          // Take the first half of a two-step move, such as picking up a piece.
          const cand = r.controls.filter((x) => x.group && !/tool|auto/i.test(x.group + x.label));
          if (cand.length) { await c.tap(cand[(s * 7) % cand.length].i); const ob2 = await c.obs(); if (ob2.seq !== ob.seq) { await c.wait(); await sleep(500); } r = await c.read(); }
        }
        const img = `${g.slug}-${s}.jpg`;
        if (process.env.SHOTS) await c.shot(`${out}/${img}`);
        rec.snaps.push({ at: s, seq: ob.seq, seats: ob.seats.map((x) => x.name), me: ob.me, ...r, img: process.env.SHOTS ? img : undefined, view: process.env.VIEW ? ob.state : undefined });
      }
    })(), 60000);
  } catch (e) { rec.error = String(e.message).slice(0, 200); }
  await c?.close().catch(() => {});
  writeFileSync(file, JSON.stringify(rec));
  console.log(g.slug, rec.error ?? rec.snaps.map((s) => s.controls.length).join(','));
});
await quit();
process.exit(0);

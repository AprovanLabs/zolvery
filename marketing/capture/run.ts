// Capture entry point, bundled with every spec. The CLI calls it two ways:
//   index <slug...>   writes WORK/build/index.json: which capture makes each take or still, and single-game plans
//   <capture...>      records those captures
import { writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { open, quit, sheet, drag, WORK, REPO, type Cap } from './lib';
import { sim, catalog } from './sim';
import { stopApp } from './app';
import type { Take, Step, Video, Capture } from './spec';
import { specs, sets } from 'specs';
import { fallback } from './fallback';

const target = (c: Cap, t: string | number, nth = 0) => (typeof t === 'number' ? c.loc('[data-cell]').nth(t) : c.loc(t).nth(nth));

async function run(c: Cap, steps: Step[]) {
  for (const s of steps as any[]) {
    if ('wait' in s) await c.rec(s.wait);
    else if ('mark' in s) c.mark(s.mark);
    else if ('click' in s) await c.click(target(c, s.click, s.nth));
    else if ('button' in s) await c.click(c.btn(new RegExp(s.button)).first());
    else if ('cell' in s) await c.click(target(c, s.cell));
    else if ('key' in s) await c.key(s.key);
    else if ('type' in s) for (const ch of s.type) { await c.key(ch === ' ' ? 'Space' : ch); await c.rec(s.pace ?? 0.1); }
    else if ('move' in s) {
      if (s.at !== undefined) { const p = await c.mid(target(c, s.at)); c.tap(p.x, p.y); }
      await c.move(s.move);
    } else if ('auto' in s) {
      for (let i = 0; i < s.auto && !(await c.over()); i++) {
        await c.recUntil(c.myTurn, 6);
        if (await c.over()) break;
        if (!(await c.auto())) break;
        await c.rec(s.gap ?? 0.9);
      }
    } else if ('drag' in s) await drag(c, await Promise.all(s.drag.map((t: any) => c.mid(target(c, t)))), s.sec ?? 0.8);
    else if ('until' in s) await c.recUntil(s.until === 'turn' ? c.myTurn : s.until === 'over' ? c.over : () => c.loc(s.until).count(), s.max ?? 8);
    else if ('cue' in s) c.cue(s.cue, s.force, 0, s.delay);
    else throw new Error('unknown step ' + JSON.stringify(s));
  }
}

async function record(slug: string, name: string, t: Take) {
  const o = { ...(t.open ?? {}) };
  Object.assign(o, (await t.prepare?.(sim(slug), o)) ?? {});
  const c = await open(slug, o);
  try {
    await c.freeze();
    await c.skip(300);
    await t.setup?.(c);
    if (t.crop) await c.around([t.crop].flat(), t.pad ?? 10);
    else if (!c.cropped) await c.autoFit(t.pad ?? 10);
    await c.start(`${slug}.${name}`);
    if (t.steps) await run(c, t.steps);
    await t.play?.(c);
    await c.stop();
  } finally { await c.close(); }
}

function specFor(slug: string): Video {
  if (specs[slug]) return specs[slug];
  const g = catalog.find((x: any) => x.slug === slug);
  if (!g) throw new Error('no game ' + slug);
  const f = `${REPO}/games/${slug}/listing.json`;
  return fallback(slug, g.manifest, existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
}

const captures: Record<string, Capture> = {};
const makes: Record<string, string> = {};
const claim = (id: string, fn: Capture) => {
  if (captures[id]) throw new Error(`Two captures are named ${id}`);
  captures[id] = fn;
  for (const m of fn.makes ?? [id]) {
    if (makes[m] && makes[m] !== id) throw new Error(`${makes[m]} and ${id} both make ${m}`);
    makes[m] = id;
  }
};
for (const set of sets) for (const [id, fn] of Object.entries<Capture>(set)) claim(id, fn);
const plan = (slug: string) => {
  const { takes, ...rest } = specFor(slug);
  for (const [name, t] of Object.entries(takes)) claim(`${slug}.${name}`, () => record(slug, name, t));
  return { slug, name: catalog.find((x: any) => x.slug === slug).manifest.name, auto: !specs[slug], ...rest, takes: Object.keys(takes) };
};

const [cmd, ...args] = process.argv.slice(2);
let failed = 0;
if (cmd === 'index') {
  const plans: any = {};
  for (const slug of new Set([...Object.keys(specs), ...args])) {
    try { plans[slug] = plan(slug); } catch (e: any) { plans[slug] = { error: e.message }; }
  }
  writeFileSync(`${WORK}/build/index.json`, JSON.stringify({ makes, app: Object.keys(captures).filter((k) => captures[k].app), plans }));
} else {
  const list = [cmd, ...args];
  for (const slug of new Set(list.filter((k) => !captures[k] && k.includes('.')).map((k) => k.split('.')[0]))) plan(slug);
  for (const id of list) {
    try {
      if (!captures[id]) throw new Error(`No capture named ${id}`);
      await captures[id]();
      for (const m of captures[id].makes ?? [id]) sheet(m);
    } catch (e: any) {
      failed++; console.error(id, 'FAILED', e.stack?.slice(0, 1500));
      // Half a capture must not pass for a cached one.
      for (const m of captures[id]?.makes ?? [id]) for (const p of [`takes/${m}`, `stills/${m}.png`]) rmSync(`${WORK}/${p}`, { recursive: true, force: true });
    }
  }
}
stopApp();
await quit();
process.exit(failed ? 1 : 0);

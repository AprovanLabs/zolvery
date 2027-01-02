// Capture entry point, bundled with every spec. The CLI calls it two ways:
//   index <slug...>   writes WORK/build/index.json: which capture makes each take or still, and single-game plans
//   find <slug> [name] [args]   runs a search kept in a game's spec
//   <capture...>      records those captures
import { writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { open, quit, sheet, drag, WORK, KIT, type Cap } from './lib';
import { series } from '../kit/series.mjs';
import { sim, catalog } from './sim';
import { stopApp } from './app';
import type { Take, Step, Video, Capture } from './spec';
import { watch } from './watch';
import { specs, sets, videos } from 'specs';
import { recordWatch, watchGame } from './wrist';
import { recordWidget, widgetGame, widgetPlan, widgetVideo } from './widget';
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

/** Changes when anything that could alter a game's takes changes. Words, cuts, and searches don't count. */
const plain = (_: string, v: any) => (typeof v === 'function' ? String(v) : v);
/** A plan's key is a game's slug, or `<set>/<slug>` for a single-game video kept in another set. */
const slugOf = (key: string) => key.split('/').pop()!;
const own = (key: string): any => (key.includes('/') ? videos[key] : specs[key]);
/** A game's spec, or a draft for a widget video without one. */
const specOf = (key: string): any => own(key) ?? (key.startsWith('widget-games/') ? widgetVideo({}) : undefined);

function stampOf(key: string, name: string, t: Take) {
  const slug = slugOf(key);
  const h = createHash('sha1').update(catalog.find((x: any) => x.slug === slug)?.version ?? '').update(name);
  h.update(JSON.stringify(t, plain));
  const on = specOf(key)?.on;
  if (on) for (const f of ['capture/mini.ts', 'capture/taps.ts', 'capture/wrist.ts', 'capture/wrist.html', 'kit/wrist.mjs', ...(on === 'widget' ? ['capture/widget.ts', 'capture/home.html', 'capture/statusbar.js'] : [])]) h.update(readFileSync(`${KIT}/${f}`));
  if (own(key)) {
    const src = readFileSync(`${KIT}/specs/${key.includes('/') ? key : `games/${key}`}.ts`, 'utf8');
    const at = src.search(/export default (video|watchVideo|widgetVideo)\(/);
    // Top-level fields sit two spaces in. A file laid out otherwise is hashed whole.
    const body = at < 0 ? '' : src.slice(at).split(/\n(?=  \S)/);
    const kept = body.filter((f) => !/^  (hook|caption|caps|parts|find|quiet|mood):/.test(f));
    h.update(on === 'widget' || body.some((f) => f.startsWith('  takes:')) ? src.slice(0, at) + kept.join('\n') : src);
    for (const [, mod] of src.matchAll(/from ['"]\.\/shared\/([\w-]+)/g)) h.update(readFileSync(`${KIT}/specs/games/shared/${mod}.ts`));
  }
  return h.digest('hex').slice(0, 12);
}

async function record(slug: string, name: string, t: Take) {
  const o = { ...(t.open ?? {}) };
  Object.assign(o, (await t.prepare?.(sim(slug), o)) ?? {});
  const c = await open(slug, o);
  const w = watch(c);
  try {
    await c.freeze();
    await c.skip(300);
    await t.setup?.(c);
    if (t.crop) await c.around([t.crop].flat(), t.pad ?? 10);
    else if (!c.cropped) await c.autoFit(t.pad ?? 10);
    await c.start(`${slug}.${name}`);
    await w.look();
    if (t.steps) await run(c, t.steps);
    await t.play?.(c);
    await w.look();
    await c.stop({ stamp: stampOf(slug, name, t), seen: w.seen() });
  } finally { w.stop(); await c.close(); }
}

function specFor(slug: string): Video {
  if (specs[slug]) return specs[slug];
  const g = catalog.find((x: any) => x.slug === slug);
  if (!g) throw new Error('no game ' + slug);
  return fallback(slug, g.manifest);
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
const stamps: Record<string, string> = {};
const plan = (key: string) => {
  const slug = slugOf(key), id = key.replace('/', '-');
  const g = catalog.find((x: any) => x.slug === slug);
  if (!g) throw new Error('no game ' + slug);
  const spec = specOf(key) ?? specFor(slug);
  const { takes, find, mood, on, choose, crown, sound, ...rest } = (spec.on === 'widget' ? widgetPlan(slug, spec) : spec) as any;
  const extra = Object.keys(rest).filter((k) => !['hook', 'caption', 'parts', 'quiet', 'concept'].includes(k));
  if (extra.length) throw new Error(`${slug}: unknown field ${extra.join(', ')}. The series sets format, music, length, and ending.`);
  if (!takes || !rest.parts?.length) throw new Error(`${slug} needs takes and parts`);
  for (const [name, t] of Object.entries(takes)) {
    const take = `${id}.${name}`, stamp = (stamps[take] = stampOf(key, name, t as Take));
    claim(take, () => (on === 'widget' ? recordWidget(slug, take, t as any, stamp) : on === 'watch' ? recordWatch(slug, take, t as any, own(key), stamp) : record(slug, name, t as Take)));
  }
  const { post, parts, think, ...fixed } = series(slug, g.manifest.name, mood, on);
  return { slug, id, on, name: g.manifest.name, auto: !own(key), ...rest, ...fixed, text: rest.caption, caption: post(rest.caption ?? ''), takes: Object.keys(takes) };
};

const [cmd, ...args] = process.argv.slice(2);
let failed = 0;
if (cmd === 'index') {
  const plans: any = {};
  for (const slug of new Set([...Object.keys(specs), ...args])) {
    try { plans[slug] = plan(slug); } catch (e: any) { plans[slug] = { error: e.message }; }
  }
  writeFileSync(`${WORK}/build/index.json`, JSON.stringify({ makes, stamps, app: Object.keys(captures).filter((k) => captures[k].app), plans }));
} else if (cmd === 'find') {
  const [slug, ...more] = args, all = own(slug)?.find ?? {}, names = Object.keys(all);
  const name = all[more[0]] ? more.shift()! : names.length === 1 ? names[0] : '';
  if (!all[name]) { console.error(names.length ? `${slug} has: ${names.join(', ')}` : `Add a \`find\` entry to specs/games/${slug}.ts`); failed = 1; }
  else await all[name](own(slug).on === 'widget' ? await widgetGame(slugOf(slug), own(slug)) : own(slug).on === 'watch' ? await watchGame(slugOf(slug)) : sim(slug), ...more);
} else {
  const list = [cmd, ...args];
  const keys = Object.fromEntries(Object.keys(videos).filter((k) => videos[k]).map((k) => [k.replace('/', '-'), k]));
  for (const slug of new Set(list.filter((k) => !captures[k] && k.includes('.')).map((k) => k.split('.')[0]))) plan(keys[slug] ?? slug.replace(/^widget-games-/, 'widget-games/'));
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

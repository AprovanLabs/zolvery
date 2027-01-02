// Capture entry point, bundled with every spec. The CLI calls it two ways:
//   index <slug...>   writes WORK/build/index.json: which capture makes each take or still, and single-game plans
//   find <slug> [name] [args]   runs a search kept in a game's spec
//   <capture...>      records those captures
import { writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { quit, sheet, WORK, KIT } from './lib';
import { series } from '../kit/series.mjs';
import { sim, catalog } from './sim';
import { stopApp } from './app';
import { inApp, type Take, type Video, type Capture } from './spec';
import { staged } from './take';
import { onPhone, type PhoneName } from './phone';
import { PHONES } from '../kit/phones.mjs';
import { specs, sets, videos } from 'specs';
import { recordWatch, watchGame } from './wrist';
import { recordWidget, widgetGame, widgetPlan, widgetVideo } from './widget';
import { fallback } from './fallback';

/** Changes when anything that could alter a game's takes changes. Words, cuts, and searches don't count. */
const plain = (_: string, v: any) => (typeof v === 'function' ? String(v) : v);
/** A plan's key is a game's slug, or `<set>/<slug>` for a single-game video kept in another set. */
const slugOf = (key: string) => key.split('/').pop()!;
const own = (key: string): any => (key.includes('/') ? videos[key] : specs[key]);
/** A game's spec, or a draft for a widget video without one. */
const specOf = (key: string): any => own(key) ?? (key.startsWith('widget-games/') ? widgetVideo({}) : undefined);

/** The code in a spec file that shapes its takes, with the helpers and other specs it imports. */
function sourceOf(file: string, on?: string): string {
  const src = readFileSync(`${KIT}/specs/${file}.ts`, 'utf8');
  const at = src.search(/export default (video|watchVideo|widgetVideo|ipadVideo)\(/);
  // Top-level fields sit two spaces in. A file laid out otherwise is hashed whole.
  const body = at < 0 ? '' : src.slice(at).split(/\n(?=  \S)/);
  const kept = body.filter((f) => !/^  (hook|caption|caps|parts|find|quiet|mood):/.test(f));
  let out = on === 'widget' || body.some((f) => f.startsWith('  takes:')) ? src.slice(0, at) + kept.join('\n') : src;
  for (const [, mod] of src.matchAll(/from ['"](?:\.|\.\.\/games)\/shared\/([\w-]+)/g)) out += readFileSync(`${KIT}/specs/games/shared/${mod}.ts`);
  for (const [, mod] of src.matchAll(/from ['"]\.\.\/games\/([\w-]+)['"]/g)) out += sourceOf(`games/${mod}`);
  return out;
}

function stampOf(key: string, name: string, t: Take) {
  const slug = slugOf(key);
  const h = createHash('sha1').update(catalog.find((x: any) => x.slug === slug)?.version ?? '').update(name);
  const { on, screen } = specOf(key) ?? {};
  // The bundler renames functions in a spec several sets import, so takes on a screen go by their source alone.
  h.update(JSON.stringify(t, screen ? undefined : plain));
  if (on === 'watch' || on === 'widget') for (const f of ['capture/mini.ts', 'capture/taps.ts', 'capture/wrist.ts', 'capture/wrist.html', 'kit/wrist.mjs', ...(on === 'widget' ? ['capture/widget.ts', 'capture/home.html', 'capture/statusbar.js'] : [])]) h.update(readFileSync(`${KIT}/${f}`));
  if (own(key)) {
    // Games open under the back bar, so the tab bar's room doesn't matter.
    if (screen) h.update(JSON.stringify((PHONES as any)[screen], (k, v) => (k === 'tabs' ? undefined : v))).update(readFileSync(`${KIT}/capture/statusbar.js`));
    h.update(sourceOf(key.includes('/') ? key : `games/${key}`, on));
  }
  return h.digest('hex').slice(0, 12);
}

/** Films a take inside a whole app screen. */
async function recordOn(screen: PhoneName, slug: string, take: string, t: Take, stamp: string) {
  const { p, close } = onPhone(screen, 'film', take);
  try { await p.inside(() => staged(slug, t, (_, film) => film(take, { stamp }))); } finally { await close(); }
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
  const { takes, find, mood, on, screen, choose, crown, sound, ...rest } = (spec.on === 'widget' ? widgetPlan(slug, spec) : spec) as any;
  const extra = Object.keys(rest).filter((k) => !['hook', 'caption', 'parts', 'quiet', 'concept'].includes(k));
  if (extra.length) throw new Error(`${slug}: unknown field ${extra.join(', ')}. The series sets format, music, length, and ending.`);
  if (!takes || !rest.parts?.length) throw new Error(`${slug} needs takes and parts`);
  for (const [name, t] of Object.entries(takes)) {
    const take = `${id}.${name}`, stamp = (stamps[take] = stampOf(key, name, t as Take));
    if (screen) claim(take, inApp([take], () => recordOn(screen, slug, take, t as Take, stamp)));
    else claim(take, () => (on === 'widget' ? recordWidget(slug, take, t as any, stamp) : on === 'watch' ? recordWatch(slug, take, t as any, own(key), stamp) : staged(slug, t as Take, (_, film) => film(take, { stamp }))));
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

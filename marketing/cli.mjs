#!/usr/bin/env node
// Zolvery marketing toolkit. Run `pnpm marketing help`. See README.md.
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const HELP = `pnpm marketing <command> [targets] [options]

  setup                  Check tools, build the checkout if needed, download music samples
  list                   Every video and still, by set
  games [group:<name>]   Every game and whether it has a single-game spec
  render <target...>     Record missing takes, then render
  preview <target...>    Record missing takes, then write review sheets only
  capture <target|take...>  Record takes only
  shots <target...>      List the device captures a store set needs
  new <slug>             Start specs/games/<slug>.ts, or specs/widget-games/<slug>.ts for widget-games/<slug>
  new <set>/<name>       Start a trailer in specs/<set>/
  deliver <target...> --to <dir> [--review <dir>]  Copy rendered single-game videos that passed every check
  tool <name> [args]     Run tools/<name>.ts: scout, seeds, minis, voice, or find <slug> [name] from a game's spec
  music <name...>        Render a music track or style to MP3
  overview <target...>   One sheet of everything rendered for these targets
  report                 Write captions and warnings of rendered media to report.csv
  shrink <file.mp4> [MB] Re-encode under a size limit (default 8)
  gif <file.mp4> [start] [length]  Make a silent GIF

Targets: a set (launch, accessibility, themes, ai-beta, make-games, app-store, ipad-store, play-store, watch, watch-games, widget-games, ipad, ipad-games, games), an id (launch/trailer), a unique
short name (clip-ur, royal-game-of-ur), a prefix (themes/sports), games/<any slug>, widget-games/<any mini game>,
group:<name> or cat:<category> for every game in one, or all (without store sets, unless --captures is given).

Options:
  --games <n>            Catalog size shown in copy
  --stores ios|both|off  Store badges on end cards: App Store only, with Google Play, or none
  --captures <dir>       Folder of device screenshots and recordings for app-store, ipad-store, or watch
  --draft                Stand in for missing device captures and mark the output as a draft
  --recapture            Record takes again even when cached
  --yes                  Let voice control takes pay for missing model answers and spoken lines
  --only videos|stills   Limit a set to one kind
  --resume               Skip outputs that already exist
  --accept               With deliver, copy videos that have warnings too
  --jobs <n>             Captures to run at once (default 3)
  --out <dir>            Where finished files go (default .data/marketing/out)`;

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf('--' + n); if (i < 0) return undefined; const v = args.splice(i, 2)[1]; if (v === undefined) die(`--${n} needs a value`); return v; };
const has = (n) => { const i = args.indexOf('--' + n); return i >= 0 && !!args.splice(i, 1); };
function die(msg) { console.error(msg); process.exit(1); }

// The switches are read when kit/brand.mjs loads, so set them first.
const games = flag('games'), stores = flag('stores'), out = flag('out');
if (games) { if (!(+games > 0)) die('--games needs a number'); process.env.MARKETING_GAMES = games; }
if (stores) process.env.MARKETING_STORES = stores;
if (out) process.env.MARKETING_OUT = resolve(process.env.INIT_CWD ?? '.', out);
const captures = flag('captures');
if (captures) process.env.MARKETING_CAPTURES = resolve(process.env.INIT_CWD ?? '.', captures);
if (has('draft')) process.env.MARKETING_DRAFT = '1';
if (has('yes')) process.env.MARKETING_YES = '1';
const to = flag('to'), reviewTo = flag('review'), accept = has('accept');
const only = flag('only'), jobs = +(flag('jobs') ?? 3), force = has('recapture'), resume = has('resume');
const [cmd = 'help', ...rest] = args;
if (cmd === 'help' || has('help')) { console.log(HELP); process.exit(0); }

const { KIT, REPO, WORK, OUT, END, dir, ff, json, probe, catalog } = await import('./kit/env.mjs');
const B = await import('./kit/bundle.mjs');
if (stores) await import('./kit/brand.mjs').catch((e) => die(e.message));

const { SKIP, LATER, GROUPS, members, series } = await import('./kit/series.mjs');
const inGroup = (g) => (GROUPS.includes(g) ? members('group', g) : die(`Groups: ${GROUPS.join(', ')}`));
const userPath = (p) => resolve(process.env.INIT_CWD ?? '.', p);

async function load() {
  const items = new Map();
  for (const set of B.sets()) {
    for (const f of readdirSync(`${KIT}/specs/${set}`).filter((f) => f.endsWith('.mjs')).sort()) {
      const m = await import(pathToFileURL(`${KIT}/specs/${set}/${f}`).href);
      const add = (kind, name, make, o) => items.set(`${set}/${name}`, { id: `${set}/${name}`, kind, make, ...(m.device ? { device: m.device, name } : {}), ...(m.overview ? { overview: m.overview } : {}), ...o });
      for (const [name, make] of Object.entries(m.videos ?? {})) add('videos', name, make, { gifs: [], poster: m.poster });
      for (const [name, make] of Object.entries(m.stills ?? {})) add('stills', name, make);
      for (const [name, g] of Object.entries(m.gifs ?? {})) items.get(`${set}/${g.from}`).gifs.push({ ...g, file: `${OUT}/${set}/${name}.gif` });
    }
  }
  for (const slug of B.gameSpecs()) items.set(`games/${slug}`, gameItem(slug));
  for (const id of B.setVideos()) items.set(id, { id, kind: 'videos', slug: id, gifs: [] });
  return items;
}
const gameItem = (slug) => ({ id: `games/${slug}`, kind: 'videos', slug, gifs: [] });
const fileOf = (it) => {
  // Drafts get their own folder and suffix, so they can't pass for finished media.
  const id = it.device?.draft ? `${it.id.replace('/', '-draft/')}-draft` : it.id;
  return `${OUT}/${id}.${it.kind === 'videos' ? 'mp4' : 'png'}`;
};

function select(items, targets) {
  if (!targets.length) die(`Name a target. Try: ${[...B.sets(), 'games'].join(', ')}`);
  const all = [...items.values()], picked = new Map();
  const known = new Set(catalog().map((g) => g.slug));
  for (const raw of targets) {
    const t = raw.replace(/\/$/, '');
    let hit = t === 'all' ? all.filter((i) => !i.device || i.device.ready) : items.has(t) ? [items.get(t)] : all.filter((i) => i.id.startsWith(t + '/'));
    // A game's own video keeps its short name when another set has one of the same game.
    if (!hit.length) hit = all.filter((i) => basename(i.id) === t && !(i.slug && i.slug.includes('/')));
    if (hit.length > 1 && t !== 'all' && !hit[0].id.startsWith(t + '/')) die(`${t} could be ${hit.map((i) => i.id).join(' or ')}`);
    if (!hit.length && t.startsWith('cat:')) hit = members('category', t.slice(4)).filter((s) => known.has(s)).map(gameItem);
    if (!hit.length && t.startsWith('group:')) hit = inGroup(t.slice(6)).filter((s) => known.has(s)).map(gameItem);
    const slug = t.replace(/^games\//, '');
    if (!hit.length && t.startsWith('widget-games/')) {
      const s = t.slice(13);
      if (SKIP.includes(s)) die(`${s} is left out of marketing`);
      if (!catalog().some((g) => g.slug === s && g.mini)) die(`${s} has no mini game. pnpm marketing tool minis lists them`);
      hit = [{ id: t, kind: 'videos', slug: t, gifs: [] }];
    }
    if (!hit.length && known.has(slug)) { if (SKIP.includes(slug)) die(`${slug} is left out of marketing`); hit = [gameItem(slug)]; }
    if (!hit.length) die(`Nothing matches ${t}. See pnpm marketing list`);
    for (const i of hit) if (!only || i.kind === only) picked.set(i.id, i);
  }
  return [...picked.values()];
}

function gif(src, file, start = 0, length = 12, { speed = 1.25, width = 800 } = {}) {
  dir(dirname(file));
  ff('-ss', start, '-t', length, '-i', src, '-vf', `setpts=${1 / speed}*PTS,fps=10,scale=${width}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, file);
  console.log(file);
}

/** Device captures the items need. */
const shotsFor = (list) => [...Map.groupBy(list.filter((i) => i.device), (i) => i.device)].flatMap(([d, l]) => d.shotList(l.map((i) => i.name)));
const shotLine = (s) => `${s.found ? 'have   ' : 'missing'}  ${(s.name + (s.video ? '.mov' : '.png')).padEnd(30)} ${s.show}`;

async function produce(mode) {
  const items = await load();
  let list = select(items, rest);
  if (resume) list = list.filter((i) => !existsSync(fileOf(i)));
  if (mode === 'preview') list = list.filter((i) => i.kind === 'videos' || rest.some((t) => i.id.endsWith(t)));
  const lacking = shotsFor(list.filter((i) => !i.device?.draft)).filter((s) => !s.found);
  if (lacking.length) die(`${captures ? `Captures missing from ${captures}` : 'These need device captures. Pass --captures <dir>, or --draft to use stand-ins'}:\n${lacking.map(shotLine).join('\n')}`);
  const ix = await B.index(list.filter((i) => i.slug).map((i) => i.slug));
  const { discover } = await import('./compose/takes.mjs');
  const { renderVideo, renderStill, timeline } = await import('./compose/render.mjs');
  const failed = [];
  list = list.filter((i) => { const e = i.slug && ix.plans[i.slug].error; if (e) { console.error(e); failed.push(i.id); } return !e; });
  const needs = (i) => (i.slug ? ix.plans[i.slug].takes.map((t) => `${ix.plans[i.slug].id}.${t}`) : discover(() => { const s = i.make(); if (i.kind === 'videos') timeline(s); }));
  const wants = new Map(list.map((i) => [i.id, needs(i)]));
  const missing = new Set(await B.capture([...wants.values()].flat(), ix, { jobs, force }));
  // A spec that stopped early on a missing take may ask for more now.
  for (let k = 0; k < 3; k++) {
    const more = [];
    for (const i of list) if (!i.slug && !wants.get(i.id).some((n) => missing.has(n))) { wants.set(i.id, needs(i)); more.push(...wants.get(i.id).filter((n) => !B.cached(n))); }
    if (!more.length) break;
    for (const n of await B.capture(more, ix, { jobs })) missing.add(n);
  }
  list = list.filter((i) => { const m = wants.get(i.id).filter((n) => missing.has(n)); if (m.length) { console.error(`${i.id}: could not record ${m.join(', ')}`); failed.push(i.id); } return !m.length; });
  if (mode !== 'capture') {
    // A store folder holds one numbered set, so drop screenshots an earlier order left behind.
    if (mode === 'render') for (const d of new Set(list.filter((i) => i.device && i.kind === 'stills').map((i) => dirname(fileOf(i))))) {
      if (!existsSync(d)) continue;
      const kept = new Set([...items.values()].map((i) => fileOf(i)));
      for (const f of readdirSync(d)) if (/^\d\d-.*\.png$/.test(f) && !kept.has(`${d}/${f}`)) rmSync(`${d}/${f}`);
    }
    // Stills first, so a long batch shows something early.
    for (const i of [...list.filter((i) => i.kind === 'stills'), ...list.filter((i) => i.kind === 'videos')]) {
      try {
        if (i.kind === 'stills') await renderStill(i.id, i.make(), fileOf(i));
        else {
          await renderVideo(i.id, i.slug ? ix.plans[i.slug] : i.make(), fileOf(i), { game: !!i.slug, preview: mode === 'preview' });
          // `body` takes everything before the end card.
          if (mode === 'render') for (const g of i.gifs) gif(fileOf(i), g.file, g.start, g.body ? +probe(fileOf(i), 'format=duration') - END - 0.3 - (g.start ?? 0) : g.length, g);
        }
      } catch (e) { console.error(`${i.id} FAILED: ${e.stack ?? e.message}`); failed.push(i.id); }
    }
  }
  if (failed.length) console.error('Failed:', failed.join(' '));
  return failed.length ? 1 : 0;
}

const commands = {
  async setup() {
    for (const t of ['ffmpeg', 'ffprobe']) if (spawnSync(t, ['-version']).error) die(`${t} is missing. Install FFmpeg first.`);
    const run = (c, a) => { if (spawnSync(c, a, { cwd: REPO, stdio: 'inherit' }).status) die(`${c} ${a.join(' ')} failed`); };
    if (!existsSync(`${REPO}/dist/games/index.json`)) run('pnpm', ['build', '--skip-checks']);
    const { launch, quit } = await import('./kit/server.mjs');
    try { await launch(); } catch { run('pnpm', ['exec', 'playwright', 'install', 'chromium']); }
    await quit();
    await (await import('./audio/samples.mjs')).ensureSamples();
    await B.bundle();
    console.log(`Ready. Work files go in ${WORK}`);
  },
  async list() {
    const { GAMES, STORES } = await import('./kit/brand.mjs');
    for (const i of (await load()).values()) console.log(`${i.kind === 'videos' ? 'video' : 'still'}  ${i.id}`);
    console.log(`\nCatalog count ${GAMES}+, store badges ${STORES}. Music: ${(await import('./audio/music.mjs')).MUSIC.join(', ')}`);
  },
  games() {
    const specced = new Set(B.gameSpecs()), want = rest[0] && new Set(inGroup(rest[0].replace(/^group:/, '')));
    const rows = catalog().filter((g) => !SKIP.includes(g.slug) && g.root.startsWith(REPO + '/dist') && (!want || want.has(g.slug))).map(({ slug, manifest: m }) => {
      const S = series(slug, m.name);
      return [S.group, S.category, S.format, slug, LATER.includes(slug) ? 'later' : specced.has(slug) ? 'spec' : m.realtime ? 'draft:realtime' : m.hasBot && !m.group ? 'draft:bot' : 'needs-spec'];
    }).sort((a, b) => a.join(' ').localeCompare(b.join(' ')));
    for (const r of rows) console.log(r.map((x, i) => x.padEnd([12, 6, 11, 22, 0][i])).join(' '));
    console.log(`${rows.length} games, ${rows.filter((r) => r[4] === 'spec').length} with a spec`);
  },
  async shots() {
    const list = shotsFor(select(await load(), rest));
    if (!list.length) die('Those targets use no device captures');
    for (const s of list) console.log(shotLine(s));
    console.log('\nA .mov can also be .mp4 or .m4v. A .png can also be .jpg, or a frame of a recording with the same name.');
  },
  render: () => produce('render'),
  preview: () => produce('preview'),
  async capture() {
    const items = await load(), known = new Set(catalog().map((g) => g.slug));
    const target = (t) => t === 'all' || /^(cat|group):/.test(t) || known.has(t.replace(/^games\//, '')) || [...items.keys()].some((id) => id === t || id.startsWith(t + '/') || basename(id) === t);
    if (rest.some(target)) return produce('capture');
    const ix = await B.index(rest.filter((t) => t.includes('.')).map((t) => t.split('.')[0]));
    const raw = rest.filter((t) => ix.makes[t] || Object.values(ix.makes).includes(t));
    if (!raw.length) return produce('capture');
    const names = Object.keys(ix.makes).filter((n) => raw.includes(n) || raw.includes(ix.makes[n]));
    const missing = await B.capture(names, ix, { jobs, force });
    if (missing.length) console.error('Failed:', missing.join(' '));
    return missing.length ? 1 : 0;
  },
  new() {
    const [t] = rest;
    if (!t) die('Usage: pnpm marketing new <slug> | <set>/<name>');
    const write = (f, text) => { if (existsSync(f)) die(`${f} exists`); dir(dirname(f)); writeFileSync(f, text); console.log('wrote', f); };
    const tpl = (n) => readFileSync(`${KIT}/templates/${n}`, 'utf8');
    if (t.startsWith('widget-games/')) {
      const g = catalog().find((x) => x.slug === t.slice(13) && x.mini);
      if (!g) die(`${t.slice(13)} has no mini game`);
      if (SKIP.includes(g.slug)) die(`${g.slug} is left out of marketing`);
      return write(`${KIT}/specs/${t}.ts`, tpl('widget.ts.txt').replaceAll('$NAME', g.manifest.name).replaceAll('$SLUG', g.slug));
    }
    if (t.includes('/') && !t.startsWith('games/')) {
      const [set, name] = t.split('/');
      write(`${KIT}/specs/${set}/${name}.mjs`, tpl('trailer.mjs.txt').replaceAll('$NAME', name).replaceAll('$SET', set));
      if (!existsSync(`${KIT}/specs/${set}/takes.ts`)) write(`${KIT}/specs/${set}/takes.ts`, tpl('takes.ts.txt').replaceAll('$SET', set));
      return;
    }
    const slug = t.replace(/^games\//, ''), g = catalog().find((x) => x.slug === slug);
    if (!g) die(`No game named ${slug}`);
    if (SKIP.includes(slug)) die(`${slug} is left out of marketing`);
    const S = series(slug, g.manifest.name);
    write(`${KIT}/specs/games/${slug}.ts`, tpl(S.think ? 'playalong.ts.txt' : g.manifest.realtime ? 'realtime.ts.txt' : 'game.ts.txt').replaceAll('$NAME', g.manifest.name).replaceAll('$SLUG', slug).replaceAll('$FORMAT', S.format));
  },
  async deliver() {
    if (!to) die('Usage: pnpm marketing deliver <target...> --to <dir> [--review <dir>]');
    const dest = dir(userPath(to)), rev = reviewTo && dir(userPath(reviewTo)), held = [];
    let n = 0;
    for (const i of select(await load(), rest).filter((i) => i.slug)) {
      const base = `${WORK}/review/${i.id.replaceAll('/', '-')}`, r = existsSync(base + '.json') ? json(base + '.json') : null, name = basename(i.id);
      const why = !r?.rendered || !existsSync(r.file) ? 'not rendered' : r.draft ? 'a draft without a spec' : r.warn.length && !accept ? r.warn.join('; ') : '';
      if (why) { console.error(`held ${i.slug}: ${why}`); held.push(i.slug); continue; }
      copyFileSync(r.file, `${dest}/${name}.mp4`);
      if (rev) {
        copyFileSync(base + '.jpg', `${rev}/${name}.jpg`);
        const { id, file, review, rendered, draft, ...keep } = r;
        writeFileSync(`${rev}/${name}.json`, JSON.stringify(keep, null, 1) + '\n');
      }
      n++;
    }
    console.log(`Delivered ${n} to ${dest}${held.length ? `, held ${held.length}` : ''}`);
    return held.length ? 1 : 0;
  },
  async tool() {
    const [name, ...a] = rest;
    if (name === 'find') {
      if (!B.gameSpecs().includes(a[0]) && !B.setVideos().includes(a[0])) die('Usage: pnpm marketing tool find <slug> [name] [args], for a game with a spec');
      await B.bundle([a[0]]);
      return B.node('run', ['find', ...a]);
    }
    if (!existsSync(`${KIT}/tools/${name}.ts`)) die(`Tools: ${readdirSync(`${KIT}/tools`).map((f) => f.slice(0, -3)).join(', ')}`);
    await B.bundle();
    return B.node(`tool-${name}`, a);
  },
  async music() {
    const { MUSIC, plan, render } = await import('./audio/music.mjs');
    if (!rest.length) die(`Music: ${MUSIC.join(', ')}`);
    for (const n of rest) { const P = plan(n); console.log(await render(P, P.length, `${dir(`${OUT}/music`)}/${n}.mp3`)); }
  },
  async overview() {
    const list = select(await load(), rest).filter((i) => existsSync(fileOf(i)));
    if (!list.length) die('Render these first');
    const { renderStill } = await import('./compose/render.mjs');
    const { logo, TAGLINE } = await import('./kit/brand.mjs');
    const covers = dir(`${WORK}/covers`);
    const groups = Map.groupBy(list, (i) => dirname(i.id));
    const fig = (i) => {
      const src = `${covers}/${i.id.replaceAll('/', '-')}.jpg`;
      ff(...(i.kind === 'videos' ? ['-ss', i.poster ?? 1] : []), '-i', fileOf(i), '-frames:v', 1, '-vf', 'scale=-2:720', '-q:v', 3, src);
      return `<figure><img src="/w/covers/${basename(src)}"><figcaption>${i.kind === 'videos' ? '▶ ' : ''}${basename(i.id)}</figcaption></figure>`;
    };
    await renderStill('overview', { w: 2400, css: `body{padding:70px 80px} header{display:flex;align-items:center;gap:40px;font-size:40px;font-weight:600;letter-spacing:-.02em}
      h2{font-size:36px;margin:56px 0 24px} .g{display:flex;flex-wrap:wrap;gap:28px} img{height:360px;display:block;border-radius:14px;outline:2px solid #e2e2e8}
      figcaption{font-size:20px;font-weight:550;color:#5f5f68;margin-top:12px;width:0;min-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} figure{min-width:0}`,
      html: `<header>${logo(56)}<span class="muted">${list.every((i) => i.device) ? list[0].device.title : list.every((i) => i.overview && i.overview === list[0].overview) ? list[0].overview : TAGLINE}</span></header>${[...groups].map(([g, l]) => `<h2>${g}</h2><div class="g">${l.map(fig).join('')}</div>`).join('')}` },
      `${OUT}/${rest.join('-').replaceAll('/', '-')}${list.some((i) => i.device?.draft) ? '-draft' : ''}-overview.png`);
  },
  report() {
    const d = `${WORK}/review`;
    const rows = existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => json(`${d}/${f}`)) : [];
    const q = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
    const csv = [['id', 'name', 'format', 'seconds', 'music', 'bpm', 'lufs', 'caption', 'draft', 'warnings'], ...rows.map((r) => [r.id, r.name, r.format, r.seconds, r.music?.title, r.music?.bpm, r.lufs, r.caption, r.draft ? 'yes' : '', r.warn.join('; ')])];
    writeFileSync(`${dir(OUT)}/report.csv`, csv.map((r) => r.map(q).join(',')).join('\n') + '\n');
    console.log(`${OUT}/report.csv (${rows.length} rows)`);
  },
  shrink() {
    const src = userPath(rest[0] ?? die('Usage: shrink <file.mp4> [MB]')), mb = +(rest[1] ?? 8);
    const rate = Math.floor((mb * 0.95e6 * 8) / +probe(src, 'format=duration') / 1000) - 170;
    const log = `${dir(`${WORK}/tmp`)}/pass`, file = src.replace(/\.mp4$/, `-${mb}mb.mp4`);
    const o = ['-i', src, '-c:v', 'libx264', '-preset', 'slow', '-b:v', `${rate}k`, '-pix_fmt', 'yuv420p', '-passlogfile', log];
    ff(...o, '-pass', 1, '-an', '-f', 'null', '-');
    ff(...o, '-pass', 2, '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', file);
    for (const f of readdirSync(`${WORK}/tmp`)) if (f.startsWith('pass')) rmSync(`${WORK}/tmp/${f}`);
    console.log(file);
  },
  gif() { const src = userPath(rest[0] ?? die('Usage: gif <file.mp4> [start] [length]')); gif(src, src.replace(/\.mp4$/, '.gif'), +(rest[1] ?? 0), +(rest[2] ?? 12)); },
};

if (!commands[cmd]) die(`Unknown command ${cmd}\n\n${HELP}`);
let code = 0;
try { code = (await commands[cmd]()) ?? 0; } catch (e) { console.error(e.message); code = 1; }
await (await import('./kit/server.mjs')).quit();
process.exit(code);

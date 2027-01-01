// The compositor: draws a timeline or a still in Chromium, then encodes, mixes, and checks it.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { FPS, WORK, dir, ff, probe } from '../kit/env.mjs';
import { mark, stores } from '../kit/brand.mjs';
import { launch, page as serveHtml, serve } from '../kit/server.mjs';
import { cached as music, plan as musicPlan } from '../audio/music.mjs';
import { mix } from '../audio/mix.mjs';
import { build, buildGame, timeOf } from './timeline.mjs';
import { checkFile, checkFootage } from './checks.mjs';
import { frameOf, meta } from './takes.mjs';

const flat = (id) => id.replaceAll('/', '-');

async function open(w, h, url, id) {
  const p = await (await launch()).newPage({ viewport: { width: w, height: h } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
  await p.goto(url);
  return { p, errors, check() { if (errors.length) throw new Error(`${id}: ${[...new Set(errors)].slice(0, 5).join('; ')}`); } };
}
async function stage(id, view) {
  const o = await open(view.w, view.h, `${await serve()}/k/compose/stage/index.html`, id);
  const issues = await o.p.evaluate((s) => window.setup(s), { ...view, mark: mark() });
  const cdp = await o.p.context().newCDPSession(o.p);
  const frame = async (t) => {
    await o.p.evaluate((t) => window.draw(t), t);
    return Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 94, optimizeForSpeed: true })).data, 'base64');
  };
  return { ...o, issues, frame };
}

/** Builds the timeline of a spec without drawing it. */
export function timeline(spec, game) {
  const M = musicPlan(spec.music, spec.slug ?? spec.theme ?? 'demo');
  if (!game) return { M, tl: build(spec, M.bpm) };
  const tl = buildGame(spec);
  return { M, tl: { ...tl, beats: Math.round((tl.body * M.bpm) / 60) } };
}

/** `cap` keeps a single-game video under 8 MB. */
function encode(file, cap) {
  const enc = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', ...(cap ? ['-maxrate', '3800k', '-bufsize', '7600k'] : []), '-profile:v', 'high', '-threads', '2',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-g', '60', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = once(enc, 'close');
  return {
    async write(b) { if (!enc.stdin.write(b)) await once(enc.stdin, 'drain'); },
    async end() { enc.stdin.end(); const [code] = await done; if (code) throw new Error('ffmpeg failed'); return file; },
  };
}

/**
 * Renders a video to `file`. Always writes a review sheet and a report under WORK/review.
 * With `preview`, stops after the review sheet.
 */
export async function renderVideo(id, spec, file, { game, preview, parts = 3 } = {}) {
  const { M, tl } = timeline(spec, game);
  const { cues, warn, review, ...rest } = tl;
  warn.push(...(spec.warn ?? []));
  const view = viewOf(spec, rest);
  const tmp = `${WORK}/tmp/${flat(id)}`, rev = dir(`${WORK}/review`);
  rmSync(tmp, { recursive: true, force: true }); dir(tmp);
  const pages = [];
  try {
    const first = await stage(id, view); pages.push(first);
    warn.push(...first.issues);
    const times = [...new Set(review.map((t) => +Math.max(0, Math.min(tl.total - 0.05, t)).toFixed(2)))].sort((a, b) => a - b);
    const seen = new Set();
    for (const [k, t] of times.entries()) {
      writeFileSync(`${tmp}/r${String(k).padStart(3, '0')}.jpg`, await first.frame(t));
      for (const b of await first.p.evaluate(() => window.audit())) seen.add(b);
    }
    first.check();
    warn.push(...seen);
    if (game) warn.push(...checkFootage(tl));
    const wide = tl.w > tl.h, cols = Math.min(wide ? 3 : 6, times.length);
    const sheet = `${rev}/${flat(id)}.jpg`;
    ff('-i', `${tmp}/r%03d.jpg`, '-vf', `scale=${wide ? 640 : 320}:-2,tile=${cols}x${Math.ceil(times.length / cols)}:padding=6:color=gray`, '-frames:v', 1, '-q:v', 3, sheet);
    if (preview && !wide && !spec.delivery) {
      const safe = await stage(id, { ...view, safe: true }); pages.push(safe);
      writeFileSync(`${rev}/${flat(id)}-safe.jpg`, await safe.frame(times[Math.min(2, times.length - 1)]));
    }
    for (const w of warn) console.warn(`  ! ${id}: ${w}`);
    const info = { id, file, name: spec.name ?? basename(id), format: spec.format ?? tl.layout, seconds: +tl.total.toFixed(1), music: { title: M.title, bpm: M.bpm }, caption: spec.caption ?? '', draft: !!(spec.auto || spec.draft), warn, review: times,
      ...(game ? { slug: spec.slug, group: spec.group, category: spec.category, hook: spec.hook, parts: spec.parts.map((p) => [p.head, p.say, p.cap].filter(Boolean).join(' / ')), rendered: false } : {}) };
    writeFileSync(`${rev}/${flat(id)}.json`, JSON.stringify(info, null, 1));
    if (preview) { console.log(`${id}: ${info.seconds}s, review ${sheet}`); return info; }

    console.log(`${id}: rendering ${info.seconds}s`);
    const track = await music(M, tl.beats);
    info.lufs = mix(cues, tl.total, track, `${tmp}/mix.wav`, spec.mix);
    while (pages.length < parts) pages.push(await stage(id, view));
    const total = Math.round(tl.total * FPS);
    const files = await Promise.all(pages.slice(0, parts).map(async (pg, k) => {
      const enc = encode(`${tmp}/${k}.mp4`, game);
      for (let i = Math.floor((total * k) / parts); i < Math.floor((total * (k + 1)) / parts); i++) await enc.write(await pg.frame(i / FPS));
      pg.check();
      return enc.end();
    }));
    writeFileSync(`${tmp}/list.txt`, files.map((f) => `file '${basename(f)}'`).join('\n'));
    dir(dirname(file));
    const D = spec.delivery;
    const video = D ? ['-c:v', 'libx264', '-preset', 'medium', '-profile:v', 'high', '-level:v', D.level, '-b:v', D.rate, '-minrate', D.rate, '-maxrate', D.rate, '-bufsize', D.rate,
      '-x264-params', 'nal-hrd=cbr', '-pix_fmt', 'yuv420p', '-r', FPS, '-g', 30, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'] : ['-c:v', 'copy'];
    ff('-f', 'concat', '-i', `${tmp}/list.txt`, '-i', `${tmp}/mix.wav`, ...video, '-c:a', 'aac', '-b:a', D?.audio ?? '192k', ...(D ? ['-ar', 48000, '-ac', 2] : []), '-shortest', '-movflags', '+faststart', file);
    if (D) {
      const secs = +probe(file, 'format=duration');
      if (secs < D.seconds[0] || secs > D.seconds[1]) throw new Error(`${file} lasts ${secs.toFixed(2)}s, outside ${D.seconds.join('-')}s`);
    }
    if (game) {
      const late = checkFile(file, info.lufs);
      for (const w of late) console.warn(`  ! ${id}: ${w}`);
      warn.push(...late); info.rendered = true;
    }
    writeFileSync(`${rev}/${flat(id)}.json`, JSON.stringify(info, null, 1));
    console.log(`${id}: ${file} (${info.lufs} LUFS)`);
    return info;
  } finally {
    await Promise.all(pages.map((pg) => pg.p.close().catch(() => {})));
    rmSync(tmp, { recursive: true, force: true });
  }
}

const viewOf = (spec, { cues, warn, review, ...tl }) => ({ ...tl, look: spec.look, stores: spec.badges === false ? null : stores(tl.w, tl.h, spec.stores), draft: spec.draft });

/** Renders a still: { w, h, html, css }, a themed ad from `ad()`, or frame `at` of a `video`. `h` may be omitted to fit the content. */
export async function renderStill(id, s, file) {
  await serve();
  if (s.video) {
    const { tl } = timeline(s.video);
    let t = s.at;
    if (Array.isArray(t)) { const sc = tl.scenes[t[0]], c = sc.take ? sc : sc.layers.find((l) => l.take); t = sc.t0 + Math.max(0, c.at ?? 0) + (timeOf(c.seg, frameOf(meta(c.take), t[1], 0, s.video.unit))?.t ?? 0); }
    s = { ...s, stage: viewOf(s.video, tl), t };
  }
  const o = s.stage ? await stage(id, { ...s.stage, w: s.w, h: s.h, draft: s.draft })
    : await open(s.w, s.h ?? 800, serveHtml(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/brand.css"><link rel="stylesheet" href="/k/compose/stage/parts.css"><link rel="stylesheet" href="/k/compose/stills.css"><style>html,body{width:${s.w}px;${s.h ? `height:${s.h}px` : ''}}${s.css ?? ''}</style>${s.html}`), id);
  try {
    const warn = [...(s.warn ?? []), ...(o.issues ?? [])];
    if (s.t !== undefined) await o.p.evaluate((t) => window.draw(t), s.t);
    if (!s.stage) warn.push(...await o.p.evaluate(async () => {
      await Promise.all([400, 500, 650, 800].map((w) => document.fonts.load(`${w} 40px Inter`)));
      await document.fonts.ready;
      const bad = [];
      await Promise.all([...document.images].map((i) => i.decode().catch(() => bad.push('missing image ' + i.src))));
      for (const f of document.querySelectorAll('.fit')) {
        const b = f.parentElement, cs = getComputedStyle(b);
        const W = b.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), H = b.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        f.style.zoom = Math.min(1, W / f.offsetWidth, H / f.offsetHeight);
      }
      for (const m of document.querySelectorAll('[data-fit]')) {
        const r = m.getBoundingClientRect();
        const over = [...m.children].reduce((a, c) => { const q = c.getBoundingClientRect(); return Math.max(a, r.top - q.top, q.bottom - r.bottom, q.right - r.right); }, 0);
        if (over > 1) bad.push(`content overflows by ${Math.round(over)}px`);
      }
      return bad;
    }));
    o.check();
    dir(dirname(file));
    await o.p.screenshot({ path: file, fullPage: !s.h });
    // Byte 25 of a PNG is its color type. 2 is RGB without alpha and 6 is RGB with it.
    const [type, fmt] = s.opaque ? [2, 'rgb24'] : s.alpha ? [6, 'rgba'] : [];
    if (type && readFileSync(file)[25] !== type) writeFileSync(file, ff('-i', file, '-pix_fmt', fmt, '-c:v', 'png', '-f', 'image2pipe', '-'));
    for (const w of warn) console.warn(`  ! ${id}: ${w}`);
    if (s.caption) writeFileSync(`${dir(`${WORK}/review`)}/${flat(id)}.json`, JSON.stringify({ id, file, name: basename(id), format: 'still', caption: s.caption, draft: !!s.draft, warn }, null, 1));
    console.log(`${id}: ${file}`);
    return warn;
  } finally { await o.p.close(); }
}

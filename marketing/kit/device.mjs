// Captures made outside the toolkit, such as simulator screenshots and screen recordings.
// They become ordinary takes and stills named device-<name>, so every layout can use them.
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { FPS, WORK, ff, json, probe } from './env.mjs';
import { fresh, saveMeta, sheet, stillFile } from './takes.mjs';

export const DEVICE = process.env.MARKETING_CAPTURES ? resolve(process.env.MARKETING_CAPTURES) : null;
/** Missing captures may be stood in for, and everything rendered is marked as a draft. */
export const DRAFT = process.env.MARKETING_DRAFT === '1';

/** Slugs of the games the app offers, from its catalog saved as catalog.json beside the captures. */
const saved = DEVICE && `${DEVICE}/catalog.json`;
export const OFFERED = saved && existsSync(saved) ? new Set(json(saved).games.map((g) => g.slug)) : null;
/** Whether the count in copy was given for this run. The app offers fewer games than the site. */
export const COUNTED = !!process.env.MARKETING_GAMES || !!OFFERED;
if (OFFERED && !process.env.MARKETING_GAMES) process.env.MARKETING_GAMES = String(OFFERED.size >= 20 ? Math.floor(OFFERED.size / 10) * 10 : OFFERED.size);

const IMAGES = ['.png', '.jpg', '.jpeg'], VIDEOS = ['.mov', '.mp4', '.m4v'];
/** Recordings are kept no wider than this. Screenshots keep their full size. */
const WIDEST = 1080;
const LONGEST = 120;
// Simulator recordings have a variable frame rate and stop on the last change, so hold that frame.
const STEADY = `fps=${FPS},tpad=stop_mode=clone:stop_duration=1`;

let files, cuts;
function list() {
  if (!DEVICE) return [];
  if (!existsSync(DEVICE) || !statSync(DEVICE).isDirectory()) throw new Error(`No captures folder at ${DEVICE}`);
  return (files ??= readdirSync(DEVICE));
}
function find(name, kinds) {
  const f = list().find((f) => kinds.includes(extname(f).toLowerCase()) && f.slice(0, -extname(f).length) === name);
  return f ? `${DEVICE}/${f}` : null;
}
export const image = (name) => find(name, IMAGES);
export const recording = (name) => find(name, VIDEOS);

/** Adjustments for one capture from cuts.json in the captures folder. */
export function cut(name) {
  const f = DEVICE && `${DEVICE}/cuts.json`;
  cuts ??= f && existsSync(f) ? json(f) : {};
  return cuts[name] ?? {};
}

const stamp = (file, more = '') => { const s = statSync(file); return `${file}|${s.size}|${s.mtimeMs}|${more}`; };

/** Frames where something starts moving after a pause, so silent recordings can carry sounds. */
function onsets(d, n) {
  const W = 48, H = 96, px = W * H;
  const raw = ff('-framerate', FPS, '-i', `${d}/%05d.jpg`, '-vf', `scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-');
  const out = [];
  let quiet = 99, last = -99;
  for (let f = 1; f < n && (f + 1) * px <= raw.length; f++) {
    let moved = 0;
    for (let i = f * px; i < (f + 1) * px; i++) if (Math.abs(raw[i] - raw[i - px]) > 12) moved++;
    if (moved < 6) { quiet++; continue; }
    if (quiet >= 6 && f - last >= 10) { out.push(f); last = f; }
    quiet = 0;
  }
  return out;
}

/** Imports a recording as a take at the toolkit's frame rate and returns the take's name. */
export function importRecording(name) {
  const file = recording(name), take = `device-${name}`, meta = `${WORK}/takes/${take}/meta.json`;
  const from = stamp(file);
  if (!existsSync(meta) || json(meta).source !== from) extract(file, take, from);
  // Marks and taps live in cuts.json, in seconds.
  const { marks = {}, taps = [] } = cut(name), f = (t) => Math.round(t * FPS);
  writeFileSync(meta, JSON.stringify({ ...json(meta), marks: Object.fromEntries(Object.entries(marks).map(([k, t]) => [k, f(t)])), taps: taps.map(([t, x, y]) => ({ f: f(t), x, y })) }));
  return take;
}
function extract(file, take, from) {
  console.log(`Importing ${file}`);
  const d = fresh(take);
  ff('-i', file, '-t', LONGEST, '-an', '-vf', `${STEADY},scale='min(${WIDEST},iw)':-2:flags=lanczos`, '-q:v', 2, '-start_number', 0, `${d}/%05d.jpg`);
  const frames = readdirSync(d).filter((f) => f.endsWith('.jpg')).length;
  if (!frames) throw new Error(`${file} has no frames`);
  const [w, h] = probe(`${d}/00000.jpg`, 'stream=width,height').split(',').map(Number);
  saveMeta(take, { frames, clip: { x: 0, y: 0, width: w, height: h }, dpr: 1, source: from, onsets: onsets(d, frames) });
  sheet(take);
}

/** Imports a screenshot, or the frame `at` seconds into a recording, and returns the still's name. */
export function importImage(name, at = 0) {
  const shot = image(name), file = shot ?? recording(name);
  const pick = shot ? [] : ['-vf', `${STEADY},trim=start_frame=${Math.round(at * FPS)}`];
  const still = `device-${name}${shot ? '' : `@${at}`}`, out = stillFile(still), tag = `${out}.source`;
  const from = stamp(file, pick.join(' '));
  if (existsSync(out) && existsSync(tag) && readFileSync(tag, 'utf8') === from) return still;
  rmSync(out, { force: true });
  ff('-i', file, ...pick, '-frames:v', 1, '-pix_fmt', 'rgb24', out);
  if (!existsSync(out)) throw new Error(`${file} has no frame at ${at}s`);
  writeFileSync(tag, from);
  return still;
}

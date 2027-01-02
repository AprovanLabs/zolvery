// Reads recorded takes and stills. While `discover()` runs, missing ones are stood in for,
// so the CLI can learn what a spec needs before recording anything.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { FPS, WORK, catalog, dir, ff, frameFile, json, probe } from '../kit/env.mjs';

let wanted = null, games;
const cache = new Map();
const memo = (k, f) => (cache.has(k) ? cache.get(k) : (cache.set(k, f()), cache.get(k)));

/** Runs a spec without needing its takes and returns the names it asked for. */
export function discover(fn) {
  cache.clear(); // takes may have been recorded again since the last pass
  const seen = (wanted = new Set());
  try { fn(); } catch (e) {
    // A stand-in can trip up a spec. Record what it asked for so far; the next pass finds the rest.
    if (![...seen].some((n) => !existsSync(`${WORK}/takes/${n}/meta.json`) && !existsSync(`${WORK}/stills/${n}.png`))) throw e;
  } finally { wanted = null; }
  return [...seen];
}

const any = (v) => new Proxy({}, { get: (_, k) => (typeof k === 'string' ? v : undefined) });
const stand = (id) => ({ id, slug: 'stand-in', frames: 600, fps: FPS, clip: { x: 0, y: 0, width: 460, height: 600 }, dpr: 2, marks: any(60), taps: [], drags: [], sounds: [], regions: any({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }), standIn: true });

function need(name, file) {
  wanted?.add(name);
  if (existsSync(`${WORK}/${file}`)) return true;
  if (wanted) return false;
  throw new Error(`${name} has not been recorded`);
}

export function meta(take) {
  const file = `takes/${take}/meta.json`;
  return need(take, file) ? memo(take, () => ({ id: take, regions: {}, drags: [], ...json(`${WORK}/${file}`) })) : stand(take);
}

export function nameOf(slug) {
  if (!games?.has(slug)) games = new Map(catalog().map((g) => [g.slug, g.manifest.name]));
  return games.get(slug) ?? slug;
}

/**
 * Resolves a moment in a take to a frame. `at` is a number, a mark with an optional offset
 * ("m2+10", "goal-0.5"), "end", or "40%". A negative number counts back from the end.
 * `unit` is how many frames one step of `at` is worth: 1 for frames, 30 for seconds.
 */
export function frameOf(m, at, dflt = 0, unit = 1) {
  if (at === undefined || at === null) return dflt;
  const last = m.frames - 1;
  const clamp = (f) => Math.max(0, Math.min(last, Math.round(f)));
  if (typeof at === 'number') return clamp(at < 0 ? m.frames + at * unit : at * unit);
  if (at.endsWith('%')) return clamp((parseFloat(at) / 100) * last);
  const [, key, off] = /^(.+?)([+-]\d*\.?\d+)?$/.exec(at);
  const base = key === 'end' ? last : key === 'start' ? 0 : m.marks[key];
  if (base === undefined) throw new Error(`${m.id} has no mark "${key}". Marks: ${Object.keys(m.marks).join(', ')}`);
  return clamp(base + (off ? +off * unit : 0));
}

/** A crop as [x, y, w, h]. 'grid' or ['grid', margin] uses a region saved with the take. */
export function cropOf(m, c) {
  if (!c || typeof c[0] === 'number') return c;
  const [key, e = 0.01] = [c].flat();
  const r = m.regions[key];
  if (!r) throw new Error(`${m.id} has no region "${key}". Regions: ${Object.keys(m.regions).join(', ')}`);
  const ey = (e * m.clip.width) / m.clip.height;
  const x = Math.max(0, r.x - e), y = Math.max(0, r.y - ey);
  return [x, y, Math.min(1, r.x + r.w + e) - x, Math.min(1, r.y + r.h + ey) - y];
}

function size(file) {
  return memo(file, () => {
    if (file.endsWith('.png')) { const b = readFileSync(`${WORK}/${file}`); if (b[1] === 0x50) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; }
    const [w, h] = probe(`${WORK}/${file}`, 'stream=width,height').split(',').map(Number);
    return { w, h };
  });
}

/** A recorded still: { file, w, h }. */
export function still(name) {
  const file = `stills/${name}.png`;
  return need(name, file) ? { file, ...size(file) } : { file, w: 800, h: 600 };
}
export function info(name) {
  const file = `stills/${name}.json`;
  return need(name, file) ? json(`${WORK}/${file}`) : { title: 'Title', description: 'Description' };
}

/** URL of an image under WORK, optionally cropped to [x, y, w, h]. */
function url(file, crop) {
  if (!crop || wanted) return `/w/${file}`;
  const out = `crops/${file.replace(/[/.]/g, '_')}_${crop.map((v) => +v.toFixed(4)).join('_')}.png`;
  if (!existsSync(`${WORK}/${out}`) || statSync(`${WORK}/${out}`).mtimeMs < statSync(`${WORK}/${file}`).mtimeMs) {
    dir(`${WORK}/crops`);
    ff('-i', `${WORK}/${file}`, '-vf', `crop=iw*${crop[2]}:ih*${crop[3]}:iw*${crop[0]}:ih*${crop[1]}`, `${WORK}/${out}`);
  }
  return `/w/${out}`;
}
/** URL of a recorded still, for use in HTML. */
export const pic = (name, crop) => url(still(name).file, crop);
/** URL of one frame of a take. */
export const frame = (take, at = 0, crop) => { const m = meta(take); return url(frameFile(take, frameOf(m, at)), cropOf(m, crop)); };

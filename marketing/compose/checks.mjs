// Automated checks of a single-game video: the footage before rendering, and the file after.
import { statSync } from 'node:fs';
import { END, FPS, WORK, ff, probe } from '../kit/env.mjs';
import { BODY } from '../kit/series.mjs';
import { meta } from './takes.mjs';

const N = 96, RATE = 10; // each sampled frame is N×N gray, RATE per second of footage
const cache = new Map();

/** Small gray copies of a take's frames, cropped. */
function sample(take, crop = [0, 0, 1, 1]) {
  const key = take + crop.join();
  if (!cache.has(key)) {
    const [x, y, w, h] = crop;
    const raw = ff('-framerate', FPS, '-i', `${WORK}/takes/${take}/%05d.jpg`, '-vf', `fps=${RATE}:round=up,crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},scale=${N}:${N}:flags=area,format=gray`, '-f', 'rawvideo', '-');
    const frames = Array.from({ length: Math.floor(raw.length / (N * N)) }, (_, i) => raw.subarray(i * N * N, (i + 1) * N * N));
    cache.set(key, frames);
  }
  return cache.get(key);
}

/** Share of pixels that differ clearly between two frames. */
const moved = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 14) n++; return n / a.length; };
const MOVING = 0.0006;

/** The box around everything that stands out from the background, as shares of the frame. */
function content(f) {
  const hist = new Uint32Array(256);
  for (const v of f) hist[v]++;
  const bg = hist.indexOf(Math.max(...hist));
  let x0 = N, y0 = N, x1 = -1, y1 = -1, n = 0;
  for (let i = 0; i < f.length; i++) if (Math.abs(f[i] - bg) > 18) {
    const x = i % N, y = (i / N) | 0; n++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { ink: n / f.length, w: x1 < 0 ? 0 : (x1 - x0 + 1) / N, h: y1 < 0 ? 0 : (y1 - y0 + 1) / N };
}

/** Problems in the footage a timeline uses. */
export function checkFootage(tl) {
  const warn = [];
  for (const take of new Set(tl.shots.map((s) => s.take))) for (const w of meta(take).seen ?? []) warn.push(`${take.split('.')[1]}: ${w}`);
  for (const s of tl.shots) {
    if (s.think) continue;
    // A scene of several devices moves when any of them or the camera does.
    // On a whole screen, judge the part of it below the app's header.
    const { scene, area } = meta(s.take), crop = s.crop ?? (area && [area.x, area.y, area.w, area.h]);
    const tracks = (scene ? scene.devices.map((d) => d.take) : [s.take]).map((t) => sample(t, crop));
    const at = (f) => tracks.map((frames) => frames[Math.min(frames.length - 1, Math.round(f / (FPS / RATE)))]);
    const pans = scene ? [...scene.cam, ...scene.moves.filter((m) => !m.pulse)].filter((k) => k.over > 0) : [];
    // Walk the part in finished time.
    const step = 1 / RATE, seq = [], when = [];
    for (const [a, b, sp] of s.seg) for (let f = a; f < b; f += step * FPS * sp) { seq.push(at(f)); when.push(f); }
    seq.push(at(s.seg.at(-1)[1])); when.push(s.seg.at(-1)[1]);
    const looks = [seq[0], seq[seq.length >> 1], seq.at(-1)].map((l) => content(l[0]));
    if (looks.some((l) => l.ink < 0.004)) { warn.push(`part ${s.part} shows a blank frame`); continue; }
    if (looks.every((l) => Math.max(l.w, l.h) < 0.6 || Math.min(l.w, l.h) < 0.35)) warn.push(`part ${s.part} has wide empty margins; crop closer`);
    let still = 0, longest = 0, first = null, total = 0;
    for (let i = 1; i < seq.length; i++) {
      if (seq[i].some((x, k) => moved(seq[i - 1][k], x) > MOVING) || pans.some((k) => when[i] > k.f && when[i - 1] < k.f + k.over)) { total++; first ??= (i - 1) * step; still = 0; } else longest = Math.max(longest, (still += step));
    }
    if (!total) warn.push(`part ${s.part} never moves`);
    else {
      if (s.part === 0 && first > 1) warn.push(`nothing moves for the first ${first.toFixed(1)}s`);
      // A play-along answer may rest on its result.
      else if (longest > 2.4 && tl.format !== 'playalong') warn.push(`part ${s.part} holds still for ${longest.toFixed(1)}s`);
    }
    const [cx, cy, cw, ch] = s.crop ?? [0, 0, 1, 1];
    if (s.taps.some((p) => p.x < cx || p.x > cx + cw || p.y < cy || p.y > cy + ch)) warn.push(`part ${s.part} has a tap outside the frame`);
  }
  return warn;
}

/** Problems in a finished file. */
export function checkFile(file, lufs) {
  const warn = [];
  const [w, h] = probe(file, 'stream=width,height').split('\n')[0].split(',').map(Number);
  if (w !== 1080 || h !== 1920) warn.push(`file is ${w}x${h}`);
  const secs = +probe(file, 'format=duration');
  if (Math.abs(secs - (BODY + END)) > 0.1) warn.push(`file lasts ${secs.toFixed(2)}s`);
  if (!probe(file, 'stream=codec_type').includes('audio')) warn.push('file has no sound');
  if (!(Math.abs(lufs + 16) <= 1)) warn.push(`loudness is ${lufs} LUFS`);
  if (statSync(file).size > 8e6) warn.push(`file is ${(statSync(file).size / 1e6).toFixed(1)} MB, over 8 MB`);
  const grab = (t) => ff('-ss', t, '-i', file, '-frames:v', 1, '-vf', `scale=${N}:${N * 2},format=gray`, '-f', 'rawvideo', '-');
  const a = grab(0), z = grab(BODY + END - 0.1);
  if (content(a).ink < 0.02) warn.push('first frame is nearly empty');
  if (content(z).ink < 0.01 || moved(a, z) < 0.02) warn.push('end card is missing');
  return warn;
}

// Mixes the games' own tabletop sounds over the music and masters to -16 LUFS.
// Gain and pitch follow apps/web/src/app/sounds/mixer.ts.
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { REPO, WORK, ff, json } from '../kit/env.mjs';
import { SR, decode, encode, rng } from './dsp.mjs';

const DIR = `${REPO}/apps/web/src/app/sounds`;
const INDEX = {};
for (const [pack, clips] of Object.entries(json(`${DIR}/packs.json`)))
  for (const [name, e] of Object.entries(clips)) INDEX[name] = { pack, takes: e.c, tuned: !!e.t };

const packs = {};
function pack(name) {
  if (packs[name]) return packs[name];
  const x = decode(`${DIR}/${name}.mp3`);
  let best = 0, at = -1;
  for (let i = 0; i < SR * 0.2; i++) if (Math.abs(x[i]) > best) { best = Math.abs(x[i]); at = i; }
  return (packs[name] = { x, shift: best > 0.2 ? at / SR - 0.105 : 0 });
}

// Only physical sounds. Melodic stingers become knocks and runs of wood taps. [name, delay s, pitch, force scale]
const run = (name, n, gap = 0.09, up = 3) => Array.from({ length: n }, (_, i) => [name, i * gap, i * up, 0.8 + i * 0.07]);
const SWAP = {
  good: run('tok', 2, 0.1, 4), collect: [['tok', 0, 3, 0.8]], bonus: run('tok', 2), score: [['clack', 0, 0, 1], ['knockHeavy', 0.08, 0, 0.9]],
  win: run('tok', 3, 0.09, 3).concat([['clack', 0.3, 0, 1]]), end: [['knock', 0, 0, 0.9]], draw: [['knock', 0, 0, 0.8]],
  lose: [['thud', 0, 0, 0.8]], bad: [['thud', 0, 0, 0.7]], nope: [['knockHeavy', 0, -2, 0.6]], oops: [['bump', 0, 0, 0.8]], turn: [], jump: [['knockLight', 0, 2, 0.7]],
  reveal: run('knockLight', 3, 0.07, 2), powerUp: run('tok', 3, 0.07), powerDown: [['thud', 0, 0, 0.7]], alert: run('knock', 2, 0.12, 0),
  boing: [['bounce', 0, 0, 0.8]], twang: [['snap', 0, 0, 0.8]], go: [['clack', 0, 0, 0.8]],
};
const DROP = new Set(['whistle', 'toot', 'cheer', 'rise', 'fall', 'glide', 'gong', 'drumroll']);
const SOFT = { scribble: 0.7, throw: 0.6, whoosh: 0.6, swish: 0.6, splash: 0.7, roll: 0.6, card: 0.9, slideLong: 0.7, skid: 0.6 };

export function physical(c) {
  const e = INDEX[c.name];
  if (DROP.has(c.name) || !e || e.pack === 'loops') return [];
  const swap = SWAP[c.name] ?? (e.tuned || e.pack === 'chimes' ? [['knockLight', 0, 0, 0.7]] : null);
  if (!swap) return [c];
  return swap.map(([name, dt, pitch, g]) => ({ name, t: c.t + dt, pitch, force: Math.min(1, c.force * g) }));
}

function effects(cues, n, level) {
  const r = rng(11), L = new Float32Array(n), R = new Float32Array(n);
  const last = {}, used = {};
  let recent = [];
  for (const c of cues.flatMap((c) => physical({ force: 0.7, ...c })).sort((a, b) => a.t - b.t)) {
    const key = c.material && INDEX[`${c.name}.${c.material}`] ? `${c.name}.${c.material}` : c.name;
    const e = INDEX[key];
    if (!(c.force > 0) || c.t < 0 || c.t >= n / SR) continue;
    if (last[key] !== undefined && c.t - last[key] < 0.05) continue;
    recent = recent.filter((t) => t > c.t - 1);
    if (recent.length >= 16) continue;
    recent.push(c.t); last[key] = c.t;
    const p = pack(e.pack);
    const [from, len] = e.takes[(used[key] = ((used[key] ?? Math.floor(r() * 9)) + 1) % e.takes.length)];
    const rate = 2 ** (((c.pitch ?? 0) + (r() - 0.5) * 0.7) / 12);
    const gain = (0.15 + 0.85 * c.force ** 1.4) * (SOFT[c.name] ?? 1) * level;
    const cutoff = c.force >= 0.95 ? 0 : 900 * 2 ** (c.force * 4);
    const lp = cutoff && cutoff < SR / 2 ? 1 - Math.exp((-2 * Math.PI * cutoff) / SR) : 1;
    const pan = (r() - 0.5) * 0.3;
    const s0 = Math.max(0, (from + p.shift) * SR), i0 = Math.round(c.t * SR), count = (len * SR) / rate;
    let y = 0;
    for (let i = 0; i < count && i0 + i < n; i++) {
      const q = s0 + i * rate, j = q | 0;
      if (j + 1 >= p.x.length) break;
      y += lp * (p.x[j] + (p.x[j + 1] - p.x[j]) * (q - j) - y);
      const v = y * gain * Math.min(1, (count - i) / 150);
      L[i0 + i] += v * (1 - pan); R[i0 + i] += v * (1 + pan);
    }
  }
  return [L, R];
}

/** Integrated loudness of a file in LUFS. */
export function lufs(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const m = [...r.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)];
  return m.length ? +m.at(-1)[1] : -70;
}

const rms = (x) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length)); };

/** Spoken lines on one track, each brought to the same level, and how far the music dips under them (0-1). */
function speech(lines, n, level) {
  const V = new Float32Array(n), on = new Float32Array(n);
  for (const c of lines) {
    const x = decode(isAbsolute(c.voice) ? c.voice : `${WORK}/${c.voice}`);
    // Level by the louder half, so pauses don't count.
    const blocks = [];
    for (let i = 0; i + 2205 <= x.length; i += 2205) blocks.push(rms(x.subarray(i, i + 2205)));
    blocks.sort((a, b) => b - a);
    const loud = blocks.slice(0, Math.max(1, blocks.length >> 1));
    const g = (level * (c.gain ?? 1)) / Math.max(1e-3, loud.reduce((a, b) => a + b, 0) / Math.max(1, loud.length));
    const i0 = Math.round(c.t * SR), edge = SR * 0.01, s0 = Math.max(0, -i0, Math.round((c.skip ?? 0) * SR));
    for (let i = s0; i < x.length && i0 + i < n; i++) V[i0 + i] += x[i] * g * Math.min(1, (i - s0) / edge, (x.length - i) / edge);
    // The dip starts just before the line and holds briefly after it.
    on.fill(1, Math.max(0, i0 + s0 - Math.round(0.12 * SR)), Math.max(0, Math.min(n, i0 + x.length + Math.round(0.15 * SR))));
  }
  const down = 1 - Math.exp(-1 / (0.06 * SR)), up = 1 - Math.exp(-1 / (0.35 * SR));
  let e = 0;
  for (let i = 0; i < n; i++) { e += (on[i] - e) * (on[i] > e ? down : up); on[i] = e; }
  return { V, on };
}

/**
 * cues: [{ t, name, force, pitch, material }], or { t, voice: file, gain } for a spoken line.
 * `voice` sets the level of speech and `duck` how much music stays under it. Returns the loudness reached.
 */
export function mix(all, dur, musicFile, out, { fx = 0.9, music = 0.5, voice = 0.16, duck = 0.4 } = {}) {
  const n = Math.ceil(dur * SR);
  const cues = all.filter((c) => !c.voice), lines = all.filter((c) => c.voice);
  const [L, R] = effects(cues, n, fx);
  const said = lines.length ? speech(lines, n, voice) : null;
  const m = decode(musicFile, 2);
  const lim = (x) => { const a = Math.abs(x); return a <= 0.6 ? x : Math.sign(x) * (0.6 + 0.4 * Math.tanh((a - 0.6) / 0.4)); };
  let env = 0;
  for (let i = 0; i < n; i++) {
    const l = lim(L[i]), r = lim(R[i]);
    // The music dips a little under each effect.
    env = Math.max(Math.abs(l), Math.abs(r), env * 0.9998);
    let g = music * (1 - 0.3 * Math.min(1, env * 2)), v = 0, f = 1;
    const fade = Math.min(1, (n - i) / (SR * 0.5));
    if (said) { g *= 1 - (1 - duck) * said.on[i]; f = 1 - 0.4 * said.on[i]; v = said.V[i]; }
    L[i] = ((m[2 * i] ?? 0) * g + l * f + v) * fade; R[i] = ((m[2 * i + 1] ?? 0) * g + r * f + v) * fade;
  }
  const pre = out + '.pre.wav';
  encode(L, R, pre);
  // One gain for -16 LUFS, then a limiter for peaks.
  let g = -16 - lufs(pre), got;
  for (let k = 0; k < 3; k++) {
    ff('-i', pre, '-af', `volume=${g.toFixed(2)}dB,alimiter=limit=0.84:attack=2:release=60:level=disabled`, '-ar', 48000, out);
    got = lufs(out);
    if (Math.abs(got + 16) < 0.3) break;
    g += -16 - got;
  }
  rmSync(pre);
  return got;
}

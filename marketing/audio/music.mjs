// The music engine: a sampler that plays written tracks (tracks.mjs) or composes a piece
// from a style (styles.mjs), where a seed picks the key, chords, and tune.
// Every cut lands its closing chord after the requested number of beats.
import { existsSync, renameSync } from 'node:fs';
import { END, WORK, dir } from '../kit/env.mjs';
import { SR, load, encode, rng, midi, hz, mag, reverb } from './dsp.mjs';
import { Q, near, voice as voicing } from './theory.mjs';
import { ensureSamples, samplesOf } from './samples.mjs';
import { STYLES } from './styles.mjs';
import { TRACKS } from './tracks.mjs';

export const MUSIC = [...Object.keys(TRACKS), ...Object.keys(STYLES)];
let wanted = null;
const bank = {};
const SUSTAIN = new Set(['recorder', 'fluteLong', 'clarLong', 'pad']);
const FIXED = new Set(['bass', 'vln', 'cello', 'pad']);

function inst(name) {
  if (bank[name]) return bank[name];
  if (wanted) { wanted.add(name); return [{ x: new Float32Array(4), note: 60, g: 0 }]; }
  return (bank[name] = samplesOf(name).map(({ file, out }) => {
    let x = load(out), pk = 0;
    for (const v of x) pk = Math.max(pk, Math.abs(v));
    const on = Math.max(0, x.findIndex((v) => Math.abs(v) > pk * 0.04) - 60);
    x = x.slice(on);
    let e = 0;
    const n = Math.min(x.length, (SR * (SUSTAIN.has(name) ? 0.8 : 0.25)) | 0);
    for (let i = 0; i < n; i++) e += x[i] * x[i];
    const m = /(?:^|_)([A-G]#?\d)(?:_|\.)/.exec(file);
    let note = m ? midi(m[1]) + 12 : 0; // Versilian labels middle C as C3
    if (m && !FIXED.has(name)) {
      let best = 0, bo = 0;
      for (let c = -50; c <= 50; c += 5) {
        const v = mag(x, hz(note + c / 100), 1500, 16000);
        if (v > best) { best = v; bo = c; }
      }
      note += bo / 100;
    }
    const g = m ? Math.min((SUSTAIN.has(name) ? 0.075 : 0.12) / Math.sqrt(e / n), 1.2 / pk) : 0.8 / pk;
    return { x, note, g };
  }));
}

function song(bpm, beats, rand, swing = 0) {
  const spb = 60 / bpm, len = Math.ceil((beats * spb + 3.5) * SR);
  const L = new Float32Array(len), R = new Float32Array(len);
  const at = (b) => {
    const f = b - Math.floor(b);
    const w = f < 0.5 ? (f / 0.5) * (0.5 + swing) : 0.5 + swing + ((f - 0.5) / 0.5) * (0.5 - swing);
    return (Math.floor(b) + w) * spb;
  };
  const play = (s, t, rate, gain, pan, dur, rel = 0.12, att = 0) => {
    const i0 = Math.max(0, Math.round(t * SR));
    const hold = dur ? dur * SR : 1e9, rl = rel * SR, at_ = att * SR;
    const gl = gain * s.g * Math.cos(((pan + 1) * Math.PI) / 4), gr = gain * s.g * Math.sin(((pan + 1) * Math.PI) / 4);
    const max = Math.min((s.x.length - 2) / rate, hold + rl, len - i0);
    for (let i = 0; i < max; i++) {
      const p = i * rate, k = p | 0, v0 = s.x[k] + (s.x[k + 1] - s.x[k]) * (p - k);
      let a = i > hold ? 1 - (i - hold) / rl : 1;
      if (i < at_) a *= i / at_;
      if (max - i < 400) a *= (max - i) / 400;
      L[i0 + i] += v0 * a * gl; R[i0 + i] += v0 * a * gr;
    }
  };
  const note = (name, b, n, vel, o = {}) => {
    if (typeof n === 'string') n = midi(n);
    const set = inst(name);
    let s = set[0];
    for (const c of set) if (Math.abs(c.note - n) < Math.abs(s.note - n) - 0.3) s = c;
    const t = at(b) + (o.dt ?? 0) + (rand() - 0.5) * 0.012 + 0.01;
    const sus = SUSTAIN.has(name);
    const dur = o.dur ? o.dur * spb : sus ? 1.6 : 0;
    play(s, t, 2 ** ((n - s.note) / 12), vel * (0.9 + rand() * 0.2), o.pan ?? 0, dur, o.rel ?? (sus ? 0.15 : 0.12), o.att ?? (sus ? 0.03 : 0));
  };
  const hit = (name, b, vel, pan = 0) => {
    const set = inst(name);
    play(set[(rand() * set.length) | 0], at(b) + (rand() - 0.5) * 0.01 + 0.01, 1, vel * (0.85 + rand() * 0.3), pan);
  };
  /** "E5:1 -:0.5 G5:.5" */
  const line = (name, b, str, vel, o = {}) => {
    for (const tok of str.trim().split(/\s+/)) {
      const [n, d = '0.5'] = tok.split(':');
      if (n !== '-') note(name, b, midi(n) + (o.tr ?? 0), vel * (b % 1 === 0 ? 1.05 : 0.92), { ...o, dur: o.ring ? 0 : +d + (o.hold ?? 0) });
      b += +d;
    }
    return b;
  };
  const chord = (name, b, ns, vel, o = {}) => ns.forEach((n, i) => note(name, b, n, vel, { ...o, dt: i * (o.spread ?? 0.012) }));
  return { L, R, note, hit, line, chord, spb };
}

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], mixo: [0, 2, 4, 5, 7, 9, 10], penta: [0, 2, 4, 7, 9], mpenta: [0, 3, 5, 7, 10] };

/** "0 9m 5 7:7" is semitones above the key plus a chord quality. */
const parse = (key, c) => { const [, r, q] = /^(\d+):?(.*)$/.exec(c); return { pc: (key + +r) % 12, iv: Q[q] }; };
const voice = (c, lo, k = 4) => voicing(c, lo, k).slice(0, Math.max(k, 1));

export const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const pick = (r, a) => a[Math.floor(r() * a.length)];

/** The tempo nearest `bpm` that fits whole bars into `seconds`, or whole beats when no such tempo is close. */
function wholeBars(bpm, seconds, meter) {
  const snap = (n) => (Math.max(1, Math.round((bpm * seconds) / 60 / n)) * n * 60) / seconds;
  const b = snap(meter);
  return Math.abs(b - bpm) <= 5 ? b : snap(1);
}

/**
 * Resolves a music choice: the name of a written track in tracks.mjs, or a style in styles.mjs
 * (a name, or { style, seed, bpm, key }) that the composer varies by seed.
 * `{ style, seconds }` picks a tempo at which that many seconds hold whole bars or beats.
 */
export function plan(music, slug = 'demo') {
  if (TRACKS[music]) { const T = TRACKS[music]; return { track: music, bpm: T.bpm, meter: 4, title: T.title, length: T.prog.length * 4 }; }
  const m = typeof music === 'string' ? { style: music } : music;
  const S = STYLES[m.style];
  if (!S) throw new Error(`unknown music ${m.style}. Try ${[...Object.keys(TRACKS), ...Object.keys(STYLES)].join(', ')}`);
  const seed = hash(m.seed ?? slug);
  const r = rng(seed); r(); r();
  let bpm = m.bpm ?? Math.round(S.bpm[0] + r() * (S.bpm[1] - S.bpm[0]));
  if (m.seconds) bpm = wholeBars(bpm, m.seconds, S.meter ?? 4);
  const key = m.key !== undefined ? (typeof m.key === 'string' ? midi(m.key + '4') % 12 : m.key) : pick(r, S.keys ?? [0, 2, 3, 5, 7, 9, 10]);
  const prog = pick(r, S.progs).split(' ');
  return { style: m.style, seed, bpm, key, prog, meter: S.meter ?? 4, title: S.title, about: S.about, length: 8 * (S.meter ?? 4) };
}

/** Writes a tune: a two-bar motif, repeated over the chords and answered. */
function tune(S, P, chords, r) {
  const scale = SCALES[S.scale ?? 'major'];
  const lo = S.range ?? 67, hi = lo + 17;
  const ladder = [];
  for (let n = lo - 3; n <= hi + 3; n++) if (scale.includes((((n - P.key) % 12) + 12) % 12)) ladder.push(n);
  const isTone = (n, c) => c.iv.some((i) => (c.pc + i) % 12 === n % 12);
  const snap = (i, c) => {
    i = Math.max(0, Math.min(ladder.length - 1, i));
    for (const d of [0, 1, -1, 2, -2]) if (ladder[i + d] !== undefined && isTone(ladder[i + d], c)) return i + d;
    return i;
  };
  const motif = () => ({
    a: pick(r, S.rhythms), b: pick(r, S.rhythms),
    steps: Array.from({ length: 16 }, () => pick(r, [-2, -1, -1, -1, 0, 1, 1, 1, 2, 3, -3])),
    start: 3 + Math.floor(r() * 4),
  });
  const A = motif(), B = motif();
  const form = [A, A, B, A];
  const bars = [];
  for (let k = 0; k < chords.length; k++) {
    const M = form[Math.floor(k / 2) % 4], c = chords[k], second = k % 2;
    const last = k === chords.length - 1;
    const rh = (last ? S.cadence : second ? (k % 4 === 3 ? S.rest : M.b) : M.a).split(' ');
    let i = snap(M.start + (second ? -1 : 0) + (k % 4 >= 2 ? 1 : 0), c), t = 0, j = second ? 6 : 0;
    const out = [];
    rh.forEach((tok, q) => {
      const rest = tok.startsWith('-'), d = +tok.replace('-', '');
      if (!rest) {
        if (q > 0) i += M.steps[j++ % 16];
        if (i < 1) i += 3; if (i > ladder.length - 2) i -= 3;
        if (t % 1 === 0 && (t % 2 === 0 || d >= 1 || q === 0)) i = snap(i, c);
        if (last && q === rh.length - 1) i = snap(i, c);
        out.push({ t, d, n: ladder[i] });
      }
      t += d;
    });
    bars.push(out);
  }
  return bars;
}

function perform(P, beats) {
  const T = TRACKS[P.track], N = T.prog.length;
  const s = song(T.bpm, beats, rng(T.seed ?? 7), T.swing);
  const fade = T.cut === 'fade';
  const bars = fade ? Math.ceil(beats / 4) : Math.floor(beats / 4);
  // For short cuts, finish on the cadence bars so the ending resolves.
  const pickBar = (k) => (bars >= N || k < bars - 2 || (!fade && bars < 4) ? k % N : (N - (bars - k)) % N);
  const partial = beats > bars * 4;
  for (let k = 0; k < bars; k++) {
    const i = pickBar(k);
    T.bar(s, k * 4, T.prog[i], i, k + 1 < bars || partial ? T.prog[pickBar(k + 1)] : T.home);
  }
  if (fade && beats % 4) {
    const cut = Math.round(beats * s.spb * SR);
    for (let i = cut; i < s.L.length; i++) { const g = Math.max(0, 1 - (i - cut) / (SR * 0.03)); s.L[i] *= g; s.R[i] *= g; }
  } else if (partial) {
    const t = song(T.bpm, 4, rng(9), T.swing);
    T.bar(t, 0, T.prog[N - 1], N - 1, T.home);
    const i0 = Math.round(bars * 4 * s.spb * SR), n = Math.round((beats - bars * 4) * s.spb * SR);
    for (let i = 0; i < n + 2000; i++) { const a = i < n ? 1 : 1 - (i - n) / 2000; s.L[i0 + i] += t.L[i] * a; s.R[i0 + i] += t.R[i] * a; }
  }
  T.end(s, beats);
  return { s, wet: T.wet };
}

function compose(P, beats) {
  const S = STYLES[P.style], meter = P.meter, r = rng(P.seed ^ 0x9e3779b9);
  const s = song(P.bpm, beats, r, S.swing ?? 0);
  const bars = Math.ceil(beats / meter);
  const home = parse(P.key, S.home ?? '0');
  const seq = Array.from({ length: bars }, (_, k) => (k === bars - 1 && bars > 1 ? S.lead_in ?? '7:7' : P.prog[k % P.prog.length]));
  const chords = seq.map((c) => parse(P.key, c));
  const mel = tune(S, P, chords, r);
  const lead = S.lead;
  for (let k = 0; k < bars; k++) {
    const b = k * meter, c = chords[k], next = chords[k + 1] ?? home;
    const room = Math.min(meter, beats - b);
    const ok = (t) => t < room;
    const ctx = {
      k, c, b, r, meter, full: k >= 2,
      root: (lo = 36) => near(c.pc, lo), next: (lo = 36) => near(next.pc, lo),
      v: (lo, n) => voice(c, lo, n),
      note: (i, t, n, vel, o) => ok(t) && s.note(i, b + t, n, vel, o),
      chord: (i, t, ns, vel, o) => ok(t) && s.chord(i, b + t, ns, vel, o),
      hit: (i, t, vel, pan) => ok(t) && s.hit(i, b + t, vel, pan),
      /** "x..x..x." over eighths, or sixteenths when 16 long. */
      pat: (i, p, vel, pan = 0) => [...p].forEach((ch, j) => { if (ch !== '.') ctx.hit(i, (j * meter) / p.length, vel * (ch === 'X' ? 1.3 : ch === 'o' ? 0.55 : 1), pan); }),
      arp: (i, order, lo, vel, o = {}) => { const v = voice(c, lo, 5); order.forEach((q, j) => { if (q >= 0) ctx.note(i, (j * meter) / order.length, v[q], vel * (j % 2 ? 0.8 : 1), o); }); },
      mel: (i, vel, o = {}) => mel[k].forEach(({ t, d, n }) => ctx.note(i, t, n + (o.tr ?? 0), vel * (t % 1 === 0 ? 1.05 : 0.92), { pan: 0.1, ...o, dur: o.ring ? 0 : d * (o.gate ?? 0.9) })),
    };
    S.bar(ctx);
    const alt = S.alt && k >= 4 && k % 8 >= 4 ? S.alt : lead;
    ctx.mel(alt[0], alt[1], alt[2] ?? {});
    if (S.double && k >= 2) ctx.mel(S.double[0], S.double[1], S.double[2] ?? {});
  }
  // Closing chord.
  const end = { root: (lo = 36) => near(home.pc, lo), v: (lo, n) => voice(home, lo, n), top: near(home.pc, S.range ?? 67) };
  s.note('bass', beats, end.root(), 1.0);
  s.chord(S.comp, beats, end.v(55, 4), 0.45, { spread: 0.03, dur: 3, rel: 0.5 });
  s.note(lead[0], beats, end.top + (lead[2]?.tr ?? 0), lead[1], { dur: 2.5, rel: 0.4 });
  s.hit(S.kick ?? 'kick', beats, 0.5);
  if (S.end) S.end(s, beats, end);
  return { s, wet: S.wet ?? 0.15 };
}

/** Renders `beats` beats of music followed by a closing chord. */
export async function render(P, beats, out) {
  const play = P.track ? perform : compose;
  // A silent pass finds which instruments to fetch.
  const need = (wanted = new Set());
  try { play(P, beats); } finally { wanted = null; }
  await ensureSamples(need);
  const { s, wet } = play(P, beats);
  reverb(s.L, s.R, wet, 0.78, 0.4);
  const n = Math.round((beats * s.spb + END) * SR);
  let pk = 0;
  for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(s.L[i]), Math.abs(s.R[i]));
  const L = s.L.slice(0, n), R = s.R.slice(0, n);
  for (let i = 0; i < n; i++) { const a = (0.8 / pk) * Math.min(1, (n - i) / (SR * 0.8)); L[i] *= a; R[i] *= a; }
  encode(L, R, out, 'highpass=f=35,acompressor=threshold=-18dB:ratio=2:attack=20:release=200,loudnorm=I=-16:TP=-1.5:LRA=9');
  return out;
}

/** The same cut, cached in the work directory. */
export async function cached(P, beats) {
  const file = `${dir(`${WORK}/music`)}/${P.track ?? `${P.style}-${P.seed}-${P.bpm}-${P.key}`}-${beats}.wav`;
  if (!existsSync(file)) { await render(P, beats, file + '.part.wav'); renameSync(file + '.part.wav', file); }
  return file;
}

// Small offline audio helpers shared by the music and the effects mix.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
export const SR = 44100;
export const f32 = (b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
export const decode = (file, ch = 1) => f32(execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', String(ch), '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }));
export const load = (file) => f32(readFileSync(file));
export function encode(L, R, file, filter) {
  const b = new Float32Array(L.length * 2);
  for (let i = 0; i < L.length; i++) { b[2 * i] = L[i]; b[2 * i + 1] = R[i]; }
  const tmp = file + '.raw';
  writeFileSync(tmp, Buffer.from(b.buffer));
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', tmp, ...(filter ? ['-af', filter] : []), '-ar', String(SR), ...(file.endsWith('.mp3') ? ['-b:a', '256k'] : []), file]);
  rmSync(tmp);
}
export function rng(seed = 1) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
export const midi = (n) => { const m = /^([A-G])(#|b)?(-?\d)$/.exec(n); return 12 * (+m[3] + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); };
export const hz = (m) => 440 * 2 ** ((m - 69) / 12);
export function mag(x, f, from, n) {
  const w = (2 * Math.PI * f) / SR; let re = 0, im = 0;
  for (let i = 0; i < n && from + i < x.length; i++) { const v = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)); re += v * Math.cos(w * i); im += v * Math.sin(w * i); }
  return Math.hypot(re, im) / n;
}
/** Freeverb-style room. */
export function reverb(L, R, wet = 0.18, size = 0.8, damp = 0.35) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], aps = [556, 441, 341, 225];
  const run = (inp, spread) => {
    const out = new Float32Array(inp.length);
    for (const c of combs) {
      const buf = new Float32Array(c + spread); let k = 0, lp = 0;
      for (let i = 0; i < inp.length; i++) { const y = buf[k]; lp = y * (1 - damp) + lp * damp; buf[k] = inp[i] * 0.03 + lp * size; out[i] += y; if (++k === buf.length) k = 0; }
    }
    for (const a of aps) {
      const buf = new Float32Array(a + spread); let k = 0;
      for (let i = 0; i < inp.length; i++) { const b = buf[k]; const x = out[i]; out[i] = b - x; buf[k] = x + b * 0.5; if (++k === buf.length) k = 0; }
    }
    return out;
  };
  const mono = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) mono[i] = (L[i] + R[i]) * 0.5;
  const l = run(mono, 0), r = run(mono, 23);
  for (let i = 0; i < L.length; i++) { L[i] += l[i] * wet * 3; R[i] += r[i] * wet * 3; }
}

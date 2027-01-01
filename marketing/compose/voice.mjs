// Places the spoken commands of a voice take (voice/take.ts) on a timeline.
// compose/stage/voice.js draws them and audio/mix.mjs plays them.
import { writeFileSync } from 'node:fs';
import { FPS, KIT, json } from '../kit/env.mjs';
import { frameOf, meta } from './takes.mjs';

export const ICONS = json(`${KIT}/voice/icons.json`);
/** How long an answer stays up, in seconds. */
const STAY = { go: 1.5, miss: 1.8, cancel: 1.3, ask: 6, other: 1.4 };

const cue = (t, name, force, pitch = 0) => ({ t, name, force, pitch });

/**
 * The commands in a resolved clip, in seconds from its start, and their sounds.
 * `when(f)` maps a frame to seconds or null. A line that began before the clip starts mid-word.
 */
export function voiced(c, when) {
  const log = meta(c.take).voice;
  if (!log?.length || c.hold) return null;
  const [a0, , sp0] = c.seg[0], z = c.seg.at(-1)[1];
  const len = c.seg.reduce((x, [a, b, sp]) => x + (b - a) / sp, 0) / FPS;
  const at = (f) => {
    const t = when(f);
    if (t !== null) return t;
    if (f < a0) return (f - a0) / FPS / sp0;
    if (f >= z) return len + (f - z) / FPS;
    return when(c.seg.find(([a]) => a > f)?.[0] ?? a0) ?? 0; // inside a skipped stretch
  };
  const events = [], cues = [];
  const speak = (u) => { const t = at(u.f); if (t + u.dur > 0) cues.push({ t, voice: u.audio, gain: c.voiceGain ?? 1, ...(t < 0 ? { skip: -t } : {}) }); return { t, dur: u.dur, heard: u.heard, words: u.words, level: u.level }; };
  for (const [i, e] of log.entries()) {
    const next = log[i + 1];
    const stay = e.cut?.kind === 'cancel' ? STAY.cancel : STAY[e.status] ?? STAY.other;
    let until = at(e.end) + (c.stay ?? stay);
    if (next) until = next.answers === e.k ? at(next.at) : Math.min(until, at(next.f));
    if (until <= 0 || e.f >= z) continue;
    const v = { k: e.k, ...speak(e), at: at(e.at), end: at(e.end), until, span: e.span, status: e.status, label: e.label, done: e.done, icon: e.icon, spots: e.spots,
      options: e.options.map((o) => ({ label: o.label, spots: o.spots })), answers: e.answers };
    if (e.cut) v.cut = { kind: e.cut.kind, ...speak(e.cut), at: at(e.cut.at) };
    events.push(v);
    if (c.quiet) continue;
    if (e.status === 'go') cues.push(cue(v.at, 'knockLight', 0.55, 3), cue(v.at + 0.07, 'knockLight', 0.4, 7));
    if (e.status === 'ask') e.options.forEach((_, j) => cues.push(cue(v.at + 0.08 + j * 0.09, 'knockLight', 0.5, j * 3)));
    if (e.status === 'miss') cues.push(cue(v.at, 'thud', 0.5));
    if (v.cut?.kind === 'cancel') cues.push(cue(v.cut.at, 'knock', 0.5, -3));
  }
  return { events, cues };
}

/**
 * A scene that lasts as long as its footage. `from` and `to` are marks such as 's1-10' or 'm2+30'.
 * `quick` speeds up what follows each move, leaving speech and countdowns at their own pace.
 */
export function spoken(take, head, o = {}) {
  const { quick, keep = 0.9, ...rest } = o;
  const m = meta(take);
  if (!quick || rest.seg) return { take, head, ...rest };
  const a = frameOf(m, rest.from, 0), b = frameOf(m, rest.to, m.frames - 1), seg = [];
  let f = a;
  for (const [i, e] of (m.voice ?? []).entries()) {
    const s = Math.max(f, e.end + Math.round(keep * FPS)), z = Math.min(b, m.voice[i + 1]?.f ?? b);
    if (z - s < 6) continue;
    if (s > f) seg.push([f, s, 1]);
    seg.push([s, z, quick]); f = z;
  }
  if (b > f) seg.push([f, b, 1]);
  return { take, head, ...rest, seg };
}

/**
 * A vertical video of voice takes in the single-game frame. Scenes come from spoken().
 * Scene: enter 'up' | 'left' | 'zoom' (default pushes from the right), cut: false to stay put,
 *   kicker or name, layers, zoom, marks (outline scale), stay, quiet, voiceGain, sfx.
 * look: { bare, slot, panelH, pad, size, below, css, pill: { x, y, w, h, size, idle, compact, align } | false }
 * stores: 'both' badges by default. narrate: [[seconds, audio file, gain]] for speech outside a take. mix: { voice, duck, music, fx }.
 */
export const voiceVideo = (o) => ({ layout: 'voice', music: 'kitchen-table', stores: 'both', ...o, end: { note: 'Prototype of hands-free play', ...o.end } });

/** One frame of a voice video as a still. `at` is seconds, or [scene, mark]. */
export const voiceStill = (spec, at = 0) => ({ w: spec.w ?? 1080, h: spec.h ?? 1920, video: spec, at });

/** The decisions shown in a video's scenes. With `file`, writes them there too. */
export function voiceLog(spec, file) {
  const strip = ({ level, ...e }) => e;
  const seen = new Set(), out = [];
  for (const c of spec.scenes.flatMap((s) => [s, ...(s.layers ?? [])])) {
    if (!c.take) continue;
    const m = meta(c.take), at = (x, d) => frameOf(m, x, d, spec.unit);
    const a = at(c.seg ? c.seg[0][0] : c.from, 0), b = at(c.seg ? c.seg.at(-1)[1] : c.to, m.frames - 1);
    for (const { cut, ...e } of m.voice ?? []) {
      const id = `${c.take}:${e.k}`;
      if (seen.has(id) || e.f >= b || e.end < a) continue;
      seen.add(id); out.push({ ...strip(e), ...(cut ? { cut: strip(cut) } : {}) });
    }
  }
  if (file) writeFileSync(file, JSON.stringify(out, null, 1));
  return out;
}

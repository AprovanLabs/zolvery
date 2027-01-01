// Turns a video spec and its recorded takes into an exact timeline in seconds,
// with every sound placed on it. All layouts share this.
import { END, FPS } from '../kit/env.mjs';
import { SUB, TAGLINE } from '../kit/brand.mjs';
import { cropOf, frameOf, meta, nameOf, still } from './takes.mjs';
import { transitions } from './transitions.mjs';

const BANNED = /\b(epic|ultimate|unleash|dive in|level up|twist|clever|addictive|forever|handmade|first ever|game.?changer|elevate)\b|—|(?:\b(?:about|around|roughly|nearly|almost|approximately|over|more than|some)\s+|[~≈]\s*)4,?500[- ]years?|4,?500\+/i;

// ---- Clips, as specs write them

/** A clip of a take. `seg` is [[from, to, speed], ...] in frames or marks, and defaults to the whole take. */
export function clip(take, seg, o = {}) {
  const m = meta(take);
  return { take, seg, slug: m.slug, name: nameOf(m.slug), w: m.clip.width, h: m.clip.height, ...o, crop: cropOf(m, o.crop) };
}
/** A recorded still as a clip. */
export function img(name, o = {}) {
  const { file, w, h } = still(name);
  return { src: `/w/${file}`, w, h, ...o };
}
/** Places a clip in a W×H panel, centered on (cx, cy) with height h, in pixels. */
export function place(W, H, c, cx, cy, h, o = {}) {
  const [, , cw, ch] = c.crop || [0, 0, 1, 1];
  const w = (h * c.w * cw) / (c.h * ch);
  return { ...c, rect: [(cx - w / 2) / W, (cy - h / 2) / H, w / W, h / H], ...o };
}
/** Places HTML in a W×H panel. Elements with data-at="seconds" rise in at that time. */
export const box = (W, H, html, x, y, w, h, o = {}) => ({ html, rect: [x / W, y / H, w / W, h / H], ...o });

// ---- Shared timing

const length = (seg) => seg.reduce((x, [a, b, sp]) => x + (b - a) / sp, 0) / FPS;

/** Seconds into a clip at which frame f shows, or null. */
export function timeOf(seg, f) {
  let t = 0;
  for (const [a, b, sp] of seg) {
    if (f >= a && f < b) return { t: t + (f - a) / sp / FPS, sp };
    t += (b - a) / sp / FPS;
  }
  return null;
}

/**
 * Resolves a clip's segments. With `fit`, speeds scale so the footage fills `dur` seconds.
 * A clip with no length holds one frame.
 */
function resolve(c, { dur, fit, unit = 1, taps = false, drags = false } = {}) {
  if (!c.take) return c;
  const m = meta(c.take), last = m.frames - 1;
  const at = (x, d) => frameOf(m, x, d, unit);
  let seg = c.hold ? [[at(c.from, 0), at(c.from, 0), 1]]
    : c.seg ? c.seg.map(([a, b, sp = 1]) => [at(a, 0), at(b, last), sp])
    : [[at(c.from, 0), at(c.to, last), c.speed ?? 1]];
  const len = length(seg);
  if (fit && len > 0 && (c.seg || c.speed === undefined)) seg = seg.map(([a, b, sp]) => [a, b, sp * (len / dur)]);
  const hold = !length(seg);
  const ring = typeof c.ring === 'string' ? cropOf(m, [c.ring, 0]) : c.ring;
  return {
    slug: m.slug, name: nameOf(m.slug), w: m.clip.width, h: m.clip.height, ...c,
    crop: cropOf(m, c.crop), ring, seg, hold,
    taps: hold || !(c.taps ?? taps) ? [] : m.taps.filter((p) => !(drags && p.drag)).map((p) => ({ x: p.x, y: p.y, t: timeOf(seg, p.f)?.t })).filter((p) => p.t !== undefined),
    drags: drags && !hold ? m.drags.filter((d) => d.length && d.at(-1)[0] >= seg[0][0] && d[0][0] <= seg.at(-1)[1]) : [],
  };
}

/** Adds the game's own sounds in a clip to `out`. */
function sounds(c, t0, dur, out, gain = 1) {
  if (c.layers || c.clips) {
    for (const l of c.layers ?? c.clips) {
      const a = Math.max(0, l.at ?? 0);
      sounds(l, t0 + a, Math.min(dur, l.until ?? dur) - a, out, gain);
    }
    return;
  }
  if (c.ring) out.push(cue(t0 + (c.ringAt ?? 0.5), 'tok', 0.6, 4));
  if (!c.take || c.mute || c.hold) return;
  for (const e of meta(c.take).sounds) {
    const w = timeOf(c.seg, e.f);
    if (!w) continue;
    for (const s of e.play || []) {
      const t = w.t + (s.delay || 0) / 1000 / w.sp;
      if (t < dur) out.push({ ...s, force: (s.force ?? 0.8) * gain, t: t0 + t });
    }
  }
}

const cue = (t, name, force = 0.7, pitch = 0) => ({ t, name, force, pitch });
const ending = (e = {}) => ({ type: 'end', dur: END, head: TAGLINE, sub: SUB, ...e, ...(e.slug ? { name: e.name ?? nameOf(e.slug) } : {}) });
const closing = (t) => cue(t + 0.62, 'tok', 0.8); // lands with the dot of the logo
export const check = (texts) => [...new Set(texts.filter(Boolean))].flatMap((x) => (/TODO/.test(x) ? [`"${x}" is still TODO`] : BANNED.test(x) ? [`"${x}" uses wording the style guide avoids`] : []));

/** Moments about four seconds apart, for reviewing long scenes. */
const every = (s) => { const n = Math.ceil(s.dur / 4); return Array.from({ length: n }, (_, i) => s.t0 + (s.dur * (i + 0.5)) / n); };

// ---- Trailers and themed trailers: one scene per game or feature

export function build(spec, bpm) {
  const themed = !!spec.theme;
  const w = spec.w ?? 1080, h = spec.h ?? 1920, beat = 60 / bpm;
  const [cutName = themed ? 'swish' : 'brush', cutForce = themed ? 0.55 : 0.35] = [spec.cut].flat();
  const cues = [], warn = [], texts = [spec.caption];
  let t = 0;
  const scenes = (spec.transition ? transitions(spec.transition, spec.scenes) : spec.scenes).map((s, k) => {
    const dur = s.dur ?? s.beats * beat;
    const o = { dur, fit: s.fit ?? themed, unit: spec.unit, taps: spec.taps ?? themed, drags: !!spec.drags };
    const r = { type: 'game', ...resolve(s, o), dur, t0: t };
    if (r.slug && !r.name) r.name = nameOf(r.slug);
    // Footage that slides away keeps moving on its way out.
    if (s.leave?.over && r.take && !r.hold) {
      const [a, b, sp] = r.seg.at(-1), more = (dur + s.leave.over - length(r.seg)) * FPS * sp;
      if (more > 0) r.seg[r.seg.length - 1] = [a, Math.min(meta(s.take).frames - 1, b + more), sp];
    }
    if (s.clips) r.clips = s.clips.map((c) => resolve(c, o));
    if (s.layers) r.layers = s.layers.map((c) => resolve(c, o));
    // Caption times are seconds, or beats written as '4b'.
    r.caps = s.caps ? s.caps.map(([at, text]) => [typeof at === 'string' ? parseFloat(at) * beat : at, text]) : s.cap ? [[0, s.cap]] : [];
    if (r.type === 'grid') {
      r.tiles = s.tiles.map((c) => resolve(c, o));
      r.tiles.forEach((_, i) => cues.push(cue(t + 0.1 + i * 0.09, 'knockLight', 0.55, i * 1.5)));
    } else {
      sounds(r, t, dur, cues, s.gain ?? 1);
      if (s.leave) { if (s.enter?.sound) cues.push(cue(t, ...s.enter.sound)); }
      else if (k && cutName) cues.push(cue(t + 0.02, cutName, cutForce));
    }
    for (const [at, n, force, pitch] of s.cues ?? []) cues.push(cue(t + at, n, force, pitch));
    if (s.take) {
      const m = meta(s.take);
      const when = (x) => timeOf(r.seg, frameOf(m, x, 0, spec.unit))?.t ?? null;
      for (const [x, n, force = 0.8, pitch = 0] of s.sfx ?? []) { const a = when(x); if (a !== null && a < dur) cues.push(cue(t + a, n, force, pitch)); }
      // Quiet games get a soft tap on each move.
      if (themed && !s.sfx && m.sounds.reduce((a, e) => a + (e.play?.length ?? 0), 0) < 3)
        for (const f of new Set([...Object.values(m.marks), ...m.taps.map((p) => p.f)])) { const a = when(f); if (a !== null && a < dur) cues.push(cue(t + a, spec.tap ?? 'place', 0.75)); }
      if (s.hit !== undefined) r.hit = when(s.hit);
      if (o.fit) for (const [, , sp] of r.seg) if (sp > 2.6 || sp < 0.5) warn.push(`${s.take} plays at ${sp.toFixed(2)}x`);
    }
    texts.push(s.head, s.sub, ...(r.caps ?? []).map((c) => c[1]));
    t += dur;
    return r;
  });
  const end = { ...ending(spec.end), t0: t }, exit = scenes.at(-1)?.leave;
  if (exit?.sound) cues.push(cue(t, ...exit.sound));
  // The logo waits until the last screen has mostly left.
  if (exit?.over) end.wait = exit.over * 0.5;
  cues.push(closing(t + (end.wait ?? 0)));
  const body = t;
  return {
    layout: spec.layout ?? (themed ? 'themed' : 'trailer'), theme: spec.theme, w, h, beat, scenes: [...scenes, end], body, total: body + END,
    beats: Math.round(body / beat), cues, warn: [...warn, ...check([...texts, end.head])],
    review: [0, ...(spec.often ? scenes.flatMap(every) : scenes.map((s) => s.t0 + s.dur * 0.65)), ...(scenes.length < 3 ? scenes.flatMap((s) => (s.caps ?? []).slice(1).map(([a]) => s.t0 + a + 0.6)) : []), body + END - 0.1],
  };
}

// ---- Single-game videos: one header over a run of shots

export function buildGame(plan, bpm) {
  const beat = 60 / bpm, warn = [], cues = [], unit = FPS;
  const id = (s) => `${plan.slug}.${s.take ?? plan.takes[0]}`;
  let t = 0, head = plan.hook;
  const shots = plan.shots.map((s, i) => {
    const m = meta(id(s));
    const at = (x, d) => frameOf(m, x, d, unit);
    const a = at(s.from, 0), hold = !!(s.hold || s.think), b = hold ? a : at(s.to, m.frames - 1);
    let dur = s.think ?? s.dur ?? (b - a) / FPS / (s.speed ?? 1);
    // Cuts land on the nearest half beat.
    const grid = beat / 2;
    if (!s.think) dur = Math.max(grid, Math.round((t + dur) / grid) * grid - t);
    const c = resolve({ take: m.id, seg: [[a, b, 1]], crop: s.crop }, { dur, fit: true, taps: !plan.quiet, drags: !plan.quiet });
    const speed = c.seg[0][2];
    if (speed > 2.6 || speed < 0.6) warn.push(`shot ${i} plays at ${speed.toFixed(2)}x`);
    const local = (x) => (hold ? (typeof x === 'number' ? x : 0) : Math.max(0, (at(x, a) - a) / FPS / speed));
    if (s.head) head = s.head;
    const caps = !s.cap ? [] : typeof s.cap === 'string' ? [[0, s.cap]] : s.cap.map(([x, txt]) => [local(x), txt]);
    const cam = (s.cam ?? []).map((k) => {
      const r = k.region && cropOf(m, [k.region, 0]);
      return { t: local(k.at), z: k.z ?? 1, x: r ? r[0] + r[2] / 2 : (k.x ?? 0.5), y: r ? r[1] + r[3] / 2 : (k.y ?? 0.5), over: k.over ?? 0.7 };
    });
    sounds(c, t, Infinity, cues);
    for (const [x, name, force = 0.8] of s.sfx ?? []) cues.push(cue(t + local(x), name, force));
    if (s.think) for (let k = 0; k < Math.floor(s.think); k++) cues.push(cue(t + k * (s.think / Math.floor(s.think)) + 0.02, 'knockLight', 0.75, k));
    const shot = { ...c, t0: t, dur, head, caps, cam, think: s.think ?? 0, say: s.say, aspect: s.aspect, cut: i > 0 && (!!s.cut || id(plan.shots[i - 1]) !== m.id) };
    t += dur;
    return shot;
  });
  // The closing chord lands on a whole beat.
  const beats = Math.ceil(t / beat - 0.15), body = beats * beat;
  shots.at(-1).dur += body - t;
  cues.push(closing(body));

  const heads = [], caps = [];
  for (const s of shots) {
    if (heads.at(-1)?.txt !== s.head) heads.push({ txt: s.head, t: s.t0 });
    if (!s.caps.length && caps.length && caps.at(-1).end === undefined) caps.at(-1).end = s.t0;
    for (const [x, txt] of s.caps) {
      const p = caps.at(-1);
      if (p && p.end === undefined && p.txt === txt) continue;
      if (p && p.end === undefined) p.end = s.t0 + x;
      caps.push({ txt, t: s.t0 + x });
    }
  }
  if (caps.length && caps.at(-1).end === undefined) caps.at(-1).end = body;
  heads.forEach((x, k) => (x.end = heads[k + 1]?.t ?? body));
  for (const x of [...heads, ...caps]) if (x.end - x.t < 1.9) warn.push(`"${x.txt}" shows for only ${(x.end - x.t).toFixed(1)}s`);
  warn.push(...check([plan.caption, plan.end, ...heads.map((x) => x.txt), ...caps.map((x) => x.txt)]));
  const total = body + END;
  if (total < 10 || total > 20) warn.push(`length ${total.toFixed(1)}s is outside 10-20s`);
  const review = [0, 0.5, ...shots.map((s) => s.t0 + Math.min(s.dur - 0.2, Math.max(0.6, s.dur * 0.55))), ...caps.map((c) => Math.min(c.end - 0.2, c.t + 0.6)), ...shots.filter((s) => s.cut).map((s) => s.t0 + 0.12), body + 0.35, total - 0.1];
  return {
    layout: 'single', w: 1080, h: 1920, slug: plan.slug, name: plan.name, format: plan.format, shots, heads, caps, beats, body, total, beat, cues, warn, review,
    end: ending({ slug: plan.slug, name: plan.name, head: plan.end?.replace(/\.$/, ''), narrow: true }),
  };
}

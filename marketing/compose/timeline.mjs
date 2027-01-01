// Turns a video spec and its recorded takes into an exact timeline in seconds,
// with every sound placed on it. All layouts share this.
import { END, FPS } from '../kit/env.mjs';
import { SUB, TAGLINE } from '../kit/brand.mjs';
import { BODY, ENDING, FORMATS, LIMITS } from '../kit/series.mjs';
import { cropOf, frameOf, meta, nameOf, still } from './takes.mjs';
import { transitions } from './transitions.mjs';
import { ICONS, voiced } from './voice.mjs';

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
  const said = !hold && c.voice !== false && voiced({ ...c, seg, hold }, (f) => timeOf(seg, f)?.t ?? null);
  return {
    slug: m.slug, name: nameOf(m.slug), w: m.clip.width, h: m.clip.height, ...c,
    crop: cropOf(m, c.crop), ring, seg, hold, ...(said ? { voice: said.events, said: said.cues } : {}),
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
  for (const s of c.said ?? []) if (s.t < dur && (s.voice || s.t >= 0)) out.push({ ...s, t: t0 + s.t });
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
  const talk = spec.layout === 'voice', heard = [];
  const scenes = (spec.transition && !talk ? transitions(spec.transition, spec.scenes) : spec.scenes).map((s, k) => {
    // A voice scene lasts as long as its footage, rounded to a whole beat.
    const own = talk && s.dur === undefined && s.beats === undefined ? Math.max(2, ...[s, ...(s.layers ?? [])].filter((c) => c.take).map((c) => (c.at ?? 0) + length(resolve(c, { unit: spec.unit }).seg))) : 0;
    const dur = s.dur ?? (s.beats !== undefined ? s.beats * beat : talk ? Math.max(2, Math.round(own / beat)) * beat : NaN);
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
    if (talk && !r.slug && !r.kicker && !r.tag) { const l = r.layers?.find((c) => c.slug); if (l) Object.assign(r, { slug: l.slug, name: r.name ?? l.name }); }
    // Caption times are seconds, or beats written as '4b'.
    r.caps = s.caps ? s.caps.map(([at, text]) => [typeof at === 'string' ? parseFloat(at) * beat : at, text]) : s.cap ? [[0, s.cap]] : [];
    if (r.type === 'grid') {
      r.tiles = s.tiles.map((c) => resolve(c, o));
      r.tiles.forEach((_, i) => cues.push(cue(t + 0.1 + i * 0.09, 'knockLight', 0.55, i * 1.5)));
    } else {
      sounds(r, t, dur, cues, s.gain ?? 1);
      if (s.leave) { if (s.enter?.sound) cues.push(cue(t, ...s.enter.sound)); }
      else if (k && talk) { if (s.cut !== false) cues.push(cue(t, 'swish', 0.5)); }
      else if (k && cutName) cues.push(cue(t + 0.02, cutName, cutForce));
    }
    for (const c of [r, ...(r.layers ?? [])]) for (const e of c.voice ?? []) {
      const b = t + Math.max(0, c.at ?? 0);
      heard.push(...[e.t + e.dur * 0.8, e.at + 0.6, ...(e.status === 'go' ? [e.end + 0.5] : [])].map((x) => b + x).filter((x) => x > t && x < t + dur - 0.1));
      if (e.t + e.dur > dur + 0.05) warn.push(`"${e.heard}" runs past the end of its scene`);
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
  if (talk) {
    cues.push(cue(t - 0.1, 'swish', 0.4));
    for (const [at, voice, gain = 1] of spec.narrate ?? []) cues.push({ t: at, voice, gain });
    const heads = [];
    for (const s of scenes) { if (heads.at(-1)?.txt === s.head) heads.at(-1).end = s.t0 + s.dur; else heads.push({ txt: s.head ?? '', t: s.t0, end: s.t0 + s.dur }); }
    for (const h of heads) if (h.end - h.t < 2) warn.push(`headline "${h.txt}" is up for under 2 seconds`);
    return { layout: 'single', format: 'voice', w, h, beat, icons: ICONS, shots: scenes.map((s, k) => ({ ...s, part: k, cut: k > 0 && s.cut !== false })), heads, caps: [], scenes, body, total: body + END,
      beats: Math.round(body / beat), cues, warn: [...warn, ...check([...texts, end.head])], review: [0, ...heard, ...scenes.filter((s) => !heard.some((x) => x > s.t0 && x < s.t0 + s.dur)).map((s) => s.t0 + s.dur * 0.65), ...(spec.review ?? []), body + END - 0.1], end: { ...end, narrow: true } };
  }
  return { ...(heard.length ? { icons: ICONS } : {}),
    layout: spec.layout ?? (themed ? 'themed' : 'trailer'), theme: spec.theme, w, h, beat, scenes: [...scenes, end], body, total: body + END,
    beats: Math.round(body / beat), cues, warn: [...warn, ...check([...texts, end.head])],
    review: [0, ...(spec.often ? scenes.flatMap(every) : scenes.map((s) => s.t0 + s.dur * 0.65)), ...(scenes.length < 3 ? scenes.flatMap((s) => (s.caps ?? []).slice(1).map(([a]) => s.t0 + a + 0.6)) : []), body + END - 0.1],
  };
}

// ---- Single-game videos: fixed parts under one header. kit/series.mjs sets the shape.

// What the shared ending and post line already say, and names that belong to others.
const OFF = /\b((for|play|is|it.s|totally|100%) free|free (to play|game|online|at)|no ads|ad-free|without ads|zolvery|browser|app store|google play|download|wordle|gamepigeon|scrabble|monopoly|catan|connect ?(4|four)|othello|battleship|yahtzee|uno|boggle|pictionary|taboo|heads up|stratego|jenga|mastermind|trivial pursuit|codenames|ticket to ride|new york times|nyt|minesweeper|tetris|pong|github|open source)\b|#\w|\.com\b|!|\b(the catch|here's the thing|wait for it|you won't believe|insane|obsessed|mind.?blow\w*|satisfying|immersive|seamless)\b|\bnot (just |only )?\w+[^.]*, (it's|but)\b/i;

// Labels from the code or the board that nobody says aloud.
const LABEL = /\b(goat|piece|player|seat|unit|token|pawn|tile|cell|pile|stack|slot|guard|enemy|rival|suspect|node|zone|region|lane|column|row|team|bot|npc|opponent) ?\d+\b/i;
const IDENT = /\b[a-z]+[A-Z]\w*\b|\b[a-z]+_\w+\b/;

function copy(kind, text, warn) {
  if (!text?.trim()) { warn.push(`missing ${kind}`); return; }
  if (text.length > LIMITS[kind]) warn.push(`${kind} "${text}" has ${text.length} characters, over ${LIMITS[kind]}`);
  const m = OFF.exec(text);
  if (m) warn.push(`${kind} "${text}" uses "${m[0]}"`);
  const l = LABEL.exec(text) ?? IDENT.exec(text);
  if (l) warn.push(`${kind} "${text}" uses the label "${l[0]}"; describe it the way a person would`);
}

export function buildGame(plan) {
  const F = FORMATS[plan.format], warn = [], cues = [], unit = FPS, len = BODY / F.parts;
  const id = (s) => `${plan.slug}.${s.take ?? plan.takes[0]}`;
  if (plan.parts.length !== F.parts) throw new Error(`${plan.slug}: ${plan.format} takes ${F.parts} parts, not ${plan.parts.length}`);
  copy('hook', plan.hook, warn);
  copy('caption', plan.text, warn);
  const shots = [], heads = [], caps = [];
  let head = plan.hook, prev = null;
  plan.parts.forEach((s, i) => {
    const m = meta(id(s)), t0 = i * len;
    const at = (x, d) => frameOf(m, x, d, unit);
    const seg = (s.seg ?? [[s.from, s.to]]).map(([a, b, sp = 1]) => [at(a, 0), at(b, m.frames - 1), sp]);
    for (const [a, b] of seg) if (b <= a) throw new Error(`${plan.slug}: part ${i} ends before it starts`);
    copy('cap', s.cap, warn);
    if (F.think) copy('say', s.say, warn);
    else if (s.say || s.head) warn.push(`part ${i}: only play-along parts take say and head`);
    if (F.think && s.head) { if (i) copy('hook', s.head, warn); else warn.push('part 0 uses the hook, so leave out its head'); head = s.head; }
    if (heads.at(-1)?.txt !== head) { if (heads.length) heads.at(-1).end = t0; heads.push({ txt: head, t: t0, end: BODY }); }

    const jump = !prev || prev.take !== m.id || Math.abs(prev.seg.at(-1)[1] - seg[0][0]) > FPS / 2;
    const cut = i > 0 && (plan.format === 'walkthrough' ? (s.cut ?? jump) : true);
    if (cut) cues.push(cue(t0, 'swish', 0.45));
    const look = { take: m.id, crop: s.crop, aspect: s.aspect, part: i };
    if (F.think) {
      shots.push({ ...resolve({ ...look, seg: [[seg[0][0], seg[0][0], 1]] }), t0, dur: F.think, cam: [], think: F.think, say: s.say, cut });
      for (let k = 0; k < F.think; k++) cues.push(cue(t0 + k + 0.02, 'knockLight', 0.75, k));
    }
    const start = t0 + F.think, dur = len - F.think;
    const c = resolve({ ...look, seg }, { dur, fit: true, taps: !plan.quiet, drags: !plan.quiet });
    for (const [, , sp] of c.seg) if (sp > 2.6 || sp < 0.6) warn.push(`part ${i} plays at ${sp.toFixed(2)}x; use ${(dur * 0.7).toFixed(1)}-${(dur * 2.4).toFixed(1)}s of footage`);
    const local = (x) => {
      const f = at(x, seg[0][0]);
      return timeOf(c.seg, f)?.t ?? (f <= c.seg[0][0] ? 0 : dur);
    };
    const cam = (s.cam ?? []).map((k) => {
      const r = k.region && cropOf(m, [k.region, 0]);
      return { t: local(k.at), z: k.z ?? 1, x: r ? r[0] + r[2] / 2 : (k.x ?? 0.5), y: r ? r[1] + r[3] / 2 : (k.y ?? 0.5), over: k.over ?? 0.7 };
    });
    const before = cues.length;
    sounds(c, start, dur, cues);
    for (const [x, name, force = 0.8] of s.sfx ?? []) cues.push(cue(start + local(x), name, force));
    // Quiet games get a soft tap on each move.
    if (cues.length === before) for (const f of new Set([...Object.values(m.marks), ...m.taps.map((p) => p.f)])) { const w = timeOf(c.seg, f); if (w) cues.push(cue(start + w.t, 'place', 0.7)); }
    caps.push({ txt: s.cap, t: start, end: t0 + len });
    prev = { ...c, t0: start, dur, cam, think: 0, cut: cut && !F.think };
    shots.push(prev);
  });
  cues.push(cue(BODY - 0.1, 'swish', 0.4), closing(BODY));
  warn.push(...check([plan.text, ...heads.map((x) => x.txt), ...caps.map((x) => x.txt), ...plan.parts.map((p) => p.say)]));
  const total = BODY + END;
  const review = [0, ...shots.flatMap((s) => (s.think ? [s.t0 + 1.5] : [s.t0 + s.dur * 0.3, s.t0 + s.dur * 0.65, s.t0 + s.dur - 0.25])), total - 0.1];
  return {
    layout: 'single', w: 1080, h: 1920, slug: plan.slug, name: plan.name, format: plan.format, shots, heads, caps, body: BODY, total, cues, warn, review,
    end: ending({ slug: plan.slug, name: plan.name, ...ENDING, narrow: true }),
  };
}

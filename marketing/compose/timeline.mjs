// Turns a video spec and its recorded takes into an exact timeline in seconds,
// with every sound placed on it. All layouts share this.
import { END, FPS } from '../kit/env.mjs';
import { SUB, TAGLINE } from '../kit/brand.mjs';
import { BODY, EDITIONS, FORMATS, LIMITS } from '../kit/series.mjs';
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
    ...(m.turns && !hold ? { turns: m.turns.map(([f, d]) => ({ t: timeOf(seg, f)?.t, d })).filter((p) => p.t !== undefined) } : {}),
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

/** What voice control answered, in a sentence. */
function told({ kind, reply, played, nav }) {
  const move = reply.replace(/\. Say cancel to stop\.$/, ''), who = nav ? 'The site' : 'The game';
  if (kind === 'go') return played ? `${who} shows "${move}", counts down, and ${nav ? 'does it' : 'plays it'}.` : `${who} shows "${move}" and starts counting down.`;
  if (kind === 'ask') { const [, q, o] = /^(.*?\?) (.*)$/.exec(reply) ?? [, '', reply]; return `${who} asks "${q}" and offers ${o.replace(/\.$/, '').replace(/\. (?=\d:)/g, ', ')}.`; }
  if (played) return nav ? `${who} does it: "${played}".` : `${who} plays it and shows "${played}".`;
  if (kind === 'idle') return `${who} leaves it alone.`;
  return `${who} shows "${reply}".`;
}

const VERDICT = { go: 'Sure enough to go ahead', ask: 'Not sure, so it asks', miss: 'Nothing fits, so nothing happens' };
/** The model's scores for a spoken line, as the stage draws them. `names` renames rows by their label, and `verdicts` rewords the outcome for one line. */
function scoresOf({ text, scores: { of, kind, rows } }, { title, names = {}, verdicts = {}, most = 3 }) {
  return {
    title, of: `${of} choices`, verdict: verdicts[text] ?? VERDICT[kind],
    rows: rows.slice(0, most).map(({ label, p, on }, i) => ({ label: names[label] ?? label, p, on: !!on || (kind === 'miss' && i === 0), text: `${Math.round(p * 100)}%` })),
  };
}
const scored = (x) => (x?.local ? `${x.local}.` : x && `${x.title}, out of ${x.of}: ${x.rows.map((r) => `${r.label} ${r.text}`).join(', ')}. ${x.verdict}.`);

/** A still of one moment in a video, drawn by the same stage. `at` is a moment in its first scene's take. */
export function cover(spec, at) {
  const tl = build(spec, 100), s = tl.scenes[0];
  return { w: tl.w, h: tl.h, warn: tl.warn, stage: { ...tl, stores: null, t: timeOf(s.seg, frameOf(meta(s.take), at, 0))?.t ?? 0 } };
}
const bare = (x) => String(x ?? '').replace(/<[^>]+>/g, ' ').replaceAll('’', "'");
/** The words of a video with spoken lines, for posting beside it. */
function transcript(scenes, end) {
  const out = [];
  let head;
  for (const s of scenes) {
    const title = (x, pre) => { if (x && x !== head) out.push(`On screen: ${pre ? `${bare(pre)}. ` : ''}${bare((head = x))}`); };
    title(s.head, s.kicker);
    const heads = [...(s.heads ?? [])];
    for (const l of s.said ?? []) {
      while (heads.length && heads[0][0] <= l.t + 0.01) title(heads.shift()[1]);
      out.push([`Player: "${l.text}"`, scored(l.scores), l.reply].filter(Boolean).join('\n'));
    }
  }
  out.push(`On screen: Zolvery. ${[end.head, end.url || 'zolvery.com', end.sub].filter(Boolean).map((x) => bare(x).replace(/([^.?!])$/, '$1.')).join(' ')}`);
  return out.join('\n\n') + '\n';
}

// ---- Trailers and themed trailers: one scene per game or feature

export function build(spec, bpm) {
  const themed = !!spec.theme;
  const w = spec.w ?? 1080, h = spec.h ?? 1920, beat = 60 / bpm;
  const [cutName = themed ? 'swish' : 'brush', cutForce = themed ? 0.55 : 0.35] = [spec.cut].flat();
  const cues = [], warn = [], texts = [spec.caption];
  let t = 0;
  const scenes = (spec.transition ? transitions(spec.transition, spec.scenes) : spec.scenes).map((s, k) => {
    // A take of voice control runs its own length.
    const dur = s.dur ?? (s.beats === undefined && s.take && meta(s.take).said ? length(resolve(s, { unit: spec.unit }).seg) : s.beats * beat);
    const o = { dur, fit: s.fit ?? themed, unit: spec.unit, taps: spec.taps ?? themed, drags: !!spec.drags };
    const r = { type: 'game', ...resolve(s, o), dur, t0: t };
    if (r.slug && !r.name) r.name = nameOf(r.slug);
    // Footage that slides away keeps moving on its way out.
    if (s.leave?.over && r.take && !r.hold) {
      const [a, b, sp] = r.seg.at(-1), more = (dur + s.leave.over - length(r.seg)) * FPS * sp;
      if (more > 0) r.seg[r.seg.length - 1] = [a, Math.min(meta(s.take).frames - 1, b + more), sp];
    }
    if (s.beside) r.beside = resolve(s.beside, o);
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
      // Spoken lines play with their captions, which stay up until the next line.
      if (m.said && !r.hold) {
        r.said = [];
        for (const l of m.said) {
          const a = when(l.f);
          if (a === null || a >= dur) continue;
          if (l.audio && !s.mute) cues.push({ t: t + a, voice: l.audio });
          const scores = !spec.scores ? undefined : l.scores ? scoresOf(l, spec.scores) : spec.scores.local ? { local: spec.scores.local } : undefined;
          r.said.push({ t: a, dur: l.dur, text: l.text, at: when(l.at) ?? a + l.dur, reply: told(l), scores });
        }
        r.scored = !!spec.scores;
        // The line before stays in view above the newest.
        // With scores below, only the newest line shows.
        r.said.forEach((l, i) => { if ((r.said[i + (r.scored ? 1 : 2)]?.t ?? dur) - l.t < 2) warn.push(`caption "${l.text}" shows for under 2s`); });
      }
      // Headlines that follow one another within a scene, at moments in the take.
      if (s.heads) { r.heads = s.heads.map(([x, text]) => [when(x) ?? 0, text]); texts.push(...r.heads.map((x) => x[1])); }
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
    layout: spec.layout ?? (themed ? 'themed' : 'trailer'), theme: spec.theme, stores: spec.stores, w, h, beat, scenes: [...scenes, end], body, total: body + END,
    transcript: scenes.some((s) => s.said) ? transcript(scenes, end) : undefined,
    beats: Math.round(body / beat), cues, warn: [...warn, ...check([...texts, end.head])],
    review: [0, ...scenes.flatMap((s) => (s.said ?? []).map((l) => s.t0 + Math.min(s.dur - 0.3, l.at + 0.6))), ...(spec.often ? scenes.flatMap(every) : scenes.filter((s) => !s.said).map((s) => s.t0 + s.dur * 0.65)), ...(scenes.length < 3 ? scenes.flatMap((s) => (s.caps ?? []).slice(1).map(([a]) => s.t0 + a + 0.6)) : []), body + END - 0.1],
  };
}

// ---- Single-game videos: fixed parts under one header. kit/series.mjs sets the shape.

// What the shared ending and post line already say, and names that belong to others.
const OFF = /\b((for|play|is|it.s|totally|100%) free|free (to play|game|online|at)|no ads|ad-free|without ads|zolvery|browser|app store|google play|download|wordle|gamepigeon|scrabble|monopoly|catan|connect ?(4|four)|othello|battleship|yahtzee|uno|boggle|pictionary|taboo|heads up|stratego|jenga|mastermind|trivial pursuit|codenames|ticket to ride|new york times|nyt|minesweeper|tetris|pong|github|open source)\b|#\w|\.com\b|!|\b(the catch|here's the thing|wait for it|you won't believe|insane|obsessed|mind.?blow\w*|satisfying|immersive|seamless)\b|\bnot (just |only )?\w+[^.]*, (it's|but)\b/i;

// Labels from the code or the board that nobody says aloud.
const LABEL = /\b(goat|piece|player|seat|unit|token|pawn|tile|cell|pile|stack|slot|guard|enemy|rival|suspect|node|zone|region|lane|column|row|team|bot|npc|opponent) ?\d+\b/i;
const IDENT = /\b(?!i(Pad|Phone|Message)s?\b)[a-z]+[A-Z]\w*\b|\b[a-z]+_\w+\b/;

function copy(kind, text, warn) {
  if (!text?.trim()) { warn.push(`missing ${kind}`); return; }
  if (text.length > LIMITS[kind]) warn.push(`${kind} "${text}" has ${text.length} characters, over ${LIMITS[kind]}`);
  const m = OFF.exec(text);
  if (m) warn.push(`${kind} "${text}" uses "${m[0]}"`);
  const l = LABEL.exec(text) ?? IDENT.exec(text);
  if (l) warn.push(`${kind} "${text}" uses the label "${l[0]}"; describe it the way a person would`);
}

/** The devices a take arranges, for compose/stage/devices.js. */
const sceneOf = (m, quiet) => m.scene && { ...m.scene, frames: m.frames - 1, devices: m.scene.devices.map((d) => ({ ...d, taps: quiet ? [] : d.taps })) };

export function buildGame(plan) {
  const F = FORMATS[plan.format], warn = [], cues = [], unit = FPS, len = BODY / F.parts;
  const id = (s) => `${plan.id ?? plan.slug}.${s.take ?? plan.takes[0]}`, E = EDITIONS[plan.on ?? 'app'];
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
    // A take may word the captions its plan leaves open.
    const cap = s.cap ?? m.caps?.[i];
    copy('cap', cap, warn);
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
    // Color leaves just after the part arrives and, unless the part says otherwise, stays to its end.
    let gray;
    if (s.gray) {
      const [g0, g1] = s.gray === true ? [] : s.gray;
      gray = { t: g0 === undefined ? 0.4 : local(g0), end: g1 === undefined ? dur + 1 : local(g1) };
      if (Math.min(gray.end, dur) - gray.t < 2) warn.push(`part ${i} is gray for under 2s`);
      cues.push(cue(start + gray.t, 'brush', 0.35));
    }
    caps.push({ txt: cap, t: start, end: t0 + len });
    prev = { ...c, t0: start, dur, cam, think: 0, cut: cut && !F.think, gray };
    shots.push(prev);
  });
  cues.push(cue(BODY - 0.1, 'swish', 0.4), closing(BODY));
  warn.push(...check([plan.text, ...heads.map((x) => x.txt), ...caps.map((x) => x.txt), ...plan.parts.map((p) => p.say)]));
  const total = BODY + END;
  const review = [0, ...shots.flatMap((s) => (s.think ? [s.t0 + 1.5] : [s.t0 + s.dur * 0.3, s.t0 + s.dur * 0.65, s.t0 + s.dur - 0.25])), total - 0.1];
  return {
    layout: 'single', on: plan.on, stores: E.stores ?? meta(id(plan.parts[0])).stores, scene: sceneOf(meta(id(plan.parts[0])), plan.quiet), w: 1080, h: 1920, slug: plan.slug, name: plan.name, format: plan.format, shots, heads, caps, body: BODY, total, cues, warn, review,
    end: ending({ slug: plan.slug, name: plan.name, ...E.end, narrow: true }),
  };
}

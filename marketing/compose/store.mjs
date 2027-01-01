// App Store screenshots and app previews made from real device captures.
// A spec calls storefront() and exports the result. See "App Store media" in README.md.
import { END, FPS } from '../kit/env.mjs';
import { COUNT, GAMES } from '../kit/brand.mjs';
import { DEVICE, DRAFT, OFFERED, cut, image, importImage, importRecording, recording } from '../kit/device.mjs';
import { plan } from '../audio/music.mjs';
import { frame, frameOf, meta, nameOf, pic, still } from './takes.mjs';
import { check } from './timeline.mjs';

// https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
export const SCREENS = {
  'iphone-medium': [1206, 2622], // Dynamic Island, medium display. Required.
  'iphone-large': [1320, 2868], // Dynamic Island, large display.
};
// https://developer.apple.com/help/app-store-connect/reference/app-information/app-preview-specifications/
const PREVIEW = { w: 886, h: 1920, delivery: { level: '4.0', rate: '11M', audio: '256k', seconds: [15, 30] } };
const MOST = { screenshots: 10, imessage: 5, previews: 3 };
const DRAFT_MARK = 'DRAFT · do not upload';

// Wording Apple keeps out of listing media, and names that belong to other companies.
const OFF_LIMITS = /\$\d|\b(free|android|google|play store|browser|website|web app|windows|desktop|for kids|for children|#1|number one|wordle|gamepigeon|scrabble|monopoly|catan|connect ?(4|four)|othello|battleship|yahtzee|uno|boggle|pictionary|taboo|heads up|stratego|avalon|jenga|mastermind|trivial pursuit|codenames|ticket to ride|new york times|nyt|github|open source)\b|\b[a-z0-9-]+\.(com|app|io|net|org)\b|https?:|©/i;
export function storeCopy(texts) {
  const bad = texts.filter(Boolean).filter((t) => OFF_LIMITS.test(t));
  if (bad.length) throw new Error(`Store media can't say ${bad.map((t) => `"${t.match(OFF_LIMITS)[0]}" ("${t}")`).join(', ')}`);
  return check(texts);
}

const odd = (name, w, h) => (Math.abs(w / h / (1206 / 2622) - 1) > 0.03 ? [`${name} is ${w}×${h}, which isn't a full iPhone portrait screen`] : []);

/**
 * captures:    { name: { show, slug?, sound?, standIn } }  What to capture on the device, and what stands in for drafts.
 * screenshots: [{ name, shot, head, at?, kicker? }]
 * imessage:    the same, for the App Store for iMessage.
 * previews:    { name: { music, scenes: [{ shot, beats, head, from?, to?, speed? }], end? } }
 * Times are seconds into a recording.
 */
export function storefront({ captures, screenshots = [], imessage = [], previews = {} }) {
  for (const [k, n] of [['screenshots', screenshots.length], ['imessage', imessage.length], ['previews', Object.keys(previews).length]])
    if (n > MOST[k]) throw new Error(`${n} ${k} is more than the ${MOST[k]} the App Store takes`);
  if (OFFERED && OFFERED.size < GAMES) throw new Error(`Copy says ${COUNT} games, but catalog.json lists ${OFFERED.size}. Pass --games <n>`);
  const cap = (name) => {
    const c = captures[name];
    if (!c) throw new Error(`No capture named "${name}"`);
    if (c.slug && OFFERED && !OFFERED.has(c.slug)) throw new Error(`${name} shows ${c.slug}, which catalog.json doesn't list`);
    return c;
  };
  const draft = DRAFT ? DRAFT_MARK : undefined;

  /** The stand-in for a capture, as a clip. */
  function standIn(name, o, moving) {
    if (!cap(name).standIn) throw new Error(`${name} has no standIn for drafts`);
    const { take, still: img, html, crop, cover, from = 0, to, at = from, speed = 1 } = cap(name).standIn;
    const base = { standIn: true, crop, cover };
    if (html) return { ...base, html: html() };
    if (img) { const { w, h } = still(img); return { ...base, src: pic(img), w, h }; }
    const m = meta(take), size = { w: m.clip.width, h: m.clip.height };
    if (moving) return { ...base, ...size, take, from, to, speed, taps: true };
    return { ...base, ...size, src: frame(take, frameOf(m, o.at ?? at, 0, FPS)) };
  }

  function screen(s) {
    const c = cap(s.shot), k = cut(s.shot), warn = storeCopy([s.head, s.kicker]);
    let clip;
    if (image(s.shot) || recording(s.shot)) {
      const at = k.at ?? s.at ?? k.from ?? 0;
      const m = image(s.shot) ? null : meta(importRecording(s.shot));
      const name = importImage(s.shot, m ? +(frameOf(m, at, 0, FPS) / FPS).toFixed(3) : 0), { w, h } = still(name);
      warn.push(...odd(s.shot, w, h));
      clip = { src: pic(name), w, h };
    } else clip = standIn(s.shot, s, false);
    const tag = s.kicker ? { kicker: s.kicker } : c.slug && !s.brand ? { slug: c.slug, name: nameOf(c.slug) } : {};
    return { screen: { ...clip, ...tag, head: s.head, size: s.size }, warn };
  }

  function preview(p) {
    const end = { head: `${COUNT} games to play`, sub: 'No ads.', ...p.end, url: false };
    const warn = storeCopy([end.head, end.sub, ...p.scenes.map((s) => s.head)]);
    const beat = 60 / plan(p.music).bpm, secs = p.scenes.reduce((a, s) => a + s.beats, 0) * beat + END;
    const [lo, hi] = PREVIEW.delivery.seconds;
    if (secs < lo + 0.2 || secs > hi - 0.2) throw new Error(`This preview lasts ${secs.toFixed(1)}s. The App Store takes ${lo} to ${hi}s, end card included`);
    const scenes = p.scenes.map(({ shot, from, to, speed, ...s }) => {
      const c = cap(shot);
      if (!recording(shot)) return { ...s, ...standIn(shot, {}, true) };
      const k = cut(shot), take = importRecording(shot), m = meta(take);
      warn.push(...odd(shot, m.clip.width, m.clip.height));
      const o = { from, to, speed, ...Object.fromEntries(['from', 'to', 'speed'].filter((f) => k[f] !== undefined).map((f) => [f, k[f]])) };
      const a = frameOf(m, o.from, 0, FPS), b = frameOf(m, o.to, m.frames - 1, FPS);
      const need = s.beats * beat;
      // An explicit end fits the stretch to the scene. Otherwise play in real time.
      const fit = o.to !== undefined && o.speed === undefined;
      if (!fit && (b - a) / FPS / (o.speed ?? 1) < need - 0.25) warn.push(`${shot} has ${((b - a) / FPS).toFixed(1)}s of footage for a ${need.toFixed(1)}s scene, so its last frame holds`);
      const sfx = k.sfx ?? (c.sound ? m.onsets.map((f) => [f / FPS, c.sound, 0.7]) : []);
      return { ...s, ...o, take, fit, sfx, taps: true };
    });
    return { ...PREVIEW, layout: 'store', format: 'app-preview', unit: FPS, music: p.music, scenes, end, warn, draft, badges: false, caption: p.scenes.map((s) => s.head).join(' / ') };
  }

  const stills = {}, needs = {};
  const add = (group, list) => list.forEach((s, i) => {
    cap(s.shot);
    for (const [size, [w, h]] of Object.entries(SCREENS)) {
      const id = `${group}${size}/${String(i + 1).padStart(2, '0')}-${s.name}`;
      needs[id] = [{ shot: s.shot, moving: false }];
      stills[id] = () => { const { screen: sc, warn } = screen(s); return { w, h, warn, draft, opaque: true, caption: s.head, stage: { layout: 'store', screen: sc } }; };
    }
  });
  add('', screenshots);
  add('imessage-', imessage);
  const videos = {};
  for (const [name, p] of Object.entries(previews)) {
    for (const s of p.scenes) cap(s.shot);
    needs[`previews/${name}`] = p.scenes.map((s) => ({ shot: s.shot, moving: true }));
    videos[`previews/${name}`] = () => preview(p);
  }

  /** Every capture the given ids need, with whether the folder has it. */
  const shotList = (ids = Object.keys(needs)) => {
    const want = new Map();
    for (const id of ids) for (const { shot, moving } of needs[id] ?? []) {
      const e = want.get(shot) ?? { name: shot, show: captures[shot].show, image: false, video: false };
      e[moving ? 'video' : 'image'] = true;
      want.set(shot, e);
    }
    return [...want.values()].map((e) => ({ ...e, found: e.video ? recording(e.name) : image(e.name) ?? recording(e.name) }));
  };
  return { stills, videos, device: { shotList, ready: !!DEVICE || DRAFT, draft: DRAFT, title: `App Store media${DRAFT ? ` (${DRAFT_MARK})` : ''}` } };
}

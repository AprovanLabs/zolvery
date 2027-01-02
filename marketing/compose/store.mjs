// Store listing media for the App Store and Google Play: screenshots and previews from device
// captures or from screens the toolkit records, plus other graphics. A spec calls storefront()
// and exports the result. See README.md.
import { existsSync, readdirSync } from 'node:fs';
import { END, FPS, REPO, json } from '../kit/env.mjs';
import { COUNT, GAMES, drawing } from '../kit/brand.mjs';
import { DEVICE, DRAFT, OFFERED, cut, image, importImage, importRecording, recording } from '../kit/device.mjs';
import { PHONE_OF, sceneStill, sceneTake } from '../kit/phones.mjs';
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
// Google autoplays only the first 30 seconds, muted. At 15 seconds or more the end card leaves
// over 80% of the video to the app itself, as Google recommends.
const PLAY_PREVIEW = { w: 1080, h: 1920, delivery: { level: '4.1', rate: '12M', audio: '256k', seconds: [15, 30] } };
// A walkthrough for reviewers has no length limit.
const DEMO = { w: 1080, h: 1920, delivery: { seconds: [0, Infinity] } };
const DRAFT_MARK = 'DRAFT · do not upload';

// Wording stores keep out of listing media, and names that belong to other companies.
const COMMON = String.raw`\$\d|\b(free|prices?|pricing|browser|website|web app|windows|desktop|for kids|for children|#1|number one|wordle|gamepigeon|scrabble|monopoly|catan|connect ?(4|four)|othello|battleship|yahtzee|uno|boggle|pictionary|taboo|heads up|stratego|avalon|jenga|mastermind|trivial pursuit|codenames|ticket to ride|new york times|nyt|github|open source)\b|\b[a-z0-9-]+\.(com|app|io|net|org)\b|https?:|©`;
const limits = (more) => new RegExp(`${COMMON}|\\b(${more})\\b`, 'i');

const shaped = (shape, what) => (name, w, h) => (Math.abs(w / h / shape - 1) > 0.03 ? [`${name} is ${w}×${h}, which isn't a full ${what} screen`] : []);
const APPLE = { name: 'App Store', most: { screenshots: 10, imessage: 5, previews: 3 }, offLimits: limits('android|google|play store') };
// One line of headline over a 13-inch iPad held sideways.
const PAD = { lines: 1, round: 0.022, side: 120, mock: [1032, 774, 28] };

/** What each store takes. */
const STOREFRONTS = {
  apple: { ...APPLE, screens: SCREENS, odd: shaped(1206 / 2622, 'iPhone portrait') },
  // The 13-inch iPad set of the same listing. Apple moves a preview whose orientation differs
  // from the screenshots' to another part of the page, so both are landscape.
  ipad: {
    ...APPLE, screens: { 'ipad-13': [2752, 2064] }, preview: { ...PREVIEW, w: 1600, h: 1200 },
    odd: shaped(4 / 3, 'iPad landscape'), apart: true,
    look: { ...PAD, top: 26, gap: 10, label: 22, size: 46, below: 22, foot: 30 },
    // Apple keeps device frames out of previews, so the screen itself stays put and fills the frame.
    moving: { ...PAD, top: 20, gap: 0, label: 0, size: 44, below: 16, foot: 18, side: 60, held: true, line: 2 },
  },
  // https://support.google.com/googleplay/android-developer/answer/9866151
  google: {
    name: 'Google Play', screens: { phone: [1080, 1920] }, most: { screenshots: 8, imessage: 0, previews: 1 }, alt: 140,
    preview: PLAY_PREVIEW,
    offLimits: limits('iphone|ipad|ios|imessage|apple|app store|google|play store|best|new|top|popular|sale|discount|discounts|discounted|award|awards|award-winning|downloads|download now|install now|play now|try now'),
    odd: (name, w, h) => (w > h || h / w > 2.3 ? [`${name} is ${w}×${h}, which isn't a portrait phone screen`] : []),
    // Taglines may take a fifth of the image. The screen's own top bar names the game.
    look: { top: 76, gap: 0, label: 0, size: 100, lines: 2, below: 60, foot: 64, side: 120, round: 0.05 },
    moving: { top: 64, gap: 0, label: 0, size: 90, lines: 2, below: 44, foot: 48, side: 120, round: 0.05 },
    graphics: { feature: { w: 1024, h: 500, opaque: true }, icon: { w: 512, h: 512, alpha: true } },
  },
};
/** The app icon as the app's own icons draw it. The store rounds the corners, so the color runs to the edge. */
const icon = ({ w, h }) => ({ css: 'svg{display:block}', html: drawing().field(w, h) });
const READY = { icon };

export function storeCopy(texts, store = 'apple') {
  const { offLimits } = STOREFRONTS[store];
  const bad = texts.filter(Boolean).filter((t) => offLimits.test(t));
  if (bad.length) throw new Error(`Store media can't say ${bad.map((t) => `"${t.match(offLimits)[0]}" ("${t}")`).join(', ')}`);
  return check(texts);
}

let apps;
/** Slugs of the games whose listing.json admits them to the phone apps. */
function admitted() {
  if (apps) return apps;
  const dir = `${REPO}/games`;
  const all = readdirSync(dir).filter((g) => existsSync(`${dir}/${g}/listing.json`) && json(`${dir}/${g}/listing.json`).app);
  if (!all.length) throw new Error('No game in this checkout is admitted to the phone apps. See docs/app-contract.md');
  return (apps = new Set(all));
}

/**
 * Builds storefront() input for one store from a lineup several stores share.
 * scenes:      { name: { slug?, head, alt?, timing? } }  Recorded by scenes() in capture/phone.ts.
 * screenshots: [name | { shot, head?, ... }]  In upload order.
 * preview:     { music, scenes: [{ shot, beats, head?, beside? }], transition?, end? }
 * device:      { name: capture }  Scenes taken from device captures. A capture's `file` names the file when it differs.
 */
export function lineup(store, { scenes, screenshots = [], preview, device = {} }) {
  const phone = PHONE_OF[store], captures = {};
  const use = (entry, kind) => {
    const { shot, ...o } = typeof entry === 'string' ? { shot: entry } : entry;
    const s = scenes[shot];
    if (!s) throw new Error(`The lineup has no scene "${shot}"`);
    if (device[shot]) captures[shot] = { slug: s.slug, ...device[shot] };
    else captures[shot] = { slug: s.slug, timing: s.timing, ...captures[shot], [kind]: (kind === 'take' ? sceneTake : sceneStill)(phone, shot) };
    return { shot, head: s.head, ...o };
  };
  const alt = STOREFRONTS[store].alt;
  return {
    captures,
    screenshots: screenshots.map((e) => { const s = use(e, 'still'); return { name: s.shot, ...(alt ? { alt: scenes[s.shot].alt } : {}), ...s }; }),
    previews: preview ? { overview: { ...preview, scenes: preview.scenes.map((e) => { if (e.beside) use(e.beside, 'take'); return use(e, 'take'); }) } } : {},
  };
}

/**
 * store:       'apple' (default), 'ipad', or 'google'.
 * captures:    { name: { show, slug?, sound?, standIn, file?, still?, take? } }  What to capture on the device, and what stands in for drafts.
 *              `file` names a device capture's file when it differs from the capture's name.
 *              `still` and `take` name a whole screen the toolkit records itself, in place of a device capture.
 *              `timing` ({ from, to, speed, seg, at, sfx, gain }) cuts that take, as cuts.json does for a device recording.
 *              `seg` joins several stretches, [[from, to, relative speed], ...].
 * screenshots: [{ name, shot, head, at?, crop?, kicker?, alt? }]  `alt` describes the image and goes in the report.
 *              `crop` ([x, y, w, h], shares of the screen) shows part of it larger. cuts.json can set it too.
 * imessage:    the same, for the App Store for iMessage.
 * previews:    { name: { music, scenes: [{ shot, beats, head, from?, to?, speed?, enter?, beside? }], transition?, end? } }
 *              `beside` names a second recorded capture shown next to the first, such as the same game held the other way.
 *              `transition` is 'push' (default) or 'cut', and a scene's `enter` picks its own (transitions.mjs).
 * demos:       { name: { music, scenes: [{ shot, head, from?, to?, speed?, enter? }], transition?, end? } }  Longer walkthroughs for reviewers,
 *              drawn like previews. Each scene lasts as long as its footage.
 * graphics:    { name: () => ({ html, css, head?, alt?, games? }) }  Other art the store asks for. `true` takes the ready-made one.
 * Times are seconds into a recording, or a mark in a take such as 'score-2.5'.
 */
export function storefront({ store = 'apple', captures, screenshots = [], imessage = [], previews = {}, demos = {}, graphics = {} }) {
  const R = STOREFRONTS[store];
  if (!R) throw new Error(`No store named "${store}"`);
  const { most: MOST, odd } = R, copy = (texts) => storeCopy(texts, store);
  for (const [k, n] of [['screenshots', screenshots.length], ['imessage', imessage.length], ['previews', Object.keys(previews).length]])
    if (n > MOST[k]) throw new Error(`${n} ${k} is more than the ${MOST[k]} ${R.name} takes`);
  if (OFFERED && OFFERED.size < GAMES) throw new Error(`Copy says ${COUNT} games, but catalog.json lists ${OFFERED.size}. Pass --games <n>`);
  // Screens the toolkit records itself are checked against the games this checkout admits to the phone apps.
  const recorded = (c) => !!(c.still || c.take);
  const own = !OFFERED && Object.values(captures).some(recorded);
  const offered = (name, slug) => {
    const apps = own ? admitted() : OFFERED;
    if (own && apps.size < GAMES) throw new Error(`Copy says ${COUNT} games, but the phone apps offer ${apps.size}. Pass --games <n>`);
    if (slug && apps && !apps.has(slug)) throw new Error(`${name} shows ${slug}, which ${own ? "the phone apps don't offer" : "catalog.json doesn't list"}`);
  };
  const cap = (name) => {
    const c = captures[name];
    if (!c) throw new Error(`No capture named "${name}"`);
    if (OFFERED) offered(name, c.slug);
    return c;
  };
  const draft = DRAFT ? DRAFT_MARK : undefined;
  const altFits = (name, alt) => { if (R.alt && alt?.length > R.alt) throw new Error(`Alt text for ${name} is over ${R.alt} characters`); };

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

  const fileOf = (name) => cap(name).file ?? name;
  const timing = (name) => (recorded(cap(name)) ? cap(name).timing ?? {} : cut(fileOf(name)));

  function screen(s) {
    const c = cap(s.shot), k = timing(s.shot), warn = copy([s.head, s.kicker]);
    offered(s.shot, c.slug);
    altFits(s.name, s.alt);
    let clip;
    const at = k.at ?? s.at ?? k.from ?? 0, crop = k.crop ?? s.crop;
    if (c.take && !c.still) {
      const m = meta(c.take), w = m.clip.width, h = m.clip.height;
      warn.push(...odd(s.shot, w, h));
      clip = { src: frame(c.take, frameOf(m, at, 0, FPS)), w, h, crop };
    } else if (c.still || image(fileOf(s.shot)) || recording(fileOf(s.shot))) {
      const m = c.still || image(fileOf(s.shot)) ? null : meta(importRecording(fileOf(s.shot)));
      const name = c.still ?? importImage(fileOf(s.shot), m ? +(frameOf(m, at, 0, FPS) / FPS).toFixed(3) : 0), { w, h } = still(name);
      warn.push(...odd(s.shot, w, h));
      clip = { src: pic(name), w, h, crop };
    } else clip = standIn(s.shot, s, false);
    const tag = s.kicker ? { kicker: s.kicker } : c.slug && !s.brand ? { slug: c.slug, name: nameOf(c.slug) } : {};
    return { screen: { ...clip, ...tag, head: s.head, size: s.size }, warn };
  }

  function preview(p) {
    const end = { head: `${COUNT} games to play`, sub: 'Play on your own or with friends. No ads.', ...p.end, url: false };
    const warn = copy([end.head, end.sub, ...p.scenes.map((s) => s.head)]);
    const beat = 60 / plan(p.music).bpm, secs = p.scenes.reduce((a, s) => a + s.beats, 0) * beat + END;
    const size = p.size ?? R.preview ?? PREVIEW, [lo, hi] = size.delivery.seconds;
    if (secs < lo + 0.2 || secs > hi - 0.2) throw new Error(`This preview lasts ${secs.toFixed(1)}s. ${R.name} previews run ${lo} to ${hi}s, end card included`);
    const scenes = p.scenes.map(({ shot, from, to, speed, ...s }) => {
      const c = cap(shot);
      offered(shot, c.slug);
      if (!c.take && !recording(fileOf(shot))) return { ...s, ...standIn(shot, {}, true) };
      const k = timing(shot), take = c.take ?? importRecording(fileOf(shot)), m = meta(take);
      warn.push(...odd(shot, m.clip.width, m.clip.height));
      const o = { from, to, speed, ...Object.fromEntries(['from', 'to', 'speed', 'gain', 'seg'].filter((f) => k[f] !== undefined).map((f) => [f, k[f]])) };
      const a = frameOf(m, o.from, 0, FPS), b = frameOf(m, o.to, m.frames - 1, FPS);
      const need = s.beats * beat;
      if (s.head && need < 1.9) warn.push(`"${s.head}" shows for only ${need.toFixed(1)}s`);
      // An explicit end, or several stretches, fit to the scene. Otherwise play in real time.
      const fit = !!o.seg || (o.to !== undefined && o.speed === undefined);
      if (!fit && (b - a) / FPS / (o.speed ?? 1) < need - 0.25) warn.push(`${shot} has ${((b - a) / FPS).toFixed(1)}s of footage for a ${need.toFixed(1)}s scene, so its last frame holds`);
      // The toolkit's own takes carry the game's sounds.
      const sfx = c.take ? s.sfx ?? k.sfx : k.sfx ?? (c.sound ? m.onsets.map((f) => [f / FPS, c.sound, 0.7]) : []);
      const two = s.beside && cap(s.beside);
      if (two) offered(s.beside, two.slug);
      return { ...s, ...o, take, fit, sfx, taps: true, ...(two ? { beside: { ...two.timing, take: two.take, fit, taps: true } } : {}) };
    });
    return { ...size, look: R.moving ?? R.look, layout: 'store', transition: p.transition ?? 'push', format: 'app-preview', drags: true, unit: FPS, music: p.music, scenes, end, warn, draft, badges: false, caption: p.scenes.map((s) => s.head).join(' / ') };
  }

  function demo(p) {
    const beat = 60 / plan(p.music).bpm;
    const scenes = p.scenes.map(({ to, ...s }) => {
      const c = cap(s.shot);
      if (!c.take && !recording(fileOf(s.shot))) throw new Error(`The demo needs a recording of ${s.shot}`);
      const m = meta(c.take ?? importRecording(fileOf(s.shot)));
      const { from, speed = 1, to: end = to } = { from: s.from, ...(s.speed ? { speed: s.speed } : {}), ...timing(s.shot) };
      return { ...s, from, speed, beats: (frameOf(m, end, m.frames - 1, FPS) - frameOf(m, from, 0, FPS)) / FPS / speed / beat };
    });
    // The closing chord lands on a whole beat.
    const total = scenes.reduce((a, s) => a + s.beats, 0);
    scenes.at(-1).beats += Math.ceil(total - 0.01) - total;
    const { delivery, ...v } = preview({ ...p, scenes, size: DEMO });
    return { ...v, format: 'demo', mix: { music: 0.3 }, often: true };
  }

  const stills = {}, needs = {};
  const add = (group, list) => list.forEach((s, i) => {
    cap(s.shot);
    for (const [size, [w, h]] of Object.entries(R.screens)) {
      const id = `${group}${size}/${String(i + 1).padStart(2, '0')}-${s.name}`;
      needs[id] = [{ shot: s.shot, moving: false }];
      stills[id] = () => { const { screen: sc, warn } = screen(s); return { w, h, warn, draft, opaque: true, caption: s.alt ?? s.head, stage: { layout: 'store', look: R.look, screen: sc } }; };
    }
  });
  add('', screenshots);
  add('imessage-', imessage);
  for (const [name, make] of Object.entries(graphics)) {
    const size = R.graphics?.[name];
    if (!size || (make === true && !READY[name])) throw new Error(`${R.name} takes no "${name}" graphic`);
    stills[`graphics/${name}`] = () => {
      const { head, games = [], alt = head, ...g } = (make === true ? READY[name] : make)(size);
      for (const slug of [undefined, ...games]) offered(name, slug);
      altFits(name, alt);
      return { ...g, ...size, warn: copy([head]), caption: alt };
    };
  }
  const videos = {};
  for (const [name, p] of Object.entries(previews)) {
    for (const s of p.scenes) cap(s.shot);
    needs[`previews/${name}`] = p.scenes.map((s) => ({ shot: s.shot, moving: true }));
    videos[`previews/${name}`] = () => preview(p);
  }
  for (const [name, p] of Object.entries(demos)) {
    for (const s of p.scenes) cap(s.shot);
    needs[`demos/${name}`] = p.scenes.map((s) => ({ shot: s.shot, moving: true }));
    videos[`demos/${name}`] = () => demo(p);
  }

  /** Every capture the given ids need, with whether the folder has it. */
  const shotList = (ids = Object.keys(needs)) => {
    const want = new Map();
    for (const id of ids) for (const { shot, moving } of needs[id] ?? []) {
      if (recorded(captures[shot])) continue;
      const name = fileOf(shot), e = want.get(name) ?? { name, show: captures[shot].show, image: false, video: false };
      e[moving ? 'video' : 'image'] = true;
      want.set(name, e);
    }
    return [...want.values()].map((e) => ({ ...e, found: e.video ? recording(e.name) : image(e.name) ?? recording(e.name) }));
  };
  // A set kept `apart` has captures of its own, so `render all --captures` takes it only when they are all there.
  const ready = DRAFT || (!!DEVICE && (!R.apart || shotList().every((s) => s.found)));
  return { stills, videos, device: { shotList, ready, draft: DRAFT, title: `${R.name} media${DRAFT ? ` (${DRAFT_MARK})` : ''}` } };
}

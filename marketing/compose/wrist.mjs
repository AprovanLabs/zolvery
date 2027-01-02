// Demos of the Apple Watch app, made from the clips and screenshots apps/ios/scripts/watch.sh
// records. A spec calls wrist() and exports the result. See README.md.
import { FPS } from '../kit/env.mjs';
import { DEVICE, cut, image, importImage, importRecording, logged, recording } from '../kit/device.mjs';
import { wristSounds } from '../kit/wrist.mjs';
import { plan } from '../audio/music.mjs';
import { frameOf, meta, pic } from './takes.mjs';

const LOOK = { cased: 'watch', top: 210, gap: 0, label: 0, size: 104, lines: 2, below: 50, foot: 360, side: 340 };
const END = { head: 'Quick games on your Apple Watch', sub: 'Free. No ads.' };

/**
 * captures: { name: 'what it shows' }  Clips and screenshots by file name.
 * videos:   { name: { music, scenes: [{ shot, head, from?, to?, speed?, sound?, enter?, optional? }], end? } }
 *           Each scene lasts as long as its footage. Times are seconds or marks such as 'tap2-0.5'.
 *           An optional scene is left out without its capture.
 * stills:   { name: { shots: [name], more?: [name], make: (src, has) => still } }  `src(name)` is the
 *           screenshot's URL. `has(name)` says whether one of the optional `more` is there.
 */
export function wrist({ captures, videos = {}, stills = {} }) {
  const needs = {};
  const need = (id, list) => {
    for (const { shot } of list) if (!captures[shot]) throw new Error(`No capture named "${shot}"`);
    needs[id] = list;
  };

  function video(v) {
    const beat = 60 / plan(v.music).bpm;
    const scenes = v.scenes.filter((s) => !s.optional || recording(s.shot)).map(({ shot, sound = 'place', optional, ...s }) => {
      const k = cut(shot), take = importRecording(shot), m = meta(take);
      const { from = 0, to = 'end', speed = 1 } = { ...s, ...k };
      const secs = (frameOf(m, to, 0, FPS) - frameOf(m, from, 0, FPS)) / FPS / speed;
      const { events } = logged(shot);
      const sfx = k.sfx ?? (events.length ? wristSounds(events, sound) : m.onsets.map((f) => [f / FPS, sound, 0.7]));
      // Every cut lands on a beat, with the footage fitted to it.
      return { ...s, take, from, to, fit: true, sfx, taps: true, beats: Math.max(Math.ceil(2.2 / beat), Math.round(secs / beat)) };
    });
    return { w: 1080, h: 1920, layout: 'store', look: LOOK, transition: 'push', format: 'watch', unit: FPS, often: true,
      music: v.music, scenes, end: { ...END, ...v.end }, caption: [...new Set(v.scenes.map((s) => s.head))].join(' / ') };
  }

  const out = { videos: {}, stills: {} };
  for (const [id, v] of Object.entries(videos)) {
    need(id, v.scenes.filter((s) => !s.optional || recording(s.shot)).map((s) => ({ shot: s.shot, moving: true })));
    out.videos[id] = () => video(v);
  }
  for (const [id, s] of Object.entries(stills)) {
    const has = (name) => !!image(name);
    need(id, [...s.shots, ...(s.more ?? []).filter(has)].map((shot) => ({ shot, moving: false })));
    out.stills[id] = () => s.make((name) => pic(importImage(name, cut(name).at ?? 0)), has);
  }
  const shotList = (ids = Object.keys(needs)) => {
    const want = new Map();
    for (const id of ids) for (const { shot, moving } of needs[id] ?? []) want.set(shot, want.get(shot) || moving);
    return [...want].map(([name, video]) => ({ name, video, show: captures[name], found: video ? recording(name) : image(name) ?? recording(name) }));
  };
  // `render all --captures` is for store captures, so this set joins only when its own are there.
  return { ...out, device: { shotList, ready: !!DEVICE && shotList().every((s) => s.found), draft: false, title: 'Apple Watch' } };
}

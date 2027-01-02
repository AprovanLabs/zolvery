// Posts announcing Zolvery on iPad. specs/ipad-store/scenes.ts records the screens.
import { COUNT, post, side, fitted, col, tablet, gname, sceneStill } from '../../compose/index.mjs';

const wide = (scene, w) => tablet(sceneStill('ipad-mini', scene), w);
const home = (w) => tablet(sceneStill('ipad', 'home'), w);
const tall = (scene, w) => tablet(sceneStill('ipad-mini-portrait', scene), w);
const FOOT = 'Free. No ads.';
const HEAD = `${COUNT} free games on your iPad`;

/** The home screen on an iPad held sideways, with a game on an upright one in front of its right edge. */
const pair = (front, w) => `<div class="pair" style="width:${w * 1.4}px;height:${w * 0.92}px">${home(w)}<div>${tall(front, w * 0.52)}</div></div>`;
const css = '.pair{position:relative}.pair>div:last-child{position:absolute;right:0;bottom:0}';
const made = (caption, s) => ({ ...s, caption, css: css + (s.css ?? '') });
const snug = '.post{padding:60px 48px 56px}.panel{padding:24px}';
const named = (scene, slug) => col(tall(scene, 420), gname(slug, undefined, 30), 'gap:22px');

export const stills = {
  'social-card': () => made(`Zolvery is on iPad now, with ${COUNT} free games. Browse by category and hold it sideways or upright.`,
    side({ w: 1200, h: 630, head: HEAD, sub: 'Hold it sideways or upright. No ads.', size: 52, left: 360, url: 'zolvery.com',
      css: '.side{padding:24px 24px 24px 44px;gap:28px}.side .l{padding:10px 0}.side .foot .pill{font-size:22px}.panel{padding:24px}',
      body: fitted(pair('gems', 560)) })),
  wide: () => made(`Zolvery now runs full screen on iPad, with ${COUNT} free games and no ads.`,
    side({ w: 1920, h: 1080, head: HEAD, sub: 'Hold it sideways or upright. No ads.', size: 88, left: 580, url: 'zolvery.com',
      css: '.side{padding:48px 48px 48px 80px;gap:48px}.side .sub{font-size:40px}.side .foot{zoom:1.3}',
      body: fitted(pair('gems', 900)) })),
  'post-launch': () => made(`${COUNT} games to play on your iPad. Find one by category, then draw up a football play. Free, with no ads.`,
    post({ css: snug, head: HEAD, sub: 'Hold it sideways or upright.', foot: FOOT, body: fitted(pair('football', 700)) })),
  'post-easel': () => made('In From the Easel, the painting and the map sit side by side on an iPad. Work out where the painter stood.',
    post({ css: snug, kicker: gname('from-the-easel'), head: 'Where did the painter stand?', sub: 'Match the painting to the map beside it.', foot: FOOT, body: fitted(wide('easel', 900)) })),
  'post-words': () => made('Two word games on iPad. In Gemcount, a five-letter word collects gems marked 5. In Thin Crowd, each wrong pick counts the letters it shares with the secret word.',
    post({ css: snug, head: 'Two word games to play on your iPad', foot: FOOT,
      body: fitted(named('gems', 'gemcount') + named('crowd', 'thin-crowd'), 'gap:28px') })),
  'post-shared': () => made('Set one iPad on the table and take turns at Chinese Checkers. Up to six people can play.',
    post({ css: snug, kicker: gname('chinese-checkers'), head: 'Pass one iPad around the table', sub: 'Up to six people can take turns.', foot: FOOT, body: fitted(wide('shared', 900)) })),
  story: () => made(`Zolvery is on iPad. Browse ${COUNT} free games by category, with no ads.`,
    post({ h: 1920, head: HEAD, size: 92, foot: FOOT, css: '.post{padding:200px 56px 300px;gap:40px}.panel{padding:24px}',
      body: fitted(tall('home', 800)) })),
};

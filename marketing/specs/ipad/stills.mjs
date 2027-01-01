// Posts announcing Zolvery on iPad. specs/ipad-store/scenes.ts records the screens.
import { COUNT, post, side, fitted, col, tablet, gname, sceneStill } from '../../compose/index.mjs';

const wide = (scene, w) => tablet(sceneStill('ipad-mini', scene), w);
const tall = (scene, w) => tablet(sceneStill('ipad-mini-portrait', scene), w);
const FOOT = 'Free. No ads.';
const HEAD = `${COUNT} free games on your iPad`;

/** An iPad held sideways, with an upright one in front of its right edge. */
const pair = (back, front, w) => `<div class="pair" style="width:${w * 1.36}px;height:${w * 0.86}px">${wide(back, w)}<div>${tall(front, w * 0.5)}</div></div>`;
const css = '.pair{position:relative}.pair>div:last-child{position:absolute;right:0;bottom:0}';
const made = (caption, s) => ({ ...s, caption, css: css + (s.css ?? '') });
const square = { h: 1080, size: 60, css: '.post{gap:26px;padding:52px 56px 48px}.panel{padding:28px}' };
const named = (scene, slug) => col(tall(scene, 420), gname(slug, undefined, 30), 'gap:22px');

export const stills = {
  'social-card': () => made(`Zolvery is on iPad now, with ${COUNT} free games. Hold it sideways or upright.`,
    side({ w: 1200, h: 630, head: HEAD, sub: FOOT, size: 52, left: 360, url: 'zolvery.com',
      css: '.side{padding:24px 24px 24px 44px;gap:28px}.side .l{padding:10px 0}.side .foot .pill{font-size:22px}.panel{padding:24px}',
      body: fitted(pair('clover', 'gems', 560)) })),
  wide: () => made(`Zolvery now runs full screen on iPad, with ${COUNT} free games and no ads.`,
    side({ w: 1600, h: 900, head: HEAD, sub: 'Hold it sideways or upright. Free. No ads.', size: 72, left: 480, url: 'zolvery.com',
      css: '.side{padding:40px 40px 40px 64px;gap:40px}.side .sub{font-size:34px}.side .foot .pill{font-size:28px}',
      body: fitted(pair('clover', 'gems', 760)) })),
  'post-launch': () => made(`${COUNT} games to play on your iPad, from building a crossword with a friend to drawing up a football play. Free, with no ads.`,
    post({ ...square, head: HEAD, foot: FOOT, body: fitted(pair('clover', 'football', 700)) })),
  'post-easel': () => made('In From the Easel, the painting and the map sit side by side on an iPad. Work out where the painter stood.',
    post({ ...square, kicker: gname('from-the-easel'), head: 'Where did the painter stand?', foot: FOOT, body: fitted(wide('easel', 900)) })),
  'post-words': () => made('Two word games on iPad. In Gemcount, a five-letter word collects gems marked 5. In Thin Crowd, each wrong pick counts the letters it shares with the secret word.',
    post({ head: 'Two word games to play on your iPad', foot: FOOT,
      body: fitted(named('gems', 'gemcount') + named('crowd', 'thin-crowd'), 'gap:28px') })),
  'post-shared': () => made('Set one iPad on the table and take turns at Chinese Checkers. Up to six people can play.',
    post({ ...square, kicker: gname('chinese-checkers'), head: 'Pass one iPad around the table', foot: FOOT, body: fitted(wide('shared', 900)) })),
  story: () => made(`Zolvery is on iPad. ${COUNT} free games, no ads.`,
    post({ h: 1920, head: HEAD, size: 92, foot: FOOT, css: '.post{padding:240px 64px 300px;gap:44px}',
      body: fitted(tall('gems', 800)) })),
};

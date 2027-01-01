// Brand, shared copy, and the two campaign switches. Every video and still reads them from here.
import { readFileSync } from 'node:fs';
import { LOGO_FILE, readLogo } from '../../apps/server/src/previews/logo.ts';
import { KIT, REPO } from './env.mjs';

// ---- Settings. Edit these, or override them for one run with --games 200 or --stores off.

export const settings = {
  games: 150, // Catalog size shown in all copy, rounded down.
  stores: 'both', // Badges on video endings: 'both', 'ios', or 'off'. Apple licenses its badge only for live apps.
};

export const GAMES = +(process.env.MARKETING_GAMES ?? settings.games);
/** Which stores each choice shows, in the order their badges appear. */
const CHOICES = { ios: ['apple'], both: ['apple', 'google'], off: [] };
const STORE_CHOICES = Object.keys(CHOICES);
export const STORES = process.env.MARKETING_STORES || settings.stores;
if (!STORE_CHOICES.includes(STORES)) throw new Error(`--stores takes ${STORE_CHOICES.join(', ')}`);

// ---- Copy

export const COUNT = `${GAMES}+`;
export const TAGLINE = `${COUNT} free games, from solitaire to hockey.`;
export const WHERE = 'on your phone or in your browser';
export const SUB = `Play ${WHERE}. No ads.`;

// ---- Look

// Boards bring the color. Panels behind them stay neutral.
export const PANEL = '#f1f1f4';

// The One Move logo comes from the app's own file. The classes let the end card animate it.
export const mark = () => readFileSync(`${REPO}/${LOGO_FILE}`, 'utf8').trim()
  .replace(/ width="512" height="512"/, '').replace('<path ', '<path class="z" pathLength="1" ').replace('<circle ', '<circle class="dot" ');
/** The same drawing as the app's icons use it: `color`, and `field(w, h)` without rounded corners. */
export const drawing = () => readLogo(`${REPO}/${LOGO_FILE}`);
export const brandColor = () => drawing().color;
export const logo = (size) => `<div class="logo" style="font-size:${size}px">${mark()}<span>Zolvery</span></div>`;

export const css = `
@font-face{font-family:Inter;src:url(/r/apps/web/src/app/inter.woff2);font-weight:100 900}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#fff;color:#18181b;font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased;overflow:hidden}
.logo{display:flex;align-items:center;gap:.28em;font-weight:750;letter-spacing:-.035em;line-height:1;white-space:nowrap}
.logo svg{width:1.22em;height:1.22em;flex:none;display:block}
.logo span{padding-bottom:.06em}
.pill{display:inline-block;background:#18181b;color:#fff;font-weight:650;letter-spacing:-.015em;border-radius:.42em;padding:.5em .85em;line-height:1;white-space:nowrap}
h1,h2{font-weight:800;letter-spacing:-.04em;line-height:1.04;text-wrap:balance}
.muted{color:#5f5f68}
.gname{display:flex;align-items:center;gap:.4em;font-weight:650;letter-spacing:-.02em;white-space:nowrap}
.gname img{width:1.35em;height:1.35em;border-radius:.25em}
`;

// ---- Store badges
// Official artwork, unmodified. App Store first, both the same height, clear space of at least
// a quarter of the height, and no movement (Apple forbids animating the badge).

const badge = (file, alt, credit) => {
  let svg = readFileSync(`${KIT}/kit/${file}`, 'utf8');
  const [, , w, h] = /viewBox="([^"]+)"/.exec(svg)[1].split(/[\s,]+/).map(Number);
  // An <img> needs an intrinsic size.
  if (!/<svg[^>]*\swidth=/.test(svg)) svg = svg.replace('<svg ', `<svg width="${w}" height="${h}" `);
  return { alt, credit, ratio: w / h, src: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') };
};
const ALL = {
  apple: badge('app-store.svg', 'Download on the App Store', 'Apple, the Apple logo, and App Store are trademarks of Apple Inc., registered in the U.S. and other countries.'),
  google: badge('google-play.svg', 'Get it on Google Play', 'Google Play and the Google Play logo are trademarks of Google LLC.'),
};
/** The badges shown. `only` limits them to one choice, for media about a single platform. */
const shown = (only) => CHOICES[STORES].filter((s) => !only || CHOICES[only].includes(s)).map((s) => ALL[s]);
const credit = (list) => list.map((b) => b.credit).join(' ');
export const CREDIT = credit(shown());

/** The badge row as HTML for a frame of w×h, or '' when STORES is off. */
export function storeBadges(w, h, only) {
  const BADGES = shown(only);
  if (!BADGES.length) return '';
  const H = h > w ? 88 : 72;
  const imgs = BADGES.map((b) => `<img alt="${b.alt}" src="${b.src}" style="display:block;flex:none;height:${H}px;width:${(H * b.ratio).toFixed(1)}px;max-width:none">`).join('');
  return `<div style="display:flex;justify-content:center;align-items:center;gap:${H * 0.35}px;padding:${H / 4}px;margin:-${H / 4}px 0;flex:none">${imgs}</div>`;
}

/** The trademark line as HTML, pinned to the bottom of the frame. */
export function storeCredit(w, h, only) {
  const BADGES = shown(only), CREDIT = credit(BADGES);
  if (!BADGES.length) return '';
  const V = h > w, W = V ? 820 : 1500;
  return `<div style="position:absolute;left:50%;bottom:${V ? 320 : 44}px;width:${W}px;margin-left:-${W / 2}px;font-size:${V ? 19 : 17}px;font-weight:400;line-height:1.35;letter-spacing:0;color:#7a7a84;text-align:center;text-wrap:balance">${CREDIT}</div>`;
}

/** What the end card needs, or null when badges are off. */
export const stores = (w, h, only) => (shown(only).length ? { badges: storeBadges(w, h, only), credit: storeCredit(w, h, only), at: 0.8 } : null);

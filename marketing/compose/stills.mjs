// Building blocks for stills and for HTML shown inside videos.
// A still is { w, h, html, css? }. Specs map names to functions that return one.
import { readFileSync } from 'node:fs';
import { REPO, frameFile } from '../kit/env.mjs';
import { COUNT, SUB, logo } from '../kit/brand.mjs';
import { cropOf, frameOf, info, meta, nameOf, pic, still } from './takes.mjs';

export const icon = (slug) => `/i/${slug}`;
export const gname = (slug, name = nameOf(slug), size = 34) => `<div class="gname" style="font-size:${size}px"><img src="${icon(slug)}">${name}</div>`;
/** A feature name with an outlined badge. */
export const tag = (text, size = 30, badge = 'Beta') => `<div class="beta" style="font-size:${size}px">${text} <b>${badge}</b></div>`;
/** A board in a neutral panel. o: {cover, pos, pad, round, flat} */
export const shot = (src, o = {}) => `<div class="shot${o.cover ? ' cover' : ''}" style="padding:${o.cover ? 0 : o.pad ?? 22}px;${o.style ?? ''}"><img src="${src}" style="object-position:${o.pos ?? '50% 50%'};${o.round ? 'border-radius:50%;box-shadow:none;' : ''}${o.flat ? 'box-shadow:none;' : ''}${o.r ? `border-radius:${o.r}px;` : ''}"></div>`;
export const tile = (src, name, line, o = {}) => `<div class="tile" style="${o.span ? `grid-column:span ${o.span};` : ''}">${shot(src, o)}<div class="tn">${name}</div>${line ? `<div class="tl">${line}</div>` : ''}</div>`;
export const card = (src, style = '') => `<div class="cardx" style="${style}"><img src="${src}"></div>`;
export const col = (inner, label, style = '') => `<div class="col" style="${style}">${inner}${label ? `<div class="lab">${label}</div>` : ''}</div>`;
/** A panel whose contents shrink to fit. */
export const fitted = (inner, style = '', o = '') => `<div class="panel" style="${o}"><div class="fit" style="${style}">${inner}</div></div>`;
export const kick = (t, badge, size = 34) => `<div class="gname kicker" style="font-size:${size}px">${t}${badge ? `<span class="badge">${badge}</span>` : ''}</div>`;
export const grid = (cols, tiles, style = '') => `<div class="grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr));${style}">${tiles.join('')}</div>`;
/** Portrait post: logo, headline, body, footer. */
export const post = ({ h = 1350, kicker, head, sub, body, foot = SUB, url = 'zolvery.com', size = 76, css }) => ({ w: 1080, h, css, html: `<div class="post">${logo(40)}<div class="hd">${kicker ?? ''}<h1 style="font-size:${size}px">${head}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div><div class="body" data-fit>${body}</div><div class="foot"><span class="pill">${url}</span><span class="muted">${foot}</span></div></div>` });
/** Landscape slide with text on the left. */
export const side = ({ w = 1270, h = 760, kicker, head, sub, extra = '', body, size = 54, left = 400, url, css }) => ({ w, h, css, html: `<div class="side" style="grid-template-columns:${left}px 1fr"><div class="l"><div class="hd">${kicker ?? ''}<h1 style="font-size:${size}px">${head}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}${extra}</div><div class="foot">${logo(32)}${url ? `<span class="pill">${url}</span>` : ''}</div></div><div class="body" data-fit>${body}</div></div>` });
/** Landscape slide with the headline on top. */
export const top = ({ w = 1270, h = 760, head, body, size = 50, right, css }) => ({ w, h, css, html: `<div class="top"><div class="bar"><h1 style="font-size:${size}px">${head}</h1>${right ?? logo(32)}</div><div class="body" data-fit>${body}</div></div>` });

export const phone = (src, w) => `<div class="cardx phone" style="width:${w}px"><img src="${src}"></div>`;
/** A screen `w` px wide in a plain case. Sizes are shares of the screen's short side `k`. */
const cased = (cls, src, w, k, { pad, edge, round }) => `<div class="case ${cls}" style="width:${w + 2 * (pad + edge) * k}px"><div style="padding:${k * pad}px;border-width:${k * edge}px;border-radius:${k * (round + pad + edge)}px"><img src="${src}" style="border-radius:${k * round}px"></div></div>`;
/** A watch screen `w` px wide in a plain case. */
export const watch = (src, w) => cased('wrist', src, w, w, { pad: 0.03, edge: 0.04, round: 0.24 });
/** A recorded iPad screen `w` px wide in a plain case, held whichever way it was recorded. */
export const tablet = (name, w) => { const s = still(name); return cased('tablet', pic(name), w, (w * Math.min(s.w, s.h)) / s.w, { pad: 0.026, edge: 0.006, round: 0.035 }); };
export const arrow = (dir = 'down', s = 56) => `<svg class="arrow" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate(${dir === 'down' ? 90 : 0}deg)"><path d="M4 12h16M13 5l7 7-7 7"/></svg>`;
/** A chat or code block in a rounded card. */
export const block = (html, w, r = 32) => `<div class="cardx" style="width:${w}px;border-radius:${r}px">${html}</div>`;
/** A recorded still in a card exactly `width` px wide. */
export const sized = (name, width, crop, r = 22) => card(pic(name, crop), `width:${width}px;border-radius:${r}px`);
/** The same, fitted inside mw×mh. */
export const fitIn = (name, mw, mh, crop, r = 22) => { const { w, h } = still(name), [, , cw, ch] = crop ?? [0, 0, 1, 1]; return sized(name, Math.min(mw, (mh * w * cw) / (h * ch)), crop, r); };

// ---- Themed ads

export const SIZES = { square: [1080, 1080], portrait: [1080, 1350], story: [1080, 1920] };
/** One board in an ad: a frame of a take. o: { crop, inset, cover, focus, line }. */
export const b = (take, f, o = {}) => ({ take, f, ...o });
/** A themed ad. `arrange` is hero, grid, or rows; `size` is square, portrait, or story. */
export function ad(theme, a) {
  const [w, h] = SIZES[a.size];
  const boards = a.boards.map((x) => {
    const m = meta(x.take);
    return { ...x, src: `/w/${frameFile(x.take, frameOf(m, x.f))}`, crop: cropOf(m, x.crop), slug: m.slug, name: nameOf(m.slug), w: m.clip.width, h: m.clip.height };
  });
  return { w, h, caption: a.copy, stage: { foot: `${COUNT} free games. No ads.`, ...a, boards, theme, layout: 'ad' } };
}

// ---- Chat threads with real link previews, and real source code

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const at = (t) => (t ? ` data-at="${t}"` : '');
const from = (who) => (who ? `<small class="from">${who}</small>` : '');
export const msg = (text, me, t, who) => `<div class="msg${me ? ' me' : ''}"${at(t)}>${from(who)}${text}</div>`;
export const link = (name, me, t, who, site = 'zolvery.com') => {
  const i = info(name);
  return `<div class="link${me ? ' me' : ''}"${at(t)}><img src="${pic(name)}"><div>${from(who)}${esc(i.title)}<span>${esc(i.description)}${site ? ` · ${site}` : ''}</span></div></div>`;
};
export const chat = (who, items) => `<div class="chat"><div class="who">${who}</div>${items.join('')}</div>`;

const paint = (line) => line.replace(/('[^']*'|"[^"]*")|\b(export|const|return|if|else|for|of|import|from|type|let|null|true|false)\b|\b(\d+)\b|([&<])/g,
  (m, s, k, n, e) => (s ? `<span class="s">${esc(s)}</span>` : k ? `<span class="k">${k}</span>` : n ? `<span class="n">${n}</span>` : esc(e)));
/** Lines [from, to] (1-based) of a repo file. */
export function code(file, from, to, o = {}) {
  const lines = readFileSync(`${REPO}/${file}`, 'utf8').split('\n').slice(from - 1, to);
  return `<div class="code"><div class="bar"><span>${o.title ?? file}</span><b>MIT license</b></div><pre style="${o.size ? `font-size:${o.size}px` : ''}">${lines.map((l, i) => `<div${o.t ? at(o.t + i * 0.04) : ''} style="padding-left:${4.6 + (l.length - l.trimStart().length) * 0.6}em;text-indent:-${4.6 + (l.length - l.trimStart().length) * 0.6}em"><i style="margin-right:${(l.length - l.trimStart().length) * 0.6}em">${from + i}</i>${paint(l.trimStart())}</div>`).join('')}</pre></div>`;
}

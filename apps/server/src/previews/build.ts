// Draws each built-in game's link preview picture at build time.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { PREVIEW_SIZE } from 'zolvery/platform';
import { ICON_SIDE } from './files';

const { width: W, height: H } = PREVIEW_SIZE;
const INK = '#161616';
const BRAND = '#3059d4';
const SEATS = ['#7aa2ff', '#ff9a62', '#5fcf95', '#c3a6ff', '#ff9ec4', '#6fd3e0'];

let ready: Promise<void> | undefined;
const load = () =>
  (ready ??= initWasm(
    readFile(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')),
  ));

function render<T>(svg: string, use: (img: ReturnType<InstanceType<typeof Resvg>['render']>) => T) {
  const r = new Resvg(svg, { fitTo: { mode: 'original' } });
  const img = r.render();
  try {
    return use(img);
  } finally {
    img.free();
    r.free();
  }
}

const uri = (type: string, data: string | Uint8Array) =>
  `data:${type};base64,${Buffer.from(data).toString('base64')}`;

const ink = `stroke="${INK}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"`;
const disc = (x: number, y: number, r: number, fill: string) =>
  `<circle cx="${x}" cy="${y + 8}" r="${r}" fill="${INK}"/><circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${ink}/><circle cx="${x}" cy="${y}" r="${r * 0.3}" fill="${INK}"/>`;
const tile = (x: number, y: number, s: number, turn: number, fill: string) =>
  `<g transform="rotate(${turn} ${x} ${y})"><rect x="${x - s / 2}" y="${y - s / 2 + 8}" width="${s}" height="${s}" rx="${s * 0.2}" fill="${INK}"/><rect x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}" rx="${s * 0.2}" fill="${fill}" ${ink}/></g>`;
const die = (x: number, y: number, s: number, turn: number) => {
  const o = s * 0.24;
  const pips = [
    [-o, -o],
    [o, -o],
    [0, 0],
    [-o, o],
    [o, o],
  ]
    .map(([a, b]) => `<circle cx="${x + a}" cy="${y + b}" r="${s * 0.08}" fill="${INK}"/>`)
    .join('');
  return `<g transform="rotate(${turn} ${x} ${y})">${tile(x, y, s, 0, '#fff')}${pips}</g>`;
};

/** Loose pieces beside the middle, where cropping may cut them. */
const scatter = (main: string) => {
  return [
    disc(170, 190, 58, main),
    tile(270, 430, 104, -12, SEATS[1]),
    disc(120, 480, 30, '#fff'),
    die(1030, 420, 124, 10),
    disc(940, 180, 40, SEATS[3]),
    tile(1090, 190, 70, 18, main),
  ].join('');
};

const page = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;

const png = (svg: string) => render(svg, (img) => Buffer.from(img.asPng()));

/** A game's icon on a raised card. Holds no text, which messengers show beside it. */
export async function gameCard(icon: Icon) {
  await load();
  const href = uri(icon.type, icon.data);
  const s = 440;
  const x = (W - s) / 2;
  const y = (H - s) / 2 - 8;
  const art = 340;
  return png(
    page(`<rect width="${W}" height="${H}" fill="#fff"/>
<rect x="${x}" y="${y + 14}" width="${s}" height="${s}" rx="64" fill="${INK}"/>
<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="64" fill="#fff" stroke="${INK}" stroke-width="9"/>
<image href="${href}" x="${(W - art) / 2}" y="${y + (s - art) / 2}" width="${art}" height="${art}"/>`),
  );
}

type Icon = { type: string; data: string | Uint8Array };
/** A game's icon on white, as pixels previews paste in. */
export async function gameIcon(icon: Icon) {
  await load();
  const href = uri(icon.type, icon.data);
  const n = ICON_SIDE;
  const px = render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><rect width="${n}" height="${n}" fill="#fff"/><image href="${href}" width="${n}" height="${n}"/></svg>`,
    (img) => Uint8Array.from(img.pixels),
  );
  const out = Buffer.alloc(n * n * 3);
  for (let i = 0; i < n * n; i++) out.set(px.subarray(i * 4, i * 4 + 3), i * 3);
  return deflateSync(out);
}

/** Zolvery's own picture, with the logo drawn in the middle. */
export async function siteCard() {
  await load();
  const k = 1.15;
  return png(
    page(`<rect width="${W}" height="${H}" fill="${BRAND}"/>
${scatter('#ffd84d')}
<g transform="translate(${W / 2} ${H / 2}) scale(${k}) translate(-243 -254)">
<circle cx="187" cy="215" r="46" fill="none" stroke="#fff" stroke-width="27"/>
<circle cx="324" cy="215" r="32" fill="#fff"/>
<path d="M224 339a104 104 0 0 0 92-55" fill="none" stroke="#fff" stroke-width="27"/>
</g>`),
  );
}

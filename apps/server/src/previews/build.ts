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

/** The icon's main color, or null when it has none. */
function hueOf(href: string): string | null {
  const px = render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><image href="${href}" width="64" height="64"/></svg>`,
    (img) => Uint8Array.from(img.pixels),
  );
  const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
    const hi = Math.max(r, g, b);
    const d = hi - Math.min(r, g, b);
    if (a < 200 || d < 50) continue;
    const h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const bin = bins[Math.floor(h * 2) % 12];
    bin[0] += r;
    bin[1] += g;
    bin[2] += b;
    bin[3]++;
  }
  const [r, g, b, n] = bins.reduce((x, y) => (y[3] > x[3] ? y : x));
  if (n < 20) return null;
  return `#${[r, g, b]
    .map((v) =>
      Math.round(v / n)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

const pale = (hex: string, share: number) =>
  `#${[1, 3, 5]
    .map((i) => Math.round(Number.parseInt(hex.slice(i, i + 2), 16) * share + 255 * (1 - share)))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;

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
const scatter = (main: string, shift: number) => {
  const pick = (i: number) => SEATS[(i + shift) % SEATS.length];
  return [
    disc(170, 190, 58, main),
    tile(270, 430, 104, -12, pick(1)),
    disc(120, 480, 30, '#fff'),
    die(1030, 420, 124, 10),
    disc(940, 180, 40, pick(3)),
    tile(1090, 190, 70, 18, main),
  ].join('');
};

const page = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;

const png = (svg: string) => render(svg, (img) => Buffer.from(img.asPng()));

/** A game's icon on a raised card. Holds no text, which messengers show beside it. */
export async function gameCard(slug: string, icon: Icon) {
  await load();
  const href = uri(icon.type, icon.data);
  const { shift, main } = mainOf(slug, href);
  const s = 440;
  const x = (W - s) / 2;
  const y = (H - s) / 2 - 8;
  const art = 340;
  return png(
    page(`<rect width="${W}" height="${H}" fill="${pale(main, 0.4)}"/>
${scatter(main, shift)}
<rect x="${x}" y="${y + 14}" width="${s}" height="${s}" rx="64" fill="${INK}"/>
<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="64" fill="#fff" stroke="${INK}" stroke-width="9"/>
<image href="${href}" x="${(W - art) / 2}" y="${y + (s - art) / 2}" width="${art}" height="${art}"/>`),
  );
}

type Icon = { type: string; data: string | Uint8Array };
const mainOf = (slug: string, href: string) => {
  const shift = [...slug].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  return { shift, main: hueOf(href) ?? SEATS[shift % SEATS.length] };
};

/** A game's main color, then its icon on white, as pixels previews paste in. */
export async function gameIcon(slug: string, icon: Icon) {
  await load();
  const href = uri(icon.type, icon.data);
  const { main } = mainOf(slug, href);
  const n = ICON_SIDE;
  const px = render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><rect width="${n}" height="${n}" fill="#fff"/><image href="${href}" width="${n}" height="${n}"/></svg>`,
    (img) => Uint8Array.from(img.pixels),
  );
  const out = Buffer.alloc(3 + n * n * 3);
  out.write(main.slice(1), 'hex');
  for (let i = 0; i < n * n; i++) out.set(px.subarray(i * 4, i * 4 + 3), 3 + i * 3);
  return deflateSync(out);
}

/** Zolvery's own picture, with the logo drawn in the middle. */
export async function siteCard() {
  await load();
  const k = 1.15;
  return png(
    page(`<rect width="${W}" height="${H}" fill="${BRAND}"/>
${scatter('#ffd84d', 0)}
<g transform="translate(${W / 2} ${H / 2}) scale(${k}) translate(-243 -254)">
<circle cx="187" cy="215" r="46" fill="none" stroke="#fff" stroke-width="27"/>
<circle cx="324" cy="215" r="32" fill="#fff"/>
<path d="M224 339a104 104 0 0 0 92-55" fill="none" stroke="#fff" stroke-width="27"/>
</g>`),
  );
}

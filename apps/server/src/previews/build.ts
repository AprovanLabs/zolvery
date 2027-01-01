// Draws each built-in game's link preview picture at build time.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { PREVIEW_SIZE } from 'zolvery/platform';
import { encodePixels, encodeSquare, packPixels, unpackPixels } from '../core/png';
import { widgetTile } from './draw';
import { ICON_SIDE } from './files';
import { CROPPED, readLogo } from './logo';

const { width: W, height: H } = PREVIEW_SIZE;
const INK = '#161616';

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

const page = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;

const png = (svg: string) => render(svg, (img) => Buffer.from(img.asPng()));

const rgb = (px: Uint8Array) => {
  const out = Buffer.alloc((px.length / 4) * 3);
  for (let i = 0; i < px.length / 4; i++) out.set(px.subarray(i * 4, i * 4 + 3), i * 3);
  return out;
};

/** An SVG as a PNG. An `opaque` one has no alpha channel, which app stores refuse. */
export async function rasterize(svg: string, opaque = false) {
  await load();
  if (!opaque) return png(svg);
  return render(svg, (img) => encodePixels(rgb(img.pixels), img.width, img.height));
}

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
    (img) => rgb(img.pixels),
  );
  return packPixels(px);
}

/** The PNG of an icon `gameIcon()` drew. */
export const gameIconPng = (packed: Buffer) =>
  encodeSquare(unpackPixels(packed, ICON_SIDE), ICON_SIDE);

/** The widget tile of an icon `gameIcon()` drew, or null when it is too large. */
export const gameTile = (packed: Buffer) => widgetTile(unpackPixels(packed, ICON_SIDE));

/** Zolvery's own picture, with the logo in the middle where cropping leaves it whole. */
export async function siteCard() {
  return rasterize(readLogo().field(W, H, CROPPED));
}

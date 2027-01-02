import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  isWidgetIcon,
  type LinkPreview,
  type MatchSummary,
  PICTURE,
  placePath,
  pngIcon,
  type Sketch,
  type Summarizer,
  sharePath,
  turnPath,
  WIDGET_CONTRACT,
} from 'zolvery/platform';
import { ExecError, type Mini, miniPreview, runMini } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { BOARDS } from '../boards/service';
import { defineFeature, PLAYERS } from '../core/app';
import { builtCatalog, contentDigest } from '../core/catalog';
import { IMMUTABLE } from '../core/http';
import { decodeSquare, encodeSquare, packPixels } from '../core/png';
import { StoreError } from '../core/store';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import pictures from '../pictures';
import { PICTURES, PIXELS_SIDE } from '../pictures/service';
import tables from '../tables';
import { atTable, rally } from '../tables/testing';
import previews, { BOARD_ART, withTags } from '.';
import { figureArt, gameArt, gameCard, gameIcon, gameIconPng, gameTile, siteCard } from './build';
import { BADGE_CORNER, drawPlace, drawSummary, facesFor } from './draw';
import {
  ART_SIDE,
  GAME_ART,
  GAME_CARD,
  GAME_ICON,
  GAME_ICON_PNG,
  GAME_TILE,
  ICON_SIDE,
} from './files';
import { placeWording, summarizePlace } from './place';
import { artImage, drawPicture } from './scene';
import { aside, wording } from './summary';
import { drawableText } from './text';

const shell = defineFeature({
  name: 'shell',
  setup({ config }) {
    mkdirSync(join(config.distDir, 'web'));
    mkdirSync(join(config.distDir, 'games'));
    writeFileSync(join(config.distDir, 'web/index.html'), '<head><title>Zolvery</title></head>');
    writeFileSync(join(config.distDir, 'games/card.png'), 'site');
  },
});

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
let seen: unknown[];
let version: string;
const summary: Summarizer = (v, { seq }) => {
  seen.push(v);
  return {
    scores: v.n,
    unit: 'points',
    note: `${seq} played`,
    board: {
      rows: 1,
      cols: 2,
      cells: v.n.map((n: number, seat: number) => ({ piece: n ? { seat } : undefined })),
    },
  };
};
beforeEach(async () => {
  seen = [];
  const odd = defineGame({ ...rally, name: 'Odd "$&" <b>' } as any);
  a = await arena({ odd }, ['ann', 'bob', 'cy'], [shell, tables, moderation, pictures, previews]);
  version = (await a.publish('rally', rally, summary)).version;
  t = atTable(a);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await a.close();
});

const preview = async (path: string, who: string | null = null): Promise<LinkPreview> =>
  (await a.as(who)(`/preview?path=${encodeURIComponent(path)}`)).body;
const fetchPath = (url: string, init?: RequestInit) => {
  const u = new URL(url, a.url);
  return fetch(a.url + u.pathname + u.search, init);
};
const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];
const picture = async (url: string, init?: RequestInit) => {
  const res = await fetchPath(url, init);
  expect(res.headers.get('content-type')).toBe('image/png');
  const png = Buffer.from(await res.arrayBuffer());
  expect(size(png)).toEqual([1200, 630]);
  return png;
};

it('says who plays a game for a group in one room', async () => {
  await a.publish(
    'circle',
    defineGame({
      name: 'Circle',
      description: 'Act it out.',
      group: { players: [4, 10], scoring: ['teams'] },
      setup: () => 0,
      moves: { go: () => 1 },
      end: (s) => (s ? { winners: [0] } : null),
    }),
  );
  expect((await preview('/play/circle')).description).toBe(
    'In person · Team · 4–10 players · Act it out.',
  );
});

it('describes games and escapes what they say', async () => {
  expect(await preview('/play/rally')).toMatchObject({
    kind: 'game',
    title: 'Rally',
    description: 'Take turns counting up.',
    image: { width: 1200, height: 630 },
  });
  const html = await (await fetchPath('/play/odd')).text();
  expect(html).toContain('<meta property="og:title" content="Odd &quot;$&amp;&quot; &lt;b&gt;" />');
  expect(html).toContain('og:image');
  expect(await (await fetchPath('/')).text()).toContain('content="Zolvery"');
  expect(await (await fetchPath('/embed/rally')).text()).not.toContain('og:');
  expect((await fetchPath('/', { method: 'HEAD' })).status).toBe(200);
  expect((await a.as(null)('/preview?path=//evil.test/x')).status).toBe(400);
});

it('follows a table turn by turn and draws only what spectators see', async () => {
  const x = await t.open('ann', { pace: 'live' });
  expect(x.id).toMatch(/^[0-9A-Za-z]{10}$/);
  const waiting = await preview(`/t/${x.id}`);
  expect(waiting).toMatchObject({
    kind: 'table',
    title: 'Play Rally with Ann',
    description: 'Tap to join',
    summary: { phase: 'invite', host: 'Ann', players: [{ name: 'Ann' }] },
  });
  await picture(waiting.image.url);

  const on = (await t.act('bob', x, 'join')).body;
  await t.move('ann', on);
  const path = sharePath(x.id, on.match.id, 1);
  const p = await preview(path, 'bob');
  expect(p).toMatchObject({
    title: "Bob's turn · Rally",
    description: 'Ann 1–0 Bob · 1 played',
    summary: {
      game: 'Rally',
      phase: 'playing',
      players: [
        { name: 'Ann', score: 1 },
        { name: 'Bob', score: 0, turn: true },
      ],
      moves: 1,
      unit: 'points',
    },
  });
  expect(p.url.endsWith(path)).toBe(true);
  expect(JSON.stringify(p)).not.toContain('hidden-hand');

  const long = turnPath(x.id, on.match.id, 1);
  expect(await preview(long)).toEqual({ ...p, url: new URL(long, p.url).href });

  await picture(p.image.url, { headers: { cookie: a.cookies.ann } });
  expect((await fetchPath(p.image.url)).headers.get('cache-control')).toContain('max-age');
  expect(seen).toEqual([{ n: [1, 0], mine: null }]);

  for (const at of [path, long]) {
    const page = await fetchPath(at);
    expect(page.headers.get('x-robots-tag')).toBe('noindex');
    const html = await page.text();
    expect(html).toContain('<title>Bob&#39;s turn · Rally</title>');
    expect(html).toContain(`content="${new URL(at, p.url).href}"`);
  }

  await t.act('bob', on, 'forfeit', { match: on.match.id });
  const end = await preview(path);
  expect(end).toMatchObject({
    title: 'Ann won · Rally',
    description: 'Ann 1–0 Bob · Bob forfeited',
    summary: { phase: 'over', result: { winners: [0], forfeit: 1 } },
  });
  expect(end.image.url).not.toBe(p.image.url);
  expect((await fetchPath(p.image.url)).headers.get('cache-control')).toBe('no-cache');
});

it('shows nothing particular for private, hidden, and missing games', async () => {
  const x = await t.started();
  const g = (await a.app.catalog.get('rally'))!;
  for (const flag of ['private', 'hidden'] as const) {
    g[flag] = true;
    g.ownerId = a.ids.ann;
    expect((await preview('/play/rally', 'ann')).kind).toBe('site');
    expect((await preview(`/table/${x.id}`, 'ann')).kind).toBe('site');
    expect((await preview(`/t/${x.id}`, 'ann')).kind).toBe('site');
    expect((await fetchPath(`/preview/table/${x.id}/a.png`)).status).toBe(404);
    delete g[flag];
  }
  expect(seen).toEqual([]);
  expect((await preview('/table/nope')).kind).toBe('site');
  expect((await preview('/t/nope')).kind).toBe('site');
  expect((await preview('/play/nope')).kind).toBe('site');
  expect((await fetchPath(`/preview/game/${'0'.repeat(32)}.png`)).status).toBe(404);
});

it('draws every table, with or without a summary from its game', async () => {
  const x = await t.started({ game: 'odd' });
  const dir = join(a.app.config.distDir, 'games', (await a.app.catalog.get('odd'))!.version);
  mkdirSync(dir);
  writeFileSync(join(dir, GAME_ICON), await gameIcon(icon));
  const p = await preview(`/t/${x.id}`);
  expect(p).toMatchObject({ title: `Ann's turn · Odd "$&" <b>`, description: 'Ann vs Bob' });
  await picture(p.image.url);

  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await a.publish('rally', rally, () => ({ scores: [1] }));
  const y = await t.started();
  const broken = await preview(`/t/${y.id}`);
  expect(broken.description).toBe('Ann vs Bob');
  await picture(broken.image.url);
  expect(logged).toHaveBeenCalledOnce();
});

it('asks for a summary again after the database was out of reach', async () => {
  const x = await t.started();
  await t.move('ann', x);
  const m = a.app.services.get(MATCHES);
  vi.spyOn(m, 'summarize').mockRejectedValueOnce(new StoreError('unavailable', 'away'));
  expect((await preview(`/t/${x.id}`)).description).not.toContain('1 played');
  expect((await preview(`/t/${x.id}`)).description).toContain('1 played');
});

const rolled: Mini = {
  view: (v, ctx) => {
    seen.push({ ...v, watching: ctx.watching });
    return { parts: [{ dice: { dice: v.n[0] > 1 ? [] : [2, 3, 5] } }] };
  },
};

it("draws the part of a game's mini view that the build chose", async () => {
  const g = await a.publish('rally', rally, summary, undefined, rolled);
  g.ownerId = null;
  g.playerContent = {};
  const x = await t.started();
  const plain = await preview(`/t/${x.id}`);
  const before = await picture(plain.image.url);

  a.app.catalog.preview = (v) => (v === g.version ? 'dice' : undefined);
  await t.move('ann', x);
  seen = [];
  const p = await preview(`/t/${x.id}`);
  expect(p.description).toBe('Ann 1–0 Bob · 1 played');
  expect(seen).toEqual([
    { n: [1, 0], mine: null },
    { n: [1, 0], mine: null, watching: true },
  ]);
  const drawn = await picture(p.image.url);
  expect(drawn.equals(before)).toBe(false);

  // Games where players write freely keep the summary's board.
  g.playerContent = { words: 'free' };
  const kept = await preview(`/t/${x.id}`);
  expect(kept.image.url).not.toBe(p.image.url);
  expect((await picture(kept.image.url)).equals(drawn)).toBe(false);
  g.playerContent = {};
  expect((await preview(`/t/${x.id}`)).image.url).toBe(p.image.url);

  // With nothing to draw, the summary's board stands in.
  await t.move('bob', x);
  await t.move('ann', x);
  const empty = await preview(`/t/${x.id}`);
  await picture(empty.image.url);
  a.app.catalog.preview = undefined;
  expect((await preview(`/t/${x.id}`)).image.url).toBe(empty.image.url);
});

it('asks for a mini view again when the rules were busy', async () => {
  const g = await a.publish('rally', rally, summary, undefined, rolled);
  g.ownerId = null;
  g.playerContent = {};
  a.app.catalog.preview = () => 'dice';
  const x = await t.started();
  await t.move('ann', x);
  vi.spyOn(a.app.services.get(MATCHES), 'preview').mockRejectedValueOnce(
    new ExecError('busy', 'Busy'),
  );
  expect((await preview(`/t/${x.id}`)).description).not.toContain('1 played');
  expect((await preview(`/t/${x.id}`)).description).toContain('1 played');
});

it('names pictures anew when only the icon changes', async () => {
  const x = await t.started({ game: 'odd' });
  const y = await t.started();
  const v = (await a.app.catalog.get('odd'))!.version;
  const dir = join(a.app.config.distDir, 'games', v);
  mkdirSync(dir);
  writeFileSync(join(dir, GAME_CARD), await gameCard(icon));
  const draw = async (digest: string) => {
    a.app.catalog.icon = async () => ({ ...icon, digest });
    return [
      (await preview('/play/odd')).image.url,
      (await preview(`/t/${x.id}`)).image.url,
      (await preview(`/t/${y.id}`)).image.url,
    ];
  };
  const [card, table, boarded] = await draw('a'.repeat(16));
  expect(card).toContain(`/preview/game/${v}-${'a'.repeat(16)}.png`);
  expect((await fetchPath(card)).headers.get('cache-control')).toBe(IMMUTABLE);
  const [next, later, redrawn] = await draw('b'.repeat(16));
  expect(redrawn).not.toBe(boarded);
  expect(next).not.toBe(card);
  expect(later).not.toBe(table);
  for (const old of [card, `/preview/game/${v}.png`])
    expect((await fetchPath(old)).headers.get('cache-control')).toBe('no-cache');
});

it("serves a game's icon as a PNG", async () => {
  const v = (await a.app.catalog.get('odd'))!.version;
  const digest = 'c'.repeat(16);
  const path = pngIcon({ version: v, icon: `/g/${v}/icon/${digest}` })!;
  expect((await fetchPath(path)).status).toBe(404);
  const dir = join(a.app.config.distDir, 'games', v);
  mkdirSync(dir);
  writeFileSync(join(dir, GAME_ICON_PNG), gameIconPng(await gameIcon(icon)));
  a.app.catalog.icon = async () => ({ ...icon, digest });
  const res = await fetchPath(path);
  expect(res.headers.get('content-type')).toBe('image/png');
  expect(res.headers.get('cache-control')).toBe(IMMUTABLE);
  expect(decodeSquare(Buffer.from(await res.arrayBuffer()), ICON_SIDE)).not.toBeNull();
});

it("lays the pictures in a game's art folder over mini pictures", async () => {
  const draw = a.app.services.get(BOARD_ART);
  const v = (await a.app.catalog.get('odd'))!.version;
  const dir = join(a.app.config.distDir, 'games', v, GAME_ART);
  mkdirSync(dir, { recursive: true });
  const data = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="4" height="8" fill="#f00" fill-opacity="0.5"/></svg>`;
  writeFileSync(join(dir, 'half.rgba'), await gameArt({ type: 'image/svg+xml', data }));
  const at = async (image: string, x: number, alpha?: number, fill?: string) => {
    const marks = [
      { fill: '#000000', width: 0, paths: [], box: [0, 0, 32, 32, 0] as const },
      { image, fill, width: 0, paths: [], box: [0, 0, 32, 32, 0] as const, alpha },
    ];
    const png = await draw.picture({ marks: marks as any, w: 32, h: 32 }, 1, { icon: v });
    const px = decodeSquare(png, 32)!;
    return [...px.subarray((16 * 32 + x) * 3, (16 * 32 + x) * 3 + 3)];
  };
  const [r, g, b] = await at('art:half', 4);
  expect(Math.abs(r - 128)).toBeLessThan(4);
  expect([g, b]).toEqual([0, 0]);
  expect(await at('art:half', 28)).toEqual([0, 0, 0]);
  expect(Math.abs((await at('art:half', 4, 0.5))[0] - 64)).toBeLessThan(4);
  expect(await at('art:none', 4)).toEqual([0, 0, 0]);
  expect(await at('art:../half', 4)).toEqual([0, 0, 0]);
  const blank = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"/>';
  await expect(gameArt({ type: 'image/svg+xml', data: blank })).rejects.toThrow('empty');
  await expect(gameArt({ type: 'image/svg+xml', data: blank, tinted: {} })).rejects.toThrow(
    'empty',
  );
  // What an SVG paints in currentColor takes the color asked for.
  const two = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" color="#fa0"><rect width="4" height="8" fill="currentColor"/><rect x="4" width="4" height="8" fill="#0f0"/></svg>`;
  writeFileSync(
    join(dir, 'two.rgba'),
    await gameArt({ type: 'image/svg+xml', data: two, tinted: {} }),
  );
  expect(await at('art:two', 4, undefined, '#0000ff')).toEqual([0, 0, 255]);
  expect(await at('art:two', 28, undefined, '#0000ff')).toEqual([0, 255, 0]);
});

it("fills the body of the kit's figures with the color asked for", async () => {
  const draw = a.app.services.get(BOARD_ART);
  const dir = join(a.app.config.distDir, 'games', GAME_ART);
  mkdirSync(dir, { recursive: true });
  const figures = new Map(await figureArt());
  writeFileSync(join(dir, 'square.rgba'), figures.get('square')!);
  const at = async (fill: string) => {
    const box = [0, 0, 32, 32, 0];
    const marks = [{ image: 'figure:square', fill, width: 0, paths: [], box }];
    const px = decodeSquare(await draw.picture({ marks: marks as any, w: 32, h: 32 }, 1), 32)!;
    const px1 = (x: number, y: number) => [...px.subarray((y * 32 + x) * 3, (y * 32 + x) * 3 + 3)];
    return [px1(16, 16), px1(1, 1)];
  };
  expect(await at('#ff0000')).toEqual([
    [255, 0, 0],
    [255, 255, 255],
  ]);
  expect((await at('#0000ff'))[0]).toEqual([0, 0, 255]);
});

it("fills an animal's fur and mixes its lighter fur with paper", async () => {
  const draw = a.app.services.get(BOARD_ART);
  const dir = join(a.app.config.distDir, 'games', GAME_ART);
  mkdirSync(dir, { recursive: true });
  const figures = new Map(await figureArt());
  writeFileSync(join(dir, 'happy-bear.rgba'), figures.get('happy-bear')!);
  const marks = [
    { image: 'figure:happy-bear', fill: '#0000ff', width: 0, paths: [], box: [0, 0, 48, 48, 0] },
  ];
  const px = decodeSquare(await draw.picture({ marks: marks as any, w: 48, h: 48 }, 1), 48)!;
  const at = (x: number, y: number) => [...px.subarray((y * 48 + x) * 3, (y * 48 + x) * 3 + 3)];
  expect(at(24, 16)).toEqual([0, 0, 255]);
  // Beside the nose, on the muzzle.
  const [r, , b] = at(18, 34);
  expect(Math.abs(r - 255 * 0.65)).toBeLessThan(12);
  expect(b).toBeGreaterThan(245);
});

it('keeps pictures apart when their resized copies outgrow the room for them', () => {
  const solid = (v: number) =>
    artImage(packPixels(Buffer.alloc(ART_SIDE * ART_SIDE * 4, Buffer.from([v, 0, 255 - v, 255]))));
  const all = Array.from({ length: 12 }, (_, i) => ({ v: i * 20, img: solid(i * 20) }));
  const at = (i: number, side: number) => {
    const { v, img } = all[i];
    const marks = [{ image: 'art:a', width: 0, paths: [], box: [0, 0, side, side, 0] }];
    const px = decodeSquare(
      drawPicture(marks as any, side, side, 1, new Map([['art:a', img]])),
      side,
    )!;
    expect([...px.subarray(0, 3), ...px.subarray(px.length - 3)]).toEqual([
      v,
      0,
      255 - v,
      v,
      0,
      255 - v,
    ]);
  };
  for (let lap = 0; lap < 3; lap++)
    for (let i = 0; i < all.length; i++) {
      at(i, 150 + ((i * 7 + lap * 13) % 60));
      at((i + 5) % all.length, ART_SIDE);
      at(0, 100);
    }
  at(3, 300);
});

it('serves icon tiles for widgets, named by their contents', async () => {
  const { tile } = a.app.services.get(BOARD_ART);
  const v = (await a.app.catalog.get('odd'))!.version;
  const plain = await tile({ version: v });
  expect(plain).toBe(await tile('plain'));
  const dir = join(a.app.config.distDir, 'games', v);
  mkdirSync(dir);
  writeFileSync(join(dir, GAME_ICON), await gameIcon(icon));
  const own = await tile({ version: v });
  expect(own).toContain(`/preview/tile/${v}-`);
  const all = [own, plain, await tile('latest')];
  expect(new Set(all.map((p) => p.split('-')[1])).size).toBe(3);
  for (const path of all) {
    expect(isWidgetIcon(path)).toBe(true);
    const res = await fetchPath(path);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe(IMMUTABLE);
    const png = Buffer.from(await res.arrayBuffer());
    const n = WIDGET_CONTRACT.icon;
    expect(size(png)).toEqual([n, n]);
    expect(png[25]).toBe(6);
    expect(png.length).toBeLessThan(WIDGET_CONTRACT.iconBytes);
    expect(decodeSquare(png, n)).not.toBeNull();
  }
  // The game's art shows in the middle.
  const n = WIDGET_CONTRACT.icon;
  const px = decodeSquare(Buffer.from(await (await fetchPath(own)).arrayBuffer()), n)!;
  const mid = ((n / 2) * n + n / 2) * 3;
  expect([...px.subarray(mid, mid + 3)]).toEqual([0xee, 0x33, 0x33]);
  // The latest match's drawing is black and white, inside the box a game's art takes.
  const latest = decodeSquare(Buffer.from(await (await fetchPath(all[2])).arrayBuffer()), n)!;
  let [inked, tinted, reach] = [0, 0, 0];
  for (let y = 20; y < n - 20; y++)
    for (let x = 20; x < n - 20; x++) {
      const i = (y * n + x) * 3;
      const [r, g, b] = latest.subarray(i, i + 3);
      tinted = Math.max(tinted, Math.abs(r - g), Math.abs(g - b));
      if (r > 128) continue;
      inked++;
      reach = Math.max(reach, Math.abs(x - n / 2), Math.abs(y - n / 2));
    }
  expect(tinted).toBe(0);
  expect(inked).toBeGreaterThan(n * n * 0.08);
  expect(reach).toBeLessThan(n * 0.35);
  expect((await fetchPath(`/preview/tile/${v}.png`)).headers.get('cache-control')).toBe('no-cache');
  for (const bad of [`${'0'.repeat(32)}-a.png`, 'other-a.png', 'plain', 'plain-a-b.png'])
    expect((await fetchPath(`/preview/tile/${bad}`)).status).toBe(404);
  // A game taken down loses its tile, kept or not.
  a.app.catalog.files = { urls: async () => ({}) as any, open: () => null };
  expect((await fetchPath(own)).status).toBe(404);
});

it('serves the icon tiles the build drew, and draws any that are missing', async () => {
  const { tile } = a.app.services.get(BOARD_ART);
  const g = (await a.app.catalog.get('odd'))!;
  const v = g.version;
  const root = join(a.app.config.distDir, 'games');
  const dir = join(root, v);
  mkdirSync(dir);
  const pixels = await gameIcon(icon);
  const png = gameTile(pixels)!;
  const digest = contentDigest('image/png', png);
  writeFileSync(join(dir, GAME_TILE), png);
  writeFileSync(join(root, 'index.json'), JSON.stringify([{ ...g, iconType: null, tile: digest }]));
  const built = await builtCatalog(root, null);
  a.app.catalog.tile = built.tile;

  // With no pixels to draw from, only the built tile can answer.
  const own = await tile({ version: v });
  expect(own).toBe(`/preview/tile/${v}-${digest}.png`);
  const res = await fetchPath(own);
  expect(res.headers.get('content-type')).toBe('image/png');
  expect(res.headers.get('cache-control')).toBe(IMMUTABLE);
  expect(Buffer.from(await res.arrayBuffer()).equals(png)).toBe(true);
  expect((await fetchPath(`/preview/tile/${v}.png`)).headers.get('cache-control')).toBe('no-cache');

  // Drawn here, the tile is the same.
  writeFileSync(join(dir, GAME_ICON), pixels);
  rmSync(join(dir, GAME_TILE));
  a.app.catalog.tile = undefined;
  expect(await tile({ version: v })).toBe(own);
  expect(Buffer.from(await (await fetchPath(own)).arrayBuffer()).equals(png)).toBe(true);

  a.app.catalog.tile = built.tile;
  writeFileSync(join(dir, GAME_TILE), png);
  a.app.catalog.files = { urls: async () => ({}) as any, open: () => null };
  expect((await fetchPath(own)).status).toBe(404);
  expect(await tile({ version: v })).toBe(await tile('plain'));
});

it("names Zolvery's own picture by its contents", async () => {
  const card = (await preview('/')).image.url;
  expect(card).toMatch(/\/preview\/site\/[0-9a-f]{16}\.png$/);
  expect((await preview('/play/rally')).image.url).toBe(card);
  expect((await fetchPath(card)).headers.get('cache-control')).toBe(IMMUTABLE);
  for (const old of ['/preview/site.png', `/preview/site/${'0'.repeat(16)}.png`]) {
    const res = await fetchPath(old);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(await res.text()).toBe('site');
  }
  expect((await fetchPath('/preview/site/x')).status).toBe(404);
});

it('keeps open matches when only the summary changes', async () => {
  const x = await t.started();
  const next = await a.publish('rally', rally, () => ({ scores: [7, 8] }));
  const rules = a.app.catalog.rules;
  const matches = a.app.services.get(MATCHES);
  await matches.carryOver();
  a.app.catalog.rules = async (v) =>
    v === version ? null : v === next.version ? (await rules(v))!.replace(v, version) : rules(v);
  await matches.carryOver();
  expect((await t.see('ann', x)).match).toMatchObject({ id: x.match!.id, version: next.version });
  expect((await preview(`/t/${x.id}`)).description).toBe('Ann 7–8 Bob');
});

/** A game with one daily leaderboard. */
async function quizBoard() {
  const quiz = defineGame({
    name: 'Quiz',
    setup: () => ({ n: 0 }),
    moves: { go: (s: { n: number }) => void s.n++ },
    end: (s: { n: number }) => (s.n ? { winners: [0] } : null),
    boards: { best: { title: 'Best', period: 'day', score: () => 1 } },
  } as any);
  const g = await a.publish('quiz', quiz);
  const boards = a.app.services.get(BOARDS);
  const day = '2026-03-04';
  const put = async (player: string, value: number) =>
    boards.record({
      game: 'quiz',
      match: 'm',
      manifest: g.manifest,
      day,
      durationMs: 1000,
      entries: [
        { board: 'best', seat: 0, kind: 'score', value, tiebreak: 0, player, name: player },
      ],
    });
  return { g, day, put };
}

it('previews a place near the top of a public leaderboard', async () => {
  const { g, day, put } = await quizBoard();
  await put(a.ids.ann, 90);
  await put(a.ids.bob, 80);
  const path = placePath({ game: 'quiz', board: 'best', player: a.ids.bob, day });
  const p = await preview(path);
  expect(p).toMatchObject({
    kind: 'place',
    title: 'Bob is 2nd in Quiz',
    description: '#2 of 2 players · Best: 80 · Mar 4, 2026',
  });
  expect(p.url.endsWith(path)).toBe(true);
  await picture(p.image.url);
  const page = await fetchPath(path);
  expect(page.headers.get('x-robots-tag')).toBe('noindex');
  expect(await page.text()).toContain('<meta name="robots" content="noindex" />');

  expect((await preview('/boards/quiz?board=best')).kind).toBe('game');
  expect((await preview(path.replace('best', 'nope'))).kind).toBe('game');
  g.private = true;
  expect((await preview(path)).kind).toBe('site');
  expect((await fetchPath(p.image.url)).status).toBe(404);
  delete g.private;

  for (let i = 0; i < 4; i++) await put(`other${i}`, 100 + i);
  expect((await preview(path)).kind).toBe('game');
  expect((await fetchPath(p.image.url)).status).toBe(404);
});

const cards = {
  "a top place's": async () => {
    const { day, put } = await quizBoard();
    await put(a.ids.bob, 80);
    return placePath({ game: 'quiz', board: 'best', player: a.ids.bob, day });
  },
  "an invitation's": async () => sharePath((await t.open('bob')).id),
  "a first move's": async () => {
    const x = await t.open('bob', { players: 2 });
    await t.move('bob', x);
    return sharePath(x.id, x.match!.id, 1);
  },
  "a later move's": async () => {
    const x = await t.started();
    await t.move('ann', x);
    await t.move('bob', x);
    return sharePath(x.id, x.match!.id, 2);
  },
};
it.each(Object.keys(cards) as (keyof typeof cards)[])(
  'draws only a public profile picture on %s card',
  async (card) => {
    const path = await cards[card]();
    const now = async () => (await preview(path)).image.url;
    const upload = async (v: number): Promise<string> => {
      const image = encodeSquare(Buffer.alloc(PICTURE.side ** 2 * 3, v), PICTURE.side);
      return (await a.as('bob')('/account/picture', { image: image.toString('base64') })).body
        .picture;
    };
    const svc = a.app.services.get(PICTURES);

    const bare = await now();
    const plain = await picture(bare);
    expect((await fetchPath(bare)).headers.get('cache-control')).toBe('public, max-age=86400');

    await upload(60);
    const first = await now();
    expect(first).not.toBe(bare);
    const res = await fetchPath(first);
    expect(res.headers.get('cache-control')).toBe('private, max-age=600');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    const shown = Buffer.from(await res.arrayBuffer());
    expect(shown.equals(plain)).toBe(false);

    // Someone who blocked the player gets the initial.
    await a.as('cy')(`/blocks/${a.ids.bob}`, { blocked: true });
    expect((await picture(first, { headers: { cookie: a.cookies.cy } })).equals(plain)).toBe(true);

    // A picture that can't be read for now isn't kept as missing.
    const id = await upload(120);
    const second = await now();
    expect(second).not.toBe(first);
    vi.spyOn(svc, 'pixels').mockResolvedValueOnce(null);
    const late = await fetchPath(second);
    expect(late.headers.get('cache-control')).toBe('no-cache');
    expect(Buffer.from(await late.arrayBuffer()).equals(plain)).toBe(true);
    expect((await fetchPath(second)).headers.get('cache-control')).toBe('private, max-age=600');

    await svc.setHidden(id, true);
    expect(await now()).toBe(bare);
    expect((await picture(second)).equals(plain)).toBe(true);
    await svc.setHidden(id, false);
    expect(await now()).toBe(second);

    await a.as('bob')('/account/picture/remove', {});
    expect(await now()).toBe(bare);
    expect((await picture(second)).equals(plain)).toBe(true);

    // Last, since hiding a player also takes them away from tables.
    await upload(120);
    const third = await now();
    expect(third).not.toBe(bare);
    await a.app.services.get(PLAYERS).setHidden(a.ids.bob, true);
    expect(await now()).not.toBe(third);
  },
);

it('still previews a table when profile pictures are out of reach', async () => {
  const x = await t.started();
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(a.app.services.get(PICTURES), 'of').mockRejectedValue(
    new StoreError('unavailable', 'away'),
  );
  const p = await preview(`/t/${x.id}`);
  expect(p.kind).toBe('table');
  await picture(p.image.url);
  expect((await fetchPath(p.image.url)).headers.get('cache-control')).toBe('no-cache');
  expect(logged).toHaveBeenCalled();
});

it('words and draws every top place', () => {
  const board = {
    id: 'b',
    title: 'Fastest solve',
    kind: 'score',
    period: 'week',
    format: 'duration',
  };
  const one = summarizePlace(
    'Grid',
    board as any,
    { rank: 1, player: 'p', name: 'Ada', value: 252_000 },
    1,
    '2026-12-31',
  );
  expect(placeWording(one)).toEqual({
    title: 'Ada is 1st in Grid',
    description: 'Fastest solve: 4:12 · Week of Dec 28, 2026',
  });
  const art = new Uint8Array(ICON_SIDE ** 2 * 3);
  // Noise is the worst a photo can compress.
  const noise = randomBytes(PIXELS_SIDE ** 2 * 3);
  for (let rank = 1; rank <= 5; rank++) {
    const png = drawPlace(
      { ...one, rank, total: 123456, player: rank > 3 ? 'Ada' : '李雷', time: '1:05' },
      rank % 2 ? art : null,
      rank % 3 ? noise : null,
    );
    expect(size(png)).toEqual([1200, 630]);
    expect(png.length).toBeLessThan(300_000);
  }
});

it('leaves pages without a title alone', async () => {
  expect(withTags('app', await preview('/'))).toBe('app');
});

const icon = {
  type: 'image/svg+xml',
  data: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#e33"/></svg>',
};

it('draws cards small enough for messengers', async () => {
  for (const png of [await siteCard(), await gameCard(icon)]) {
    expect(size(png)).toEqual([1200, 630]);
    expect(png.length).toBeLessThan(300_000);
  }
});

const table = (n: number, o: Partial<MatchSummary> = {}, scores = true): MatchSummary => ({
  game: 'A Rather Long Name for a Game',
  host: 'Ada',
  phase: 'playing',
  moves: 12,
  unit: 'points',
  players: Array.from({ length: n }, (_, i) => ({
    name: ['Ada', 'Bartholomew Featherstonehaugh', '李雷', 'Zoë 🎲'][i % 4],
    ...(scores ? { score: i * 1234.5 - 10 } : {}),
    ...(i === 1 ? { turn: true as const } : {}),
  })),
  ...o,
});
const over = (n: number, winners: number[], label?: string, scores = true): MatchSummary => {
  const s = table(n, { phase: 'over', result: { winners, label } }, scores);
  s.players = s.players.map(({ turn: _, ...p }, i) =>
    winners.includes(i) ? { ...p, won: true } : p,
  );
  return s;
};
const grid = (rows: number, cols: number, look?: Sketch['look']): Sketch => ({
  rows,
  cols,
  look,
  cells: Array.from({ length: rows * cols }, (_, i) =>
    i % 4 ? null : { piece: { seat: (i / 4) % 2, label: i % 3 ? '10' : undefined } },
  ),
});

it('draws every layout', () => {
  const art = new Uint8Array(ICON_SIDE ** 2 * 3);
  const noise = randomBytes(PIXELS_SIDE ** 2 * 3);
  const cases: [MatchSummary, Sketch | null][] = [
    [table(1, { phase: 'invite', moves: 0 }), null],
    [table(0, { phase: 'ended' }), null],
    [table(2), null],
    [table(2, {}, false), null],
    [over(2, [0]), null],
    [over(2, [0], undefined, false), null],
    [table(4), null],
    [over(8, [1, 2], 'The town wins'), null],
    [table(2), grid(20, 20, 'framed')],
    [over(5, []), grid(6, 6, 'checkered')],
    [over(4, [1]), grid(2, 8, 'holes')],
    [table(2, {}, false), grid(3, 3)],
    [table(4, { phase: 'invite', moves: 0 }), null],
    [table(2, { note: 'Round 3 of 5' }), grid(2, 8, 'holes')],
  ];
  for (const [s, b] of cases) {
    const png = drawSummary(s, b, art);
    expect(size(png)).toEqual([1200, 630]);
    expect(cornerClear(png)).toBe(true);
    expect(png.length).toBeLessThan(300_000);
    const faces: (Uint8Array | null)[] = [];
    for (const i of facesFor(s, b, 0, [0], () => true)) faces[i] = noise;
    const faced = drawSummary(s, b, art, { faces, host: 0 });
    expect(faced.equals(png)).toBe(s.players.length === 0);
    expect(faced.length).toBeLessThan(300_000);
  }
});

it('draws mini views in both layouts', async () => {
  const m = await play(rally, { daily: false, seats: 2 });
  const view = (rows: number, cols: number, n: number) => {
    const cells = Array.from({ length: rows * cols }, (_, i) => ({ piece: { seat: i % 2 } }));
    const sides = [{ tone: 'dark' as const }, { tone: 'light' as const }];
    const shown = runMini(
      {
        view: () => ({
          parts: [{ grid: { rows, cols, cells } }],
          sides: n === 2 ? sides : undefined,
        }),
      },
      m.match,
      null,
      0,
      { watching: true },
    );
    return miniPreview(shown, n, true)!;
  };
  const art = new Uint8Array(ICON_SIDE ** 2 * 3);
  for (const [s, v] of [
    [table(2), view(6, 6, 2)],
    [over(2, [0]), view(2, 8, 2)],
    [table(8), view(2, 8, 8)],
  ] as const) {
    const png = drawSummary(s, v, art);
    expect(size(png)).toEqual([1200, 630]);
    expect(cornerClear(png)).toBe(true);
    expect(png.length).toBeLessThan(300_000);
    expect(png.equals(drawSummary(s, null, art))).toBe(false);
  }
  expect(view(2, 8, 2).wide).toBe(true);
});

it('loads a few profile pictures, the sender first', () => {
  const all = () => true;
  expect(facesFor(table(8), null, 2, [6], all)).toEqual([6, 2, 1, 0]);
  expect(facesFor(table(8), grid(3, 3), 0, [0], (i) => i > 5)).toEqual([6, 7]);
  expect(facesFor(table(3, { phase: 'invite', moves: 0 }), null, 1, [1], all)).toEqual([1]);
  expect(facesFor(table(0, { phase: 'ended' }), null, -1, [-1], all)).toEqual([]);
});

const pixels = (png: Buffer) => inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));

/** Whether the corner that Messages covers is left blank. */
function cornerClear(png: Buffer) {
  const px = pixels(png);
  for (let y = 0; y < BADGE_CORNER.h; y++)
    if (px.subarray(y * 3601 + 1, y * 3601 + 1 + BADGE_CORNER.w * 3).some((v) => v !== px[1]))
      return false;
  return true;
}

/** Whether any pixel of a drawn picture has a hue. */
function colorful(png: Buffer) {
  const px = pixels(png);
  for (let y = 0; y < 630; y++)
    for (let x = 0; x < 1200; x++) {
      const at = y * 3601 + 1 + x * 3;
      const [r, g, b] = [px[at], px[at + 1], px[at + 2]];
      if (Math.max(r, g, b) - Math.min(r, g, b) > 12) return true;
    }
  return false;
}

it('keeps color for players and outcomes', () => {
  const open = { name: 'Open seat', score: 0, open: true as const, turn: true as const };
  const empty: Sketch = { rows: 2, cols: 2, accent: 'lilac', cells: [null, null, null, null] };
  const alone = table(1, { phase: 'invite', players: [open] });
  expect(colorful(drawSummary(alone, empty, null))).toBe(false);
  expect(colorful(drawSummary({ ...alone, players: [open, open] }, null, null))).toBe(false);
  expect(colorful(drawSummary(table(2), null, null))).toBe(true);
});

it('says little and repeats nothing', () => {
  const s = table(2, {
    players: [
      { name: 'Ada', score: 3 },
      { name: 'Bo', score: 5, turn: true },
    ],
  });
  expect(wording(s)).toEqual({
    title: "Bo's turn · A Rather Long Name for a Game",
    description: 'Ada 3–5 Bo',
  });
  expect(aside(over(2, [0], '12 to 9'))).toBeNull();
  expect(aside(over(2, [], 'Tied at 9'))).toBeNull();
  expect(aside(over(2, [0], 'Checkmate'))).toBe('Checkmate');
  expect(wording({ ...over(4, [0, 1], 'The town wins', false), game: 'Mafia' }).title).toBe(
    'The town wins · Mafia',
  );
  expect(drawableText('Zoë 🎲')).toBe('Zoë');
  expect(drawableText('李雷')).toBeNull();
});

const games = join(import.meta.dirname, '../../../../games');
const slugs = readdirSync(games).filter((d) => existsSync(join(games, d, 'summary.ts')));
it.each(slugs)('summarizes %s through a match', async (slug) => {
  const { default: make } = await import(join(games, slug, 'summary.ts'));
  const { game } = await import(join(games, slug, 'game.tsx'));
  const { manifest } = await play(game, { daily: false });
  const m = await play(game, { daily: false, seats: Math.max(2, manifest.seats.min) });
  const check = async () => {
    const s = await m.summary(make);
    expect(s).not.toBeNull();
    const labels = s!.board?.cells.map((c) => c?.piece?.label) ?? [];
    for (const w of [s!.unit, s!.note, ...labels]) if (w) expect(drawableText(w)).toBe(w);
    return s!;
  };
  for (let i = 0; i < 10 && manifest.hasBot && !m.result; i++) {
    await check();
    const move = await m.bot(undefined, 'easy');
    if (!move) break;
    await m.move(move);
  }
  const s = await check();
  const shown = table(m.match.seats.length, { game: m.manifest.name, unit: s.unit, note: s.note });
  shown.players = shown.players.map((p, i) => ({ ...p, score: s.scores?.[i] }));
  expect(drawSummary(shown, s.board ?? null, null).length).toBeLessThan(300_000);
  if (!manifest.hasBot) return;
  await m.autoplay('easy', 3000);
  await check();
});

it('describes a category or tag', async () => {
  const tag = await preview('/browse/solitaire');
  expect(tag).toMatchObject({ kind: 'browse', title: 'Solitaire' });
  expect(tag.url).toMatch(/\/browse\/solitaire$/);
  expect((await preview('/browse/cards')).title).toBe('Cards');
  expect((await preview('/browse/nothing')).kind).toBe('site');
  expect((await preview('/browse/toString')).kind).toBe('site');
});

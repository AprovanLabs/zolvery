import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type LinkPreview, type Sketch, type Sketcher, turnPath } from 'zolvery/platform';
import { play } from 'zolvery/test';
import { defineFeature } from '../core/app';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '../tables';
import { atTable, rally } from '../tables/testing';
import { previewsFeature, withTags } from '.';
import { gameCard, siteCard } from './build';
import { drawable, drawSketch } from './draw';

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
const sketch: Sketcher = (v) => {
  seen.push(v);
  return {
    rows: 1,
    cols: 2,
    cells: v.n.map((n: number, seat: number) => ({ piece: n ? { seat } : undefined })),
  };
};
beforeEach(async () => {
  seen = [];
  const odd = defineGame({ ...rally, name: 'Odd "$&" <b>' } as any);
  a = await arena(
    { rally, odd },
    ['ann', 'bob'],
    [shell, tables, moderation, previewsFeature({ rally: sketch })],
  );
  t = atTable(a);
  (await a.app.catalog.get('rally'))!.ownerId = null;
});
afterEach(() => a.close());

const preview = async (path: string, who: string | null = null): Promise<LinkPreview> =>
  (await a.as(who)(`/preview?path=${encodeURIComponent(path)}`)).body;
const fetchPath = (url: string, init?: RequestInit) => {
  const u = new URL(url, a.url);
  return fetch(a.url + u.pathname + u.search, init);
};
const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];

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
  expect(await preview(`/table/${x.id}`)).toMatchObject({
    kind: 'table',
    title: 'Ann invited you to play Rally',
  });
  const on = (await t.act('bob', x, 'join')).body;
  await t.move('ann', on);
  const path = turnPath(x.id, on.match.id, 1);
  const p = await preview(path, 'bob');
  expect(p).toMatchObject({
    title: "Bob's turn in Rally",
    description: 'Ann vs Bob · Ann just moved',
  });
  expect(p.url.endsWith(path)).toBe(true);
  expect(JSON.stringify(p)).not.toContain('hidden-hand');

  const res = await fetchPath(p.image.url, { headers: { cookie: a.cookies.ann } });
  expect(res.headers.get('content-type')).toBe('image/png');
  expect(size(Buffer.from(await res.arrayBuffer()))).toEqual([1200, 630]);
  expect(seen).toEqual([{ n: [1, 0], mine: null }]);

  const page = await fetchPath(path);
  expect(page.headers.get('x-robots-tag')).toBe('noindex');
  expect(await page.text()).toContain('Bob&#39;s turn in Rally');

  await t.act('bob', on, 'forfeit', { match: on.match.id });
  const end = await preview(path);
  expect(end.title).toBe('Ann won at Rally');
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
    expect((await fetchPath(`/preview/table/${x.id}/a.png`)).status).toBe(404);
    delete g[flag];
  }
  expect((await preview('/table/nope')).kind).toBe('site');
  expect((await preview('/play/nope')).kind).toBe('site');
  expect((await fetchPath(`/preview/game/${'0'.repeat(32)}.png`)).status).toBe(404);
});

it('falls back to the usual picture without a sketch', async () => {
  // A maker's game never borrows a built-in game's sketch.
  (await a.app.catalog.get('rally'))!.ownerId = a.ids.maker;
  const x = await t.started();
  expect((await preview(`/table/${x.id}`)).image.url).toMatch(/\/preview\/site\.png$/);
  expect(await (await fetchPath(`/preview/table/${x.id}/a.png`)).text()).toBe('site');
});

it('leaves pages without a title alone', async () => {
  expect(withTags('app', await preview('/'))).toBe('app');
});

it('draws cards small enough for messengers', async () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#e33"/></svg>';
  for (const png of [await siteCard(), await gameCard('x', { type: 'image/svg+xml', data: svg })]) {
    expect(size(png)).toEqual([1200, 630]);
    expect(png.length).toBeLessThan(300_000);
  }
  expect(drawable({ rows: 99, cols: 1, cells: [] })).toBe(false);
});

const slugs = readdirSync(join(import.meta.dirname, 'games')).map((f) => f.replace('.ts', ''));
it.each(slugs)('sketches %s through a match', async (slug) => {
  const { default: make } = await import(`./games/${slug}.ts`);
  const { game } = await import(`../../../../games/${slug}/game.tsx`);
  const m = await play(game, { daily: false });
  for (let i = 0; i < 12 && !m.result; i++) {
    expect(drawable(make(await m.view(null)))).toBe(true);
    await m.move((await m.bot(undefined, 'easy'))!);
  }
  const s: Sketch = make(await m.view(null));
  expect(drawSketch(s).length).toBeLessThan(300_000);
  await m.autoplay('easy', 2000);
  expect(drawable(make(await m.view(null)))).toBe(true);
});

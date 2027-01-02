import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame, refuse } from 'zolvery/guest';
import {
  isWidgetStageCell,
  LATEST_WIDGET,
  tableWidget,
  WIDGET_LEVEL_HEADER,
  WIDGET_STAGE,
  type WidgetCatalog,
  type WidgetPicture,
  type WidgetState,
} from 'zolvery/platform';
import type { Game, Mini, MiniListing, Summarizer, Widget } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { ALL } from '../flags/contract';
import { switchable } from '../flags/testing';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import previews from '../previews';
import privacy from '../privacy';
import tables from '../tables';
import { atTable, rally } from '../tables/testing';
import widgetkeys from '../widgetkeys';
import widgets from '.';
import { MINI_FLAG } from './mini';

interface V {
  n: number[];
  mine: string | null;
}
const game = defineGame({
  ...rally,
  moves: {
    ...rally.moves,
    no() {
      refuse('Not now');
    },
  },
} as any) as Game;
const summary: Summarizer<V> = (v) => ({ scores: v.n });
const widget: Widget<V> = {
  view: () => ({
    board: { rows: 1, cols: 2, cells: [null, null] },
    moves: [{ to: 0, move: ['go'] }],
  }),
};
const grid = (rows: number, cols: number) => ({
  grid: { rows, cols, cells: Array(rows * cols).fill(null) },
});

let runs = 0;
const mini: Mini<V> = {
  scored: true,
  order: 1,
  watch: true,
  view: (v, { me }) => {
    runs++;
    return {
      prompt: v.mine ? `Seat ${me}` : 'Public',
      private: true,
      parts: [
        {
          choices: {
            items: [
              { id: 'go', label: 'Go', main: true },
              { id: 'two', label: 'Two' },
              { id: 'no', label: 'Nope' },
            ],
          },
        },
      ],
      moves: [
        { to: 'choices:go', move: ['go'] },
        { path: ['choices:two', 'choices:go'], move: ['go'] },
        { to: 'choices:no', move: ['no'] },
      ],
    };
  },
};
const dense: Mini<V> = {
  view: () => ({
    parts: [grid(8, 8)],
    moves: Array.from({ length: 64 }, (_, i) => ({ to: i, move: ['go'] })),
  }),
};

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
let flags: ReturnType<typeof switchable>;
const keys: Record<string, string> = {};

const admit = async (slug: string, m?: Mini, w?: Widget, g: Game = game) =>
  Object.assign(await a.publish(slug, g, summary, w, m), { ownerId: null, app: {} });
const head = (who?: string, level = '3'): Record<string, string> => ({
  [WIDGET_LEVEL_HEADER]: level,
  ...(who ? { authorization: `Bearer ${keys[who]}` } : {}),
});
const list = async (q = '', h = head()): Promise<WidgetCatalog> =>
  (await a.call(`/api/widgets${q}`, undefined, h)).body;
const slugs = async (q = '', h = head()) => (await list(q, h)).games.map((g) => g.slug);
const call = (id: string, body: object = {}, h = head()) => a.call(`/api/widgets/${id}`, body, h);
const ask = async (id: string, body: object = {}, h = head()): Promise<WidgetState> => {
  const r = await call(id, body, h);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const spot = (p: WidgetPicture, label: RegExp) => {
  const s = p.stage!.spots.find((x) => label.test(x.label));
  expect(s, JSON.stringify(p.stage!.spots)).toBeTruthy();
  return s!;
};
const tap = (p: WidgetState, label: RegExp) => ({ token: p.token, cell: spot(p, label).cell! });
const watch = { surface: 'watch', room: [184, 190] };
const sound = (p: WidgetPicture) => {
  const s = p.stage!;
  expect(p).toMatchObject({ rows: 1, cols: 1, taps: [], holding: false });
  expect(p.labels).toHaveLength(1);
  expect(p.opens).toBeUndefined();
  expect(s.hideBar).toBe(true);
  for (const x of s.spots) {
    const [l, u, w, h] = x.r;
    expect(l >= 0 && u >= 0 && w > 0 && h > 0 && l + w <= s.w && u + h <= s.h).toBe(true);
    if (x.cell !== undefined) expect(isWidgetStageCell(x.cell)).toBe(true);
  }
  const png = Buffer.from(p.image, 'base64');
  return Math.max(png.readUInt32BE(16), png.readUInt32BE(20));
};

beforeEach(async () => {
  flags = switchable({ 'zolvery-widget-matches': ALL, [MINI_FLAG]: ALL });
  a = await arena(
    {},
    ['ann', 'bob'],
    [tables, moderation, previews, privacy, flags.feature, widgetkeys, widgets],
  );
  t = atTable(a);
  await admit('grid', undefined, widget);
  await admit('rally', mini);
  for (const who of ['ann', 'bob']) keys[who] = (await a.as(who)('/widget-key', {})).body.key;
});
afterEach(() => a.close());

it('offers mini games only behind the flag and at level 3', async () => {
  expect(await slugs()).toEqual(['rally', 'grid']);
  expect(await slugs('', head(undefined, '2'))).toEqual(['grid']);
  expect((await call('rally', {}, head(undefined, '2'))).status).toBe(404);
  expect((await ask('grid')).stage).toBeUndefined();
  expect((await a.call('/api/privacy')).body.watch).toBe(true);

  flags.some(MINI_FLAG, [a.ids.ann]);
  expect(await slugs()).toEqual(['grid']);
  expect((await call('rally')).status).toBe(404);
  expect((await a.call('/api/privacy')).body.watch).toBeUndefined();
  // The browser's session counts, and a widget key doesn't for games.
  const web = { ...head(), cookie: a.cookies.ann };
  expect(await slugs('', web)).toContain('rally');
  expect((await ask('rally', {}, web)).stage).toBeTruthy();
  expect(await slugs('', head('ann'))).not.toContain('rally');
  const x = await t.started();
  expect((await ask(tableWidget(x.id), {}, head('ann'))).stage).toBeTruthy();
  expect((await ask(tableWidget(x.id), {}, head('bob'))).stage).toBeUndefined();

  flags.off(MINI_FLAG);
  expect((await ask(tableWidget(x.id), {}, head('ann'))).opens).toBe(true);
});

it('plays a mini game against the computer', async () => {
  const s = await ask('rally', { room: [334, 368], picker: true });
  expect(sound(s)).toBeLessThanOrEqual(WIDGET_STAGE.pixels);
  expect(s.stage).toMatchObject({ w: 332, h: 368, private: true });
  expect(s).toMatchObject({ up: 0, scores: [0, 0], over: false });
  expect(s.stage!.spots.some((x) => x.pick)).toBe(true);
  expect(s.stage!.spots.some((x) => x.again)).toBe(true);
  expect(s.stage!.spots.some((x) => x.open === '/play/rally')).toBe(true);
  expect(s.stage!.spots.some((x) => x.main)).toBe(false);
  const [x, y, w, h] = s.stage!.spare!.r;
  const open = s.stage!.spots.find((p) => p.open === '/play/rally')!.r;
  expect([y, h]).toEqual([open[1], open[3]]);
  expect(x >= open[0] && x + w <= open[0] + open[2]).toBe(true);
  expect((await ask('rally')).stage!.spare).toBeUndefined();

  // Choosing runs nothing.
  const before = runs;
  const held = await ask('rally', tap(s, /^Two/));
  expect(runs).toBe(before);
  expect(held.stage!.idle).toBeDefined();
  expect(held.feel).toBeUndefined();
  expect(held.stage!.spots.some((x) => x.pick)).toBe(false);

  const no = await ask('rally', tap(s, /^Nope/));
  expect(no.status).toContain('Not now');

  const moved = await ask('rally', tap(s, /^Go/));
  expect(moved.scores).toEqual([1, 1]);
  sound(moved.before!);
  expect(moved.before!.stage!.spots.some((x) => x.cell !== undefined)).toBe(false);
  expect(moved.wait).toBeGreaterThan(0);

  let end = moved;
  for (let i = 0; i < 2; i++) end = await ask('rally', tap(end, /^Go/));
  expect(end).toMatchObject({ over: true, won: true, winner: 0 });
  expect(spot(end, /Play again/).again).toBe(true);
  const over = await ask('rally', { token: end.token, cell: 9999, picker: true });
  expect(over.stage!.spare?.later).toBe(true);

  expect((await ask('rally', { token: 'junk' })).status).toContain('Started a new game');
  expect(sound(await ask('rally', { room: [480, 640] }))).toBeLessThanOrEqual(WIDGET_STAGE.pixels);
});

it('lists and plays what fits a watch, also with the flag off', async () => {
  await admit('dense', dense);
  const all = await list('?surface=watch');
  expect(all.surface).toBe('watch');
  expect(all.games.map((g) => g.slug)).toEqual(['rally', 'grid']);
  expect((await call('dense', watch)).status).toBe(404);
  expect((await list('?surface=watch', head(undefined, '2'))).surface).toBeUndefined();

  const s = await ask('rally', { ...watch, picker: true });
  expect(sound(s)).toBeLessThanOrEqual(WIDGET_STAGE.watchPixels);
  expect(s.stage).toMatchObject({ w: 184, h: 188 });
  expect(spot(s, /^Go/).main).toBe(true);
  expect(s.stage!.spots.some((x) => x.pick || x.open || x.again)).toBe(false);
  expect((await ask('rally', { ...watch, ...tap(s, /^Two/) })).feel).toBe('select');
  expect((await ask('rally', { ...watch, ...tap(s, /^Nope/) })).feel).toBe('nope');
  expect((await ask('rally', { ...watch, token: s.token, cell: 7000 })).feel).toBe('none');
  const moved = await ask('rally', { ...watch, ...tap(s, /^Go/) });
  expect(moved.feel).toBeUndefined();
  expect(moved.wait).toBeGreaterThanOrEqual(600);
  expect(moved.wait).toBeLessThanOrEqual(1500);

  flags.off(MINI_FLAG);
  const off = await list('?surface=watch');
  expect(off).toMatchObject({ surface: 'watch', games: [{ slug: 'grid' }] });
  // A game begun on a phone goes on.
  const g = await ask('grid');
  const w = await ask('grid', { ...watch, token: g.token, cell: 0 });
  expect(w.stage).toBeTruthy();
  expect(w.before).toBeTruthy();
  expect((await ask('grid', { token: w.token })).stage).toBeUndefined();
});

it('keeps an order of its own on watches', async () => {
  await admit('first', { ...mini, order: 5, watch: 1 });
  await admit('second', undefined, { ...widget, watch: 2 });
  await admit('unfit', { ...dense, watch: 0 });
  await admit('off', { ...mini, order: 9, watch: false });
  expect(await slugs('?surface=watch')).toEqual(['first', 'second', 'rally', 'grid']);
  expect(await slugs()).toEqual(['rally', 'first', 'off', 'grid', 'second', 'unfit']);
});

it('lists grid widgets in the order the build recorded without starting them', async () => {
  let views = 0;
  const counted: Widget<V> = {
    order: 0,
    view: (v, ctx) => {
      views++;
      return widget.view(v, ctx);
    },
  };
  const g = await admit('counted', undefined, counted);
  const grid = (await a.app.catalog.get('grid'))!.version;
  const built = new Map<string, MiniListing>([
    [g.version, { own: false, watch: false, order: 0 }],
    [grid, { own: false, watch: false, order: 2 }],
  ]);
  a.app.catalog.mini = (v) => built.get(v);
  views = 0;
  expect(await slugs()).toEqual(['counted', 'rally', 'grid']);
  expect(views).toBe(0);
  expect((await ask('counted')).stage).toBeUndefined();
  expect(views).toBeGreaterThan(0);
});

it('leaves the worth of pieces off covers', async () => {
  const worth: Summarizer<V> = () => ({ scores: [39, 38], unit: 'material' });
  const cover = async (slug: string, m: Mini) => {
    Object.assign(await a.publish(slug, game, worth, undefined, m), { ownerId: null, app: {} });
    return ask(tableWidget((await t.started({ game: slug })).id), watch, head('ann'));
  };
  const plain = await cover('plain', dense);
  expect(plain.status).toContain('Continue on iPhone');
  expect(plain.status).not.toContain('39');
  expect((await cover('scored', { ...dense, scored: true })).status).toContain('39');
});

it('lists more games by kind at level 3', async () => {
  const built = new Map<string, { own: boolean; watch: boolean }>();
  a.app.catalog.mini = (v) => built.get(v);
  for (let i = 0; i < 45; i++) {
    const g = await admit(`g${i}`, mini);
    g.meta = { category: i % 2 ? 'cards' : 'board' } as any;
    built.set(g.version, { own: true, watch: i < 3 });
  }
  const { games } = await list();
  expect(games).toHaveLength(47);
  expect(new Set(games.map((g) => g.section))).toEqual(new Set(['Other games', 'Board', 'Cards']));
  expect(await slugs('', head(undefined, '2'))).toEqual(['grid']);
  const small = (await list('?surface=watch')).games;
  expect(small).toHaveLength(5);
  expect(small.find((g) => g.slug === 'g0')!.subtitle).toBe('Board');
});

it('plays a match at a table in mini mode', async () => {
  const x = await t.started();
  const id = tableWidget(x.id);
  const ann = head('ann');
  const bob = head('bob');
  const s = await ask(id, { picker: true }, ann);
  sound(s);
  expect(s).toMatchObject({ title: 'vs Bob', up: 0, scores: [0, 0], action: null });
  expect(s.status).toContain('Your turn against Bob');
  expect(s.stage!.spots.some((p) => p.open === s.game.path)).toBe(true);
  expect(s.pieces).toHaveLength(2);
  expect(JSON.stringify(s)).not.toContain('hidden-hand');
  expect(await ask(id, { token: s.token, picker: true }, ann)).toMatchObject({ same: true });
  expect((await ask(id, { picker: true }, ann)).image).toBe(s.image);

  const held = await ask(id, { ...tap(s, /^Two/), picker: true }, ann);
  expect(held.stage!.idle).toBeDefined();
  const no = await ask(id, tap(s, /^Nope/), ann);
  expect(no.status).toMatch(/^Not now/);
  const moved = await ask(id, tap(s, /^Go/), ann);
  expect(moved).toMatchObject({ up: 1, scores: [1, 0] });
  expect(moved.live).toBeUndefined();

  const theirs = await ask(id, {}, bob);
  expect(theirs.status).toContain('Seat 1');
  for (const who of ['bob', 'ann', 'bob', 'ann']) await t.move(who, x);
  const won = await ask(id, { token: moved.token }, ann);
  expect(won).toMatchObject({ over: true, won: true, result: 'You won' });
  expect(spot(won, /Rematch/).action).toBe('rematch');
  const asked = await ask(id, { token: won.token, action: 'rematch' }, ann);
  expect(asked.status).toContain('Waiting for a rematch');
  expect(asked.result).toBe('Rematch asked');
  expect(await ask(id, {}, bob)).toMatchObject({
    result: 'Rematch?',
    action: { label: 'Accept rematch' },
  });
});

it('follows a move with automatic ones and keeps the chosen tool', async () => {
  await admit('auto', {
    view: (v, { me }) => ({
      parts: [grid(1, 2)],
      moves: [v.n[me] % 1 ? { auto: ['go'] } : { to: 0, move: ['again'] }],
    }),
  });
  const x = await t.started({ game: 'auto' });
  const id = tableWidget(x.id);
  const s = await ask(id, {}, head('ann'));
  const cell = s.stage!.spots.find((p) => p.cell !== undefined)!.cell;
  const after = await ask(id, { token: s.token, cell }, head('ann'));
  expect(after.up).toBe(1);
  expect((await t.see('ann', x)).match!.observation.seq).toBe(2);

  await admit('tools', {
    view: () => ({
      parts: [
        grid(1, 2),
        {
          id: 'tool',
          choices: {
            tool: true,
            items: [
              { id: 'a', label: 'Alpha' },
              { id: 'b', label: 'Beta' },
            ],
          },
        },
      ],
      moves: [
        { to: 0, move: ['again'], tool: 'a', a11y: 'Use alpha' },
        { to: 0, move: ['again'], tool: 'b', a11y: 'Use beta' },
      ],
    }),
  });
  const y = tableWidget((await t.started({ game: 'tools' })).id);
  const one = await ask(y, {}, head('ann'));
  const two = await ask(y, tap(one, /Beta/), head('ann'));
  const three = await ask(y, tap(two, /Use beta/), head('ann'));
  expect(spot(three, /Use beta/)).toBeTruthy();
});

it('opens the app from what spectators see when a turn cannot be played', async () => {
  const ranked = defineGame({
    ...rally,
    boards: { wins: { title: 'Wins', keep: 'sum', score: () => 1 } },
  } as any);
  await admit('ranked', mini, undefined, ranked);
  const r = await t.started({ game: 'ranked', casual: false });
  const s = await ask(tableWidget(r.id), {}, head('ann'));
  sound(s);
  expect(spot(s, /Open in Zolvery/).open).toBe(s.game.path);
  expect(s.stage!.private).toBeUndefined();
  expect(s.stage!.spots.some((p) => p.cell !== undefined)).toBe(false);

  await admit('stuck', { view: (v, c) => ({ ...mini.view(v, c), moves: [] }) });
  const u = await t.started({ game: 'stuck' });
  const stuck = await ask(tableWidget(u.id), {}, head('ann'));
  sound(stuck);
  expect(stuck.status).toContain('Public');
  expect(spot(stuck, /Open in Zolvery/)).toBeTruthy();

  // A layout that fits only a larger room.
  await admit('wide', {
    view: (v, c) => ({
      ...dense.view(v, c),
      parts: [grid(10, 10)],
      moves: Array.from({ length: 90 }, (_, i) => ({ to: i, move: ['go'] })),
    }),
  });
  const w = await t.started({ game: 'wide' });
  const tight = await ask(tableWidget(w.id), { room: [280, 280] }, head('ann'));
  sound(tight);
  expect(spot(tight, /Open in Zolvery/)).toBeTruthy();
});

it('shows every match on a watch as a stage', async () => {
  flags.off(MINI_FLAG);
  const ann = head('ann');
  expect((await ask(LATEST_WIDGET, watch)).card!.text).toContain('iPhone');
  expect((await ask(LATEST_WIDGET, watch, ann)).card!.text).toContain('iPhone');
  expect((await ask(tableWidget('none'), watch, ann)).card!.text).toContain('iPhone');

  const x = await t.started({ game: 'grid' });
  const y = await t.started({ game: 'rally' });
  const { games } = await list('?surface=watch', ann);
  expect(games).toMatchObject([
    { slug: tableWidget(x.id), subtitle: 'Your turn', strong: true, section: 'Your games' },
    { slug: tableWidget(y.id), subtitle: 'On iPhone' },
    { slug: 'grid' },
  ]);
  expect(games[1].strong).toBeUndefined();
  expect((await list('?surface=watch', head('bob'))).games[0].subtitle).toBe('Waiting for Ann');

  const cover = await ask(tableWidget(y.id), watch, ann);
  sound(cover);
  expect(spot(cover, /Continue on iPhone/).open).toBe(cover.game.path);
  expect(cover.status).toContain('Continue on iPhone');

  const id = tableWidget(x.id);
  const s = await ask(id, watch, ann);
  sound(s);
  expect(s.live).toBeUndefined();
  expect((await ask(id, { ...watch, token: s.token, cell: 7000 }, ann)).feel).toBe('none');
  const moved = await ask(id, { ...watch, token: s.token, cell: 0 }, ann);
  expect(moved.live).toBe(BUDGET.widgetMatches.live);
  expect(await ask(id, { ...watch, token: moved.token }, ann)).toMatchObject({
    same: true,
    live: BUDGET.widgetMatches.live,
  });

  for (const z of [x, y]) {
    await t.act('bob', z, 'forfeit', { match: z.match!.id });
    const at = tableWidget(z.id);
    const end = await ask(at, watch, ann);
    sound(end);
    expect(spot(end, /Rematch/)).toMatchObject({ action: 'rematch', main: true });
    const asked = await ask(at, { ...watch, token: end.token, action: 'rematch' }, ann);
    expect(spot(asked, /Rematch asked/)).toBeTruthy();
    expect(spot(await ask(at, watch, head('bob')), /Accept rematch/).action).toBe('rematch');
  }
});

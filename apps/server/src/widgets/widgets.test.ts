import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import type { WidgetState } from 'zolvery/platform';
import {
  deriveSeed,
  directRules,
  ExecError,
  fitsWidget,
  type Game,
  startWidget,
  tapWidget,
  type Widget,
} from 'zolvery/runtime';
import { defineFeature } from '../core/app';
import { BUDGET } from '../core/config';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import previews from '../previews';
import { drawBoard, drawPiece } from '../previews/draw';
import tables from '../tables';
import widgets from '.';
import { ownDigest, type Sealed } from './carry';
import { vault } from './seal';

interface S {
  at: number[];
  turn: number;
}
/** Each side slides its piece one cell along a row. Reaching the far end wins. */
const race = defineGame({
  name: 'Race',
  seats: 2,
  setup: (): S => ({ at: [0, 3], turn: 0 }),
  turn: (s) => s.turn,
  moves: {
    go(s: S, to: number) {
      s.at[s.turn] = to;
      s.turn = 1 - s.turn;
    },
  },
  end: (s) => (s.at[0] === 3 ? { winners: [0] } : s.at[1] === 0 ? { winners: [1] } : null),
  bot: (s: S, { seat }) => ['go' as const, s.at[seat] + (seat ? -1 : 1)],
}) as Game;
const summary = () => ({ note: 'Done' });
const widget: Widget<S> = {
  art: { dot: [{ circle: [50, 50, 30] }, { d: 'M40 50Q50 30 60 50', paint: 'detail', stroke: 5 }] },
  view: (s, { me }) => ({
    board: {
      rows: 2,
      cols: 4,
      look: 'checkered',
      cells: Array.from({ length: 8 }, (_, i) => {
        const seat = s.at.findIndex((c, k) => k * 4 + c === i);
        return seat < 0 ? null : { piece: { seat, art: 'dot' }, label: `Piece ${seat}` };
      }),
    },
    moves: [
      {
        from: me * 4 + s.at[me],
        to: me * 4 + s.at[me] + (me ? -1 : 1),
        move: ['go', s.at[me] + (me ? -1 : 1)],
      },
    ],
    flip: me === 1,
  }),
};

describe('widget routes', () => {
  let a: Awaited<ReturnType<typeof arena>>;
  const admit = async (slug: string, w?: Widget) =>
    Object.assign(await a.publish(slug, race, summary, w), { ownerId: null, app: {} });
  const tap = async (body: object = {}, slug = 'race') =>
    (await a.as(null)(`/widgets/${slug}`, body)).body as WidgetState;
  beforeEach(async () => {
    a = await arena({}, [], [tables, moderation, previews, widgets]);
    await admit('race', widget);
  });
  afterEach(() => a.close());

  it('lists only admitted games with a widget', async () => {
    await admit('plain');
    await admit('first', { ...widget, order: 1 });
    await a.publish('made', race, summary, widget);
    const { body } = await a.as(null)('/widgets');
    expect(body.games.map((g: { slug: string }) => g.slug)).toEqual(['first', 'race']);
    expect(body.games[0]).toMatchObject({ name: 'Race', path: '/play/first' });
    for (const slug of ['plain', 'made', 'none'])
      expect((await a.as(null)(`/widgets/${slug}`, {})).status).toBe(404);
  });

  it('plays a whole game by tapping', async () => {
    let s = await tap();
    expect(s).toMatchObject({ rows: 2, cols: 4, taps: [0], holding: false, status: 'Your turn' });
    expect(Buffer.from(s.image, 'base64').subarray(1, 4).toString()).toBe('PNG');
    expect(s.labels[0]).toBe('Piece 0');
    expect(s.up).toBe(0);
    expect(s.note).toBeUndefined();
    expect(s.pieces).toHaveLength(2);
    expect(s.pieces![0]).not.toBe(s.pieces![1]);
    // Color type 6 carries transparency.
    expect(Buffer.from(s.pieces![0], 'base64')[25]).toBe(6);
    expect(s.labels[1]).toBe('Row 1, column 2');
    expect(Buffer.from(s.token, 'base64url').toString('latin1')).not.toContain('seed');

    const idle = await tap({ token: s.token, cell: 2 });
    expect(idle.holding).toBe(false);
    s = await tap({ token: s.token, cell: 0 });
    expect(s).toMatchObject({ holding: true, taps: [0, 1] });
    expect((await tap({ token: s.token })).holding).toBe(true);
    expect((await tap({ token: s.token, cell: 0 })).holding).toBe(false);

    s = await tap({ token: s.token, cell: 1 });
    expect(s.before?.labels[7]).toBe('Piece 1');
    expect(s.before?.taps).toEqual([]);
    expect(s.before?.up).toBe(1);
    expect(s.wait).toBeGreaterThan(0);
    expect(s.labels[6]).toBe('Piece 1');
    for (const i of [1, 2, 2, 3]) s = await tap({ token: s.token, cell: i });
    expect(s).toMatchObject({
      over: true,
      won: true,
      winner: 0,
      taps: [],
      status: 'You won! · Done',
    });
    expect(s.up).toBeUndefined();
    expect(s.note).toBeUndefined();
    expect(s.before).toBeUndefined();
  });

  it('starts over when a token is foreign or its rules changed', async () => {
    const s = await tap({ token: 'nonsense', cell: 0 });
    expect(s.status).toBe('Started a new game');
    expect(s.note).toBe('Started a new game');
    await admit('other', widget);
    expect((await tap({ token: s.token }, 'other')).status).toBe('Started a new game');
    await admit('race', widget);
    expect((await tap({ token: s.token })).status).toBe('Started a new game');
    expect((await a.as(null)('/widgets/race', { cell: 'x' })).status).toBe(400);
    // Newer clients report their room and picker.
    expect((await tap({ room: [334, 368], picker: true })).token).toBeTruthy();
    expect((await a.as(null)('/widgets/race', { token: 5 })).status).toBe(400);
  });

  it('keeps every field shipped apps read', async () => {
    const { body } = await a.as(null)('/widgets');
    const s = await tap({
      token: (await tap({ token: (await tap()).token, cell: 0 })).token,
      cell: 1,
    });
    const shape = (o: object, keys: string[]) =>
      Object.fromEntries(keys.map((k) => [k, typeof (o as any)[k]]));
    const listing = { slug: 'string', name: 'string', icon: 'string', path: 'string' };
    expect(Object.keys(body.games[0]).sort()).toEqual(Object.keys(listing).sort());
    expect(body.v).toBe(1);
    expect(shape(body.games[0], Object.keys(listing))).toEqual(listing);
    expect(shape(s.game, Object.keys(listing))).toEqual(listing);
    expect(shape(s, ['v', 'token', 'wait', 'pieces'])).toEqual({
      pieces: 'object',
      v: 'number',
      token: 'string',
      wait: 'number',
    });
    const picture = {
      image: 'string',
      rows: 'number',
      cols: 'number',
      taps: 'object',
      holding: 'boolean',
      labels: 'object',
      status: 'string',
      over: 'boolean',
      won: 'boolean',
      up: 'number',
    };
    for (const p of [s, s.before!]) expect(shape(p, Object.keys(picture))).toEqual(picture);
  });

  describe('across deploys', () => {
    let own = 'same';
    let fail: ExecError | null = null;
    const box = async () =>
      vault<Sealed>(await a.app.services.get(MATCHES).key('widgets'), 100_000);
    beforeEach(() => {
      own = 'same';
      fail = null;
      const { catalog, rules } = a.app;
      const read = catalog.rules;
      catalog.rules = async (v) => {
        const p = await read(v);
        return p && `${v};\n  // module:core.js\n${v}\n  // game:game.tsx\n${own}\n;${p.slice(33)}`;
      };
      const run = rules.run;
      rules.run = (...args) => (fail ? Promise.reject(fail) : run(...args));
    });
    const held = async () => tap({ token: (await tap()).token, cell: 0 });

    it('carries a game over a change in the kit alone', async () => {
      const s = await held();
      await admit('race', widget);
      expect(await tap({ token: s.token })).toMatchObject({
        holding: true,
        status: 'Choose where to move',
      });
      own = 'changed';
      await admit('race', widget);
      expect((await tap({ token: s.token })).status).toBe('Started a new game');
    });

    it('starts over when a carried game no longer plays', async () => {
      const v = await box();
      const s = v.open((await held()).token)!;
      const broken = v.seal({ ...s, match: { ...s.match, state: null, seq: 9 } });
      expect((await a.as(null)('/widgets/race', { token: broken })).status).toBe(422);
      await admit('race', widget);
      expect((await tap({ token: broken, cell: 1 })).status).toBe('Started a new game');
      const odd = v.seal({ slug: 'race' } as Sealed);
      expect((await tap({ token: odd })).status).toBe('Started a new game');
    });

    it('asks to try again when the worker fails', async () => {
      const s = await held();
      fail = new ExecError('engine', 'Worker stopped');
      expect((await a.as(null)('/widgets/race', { token: s.token, cell: 1 })).status).toBe(503);
      await admit('race', widget);
      expect((await a.as(null)('/widgets/race', { token: s.token })).status).toBe(503);
      expect((await a.as(null)('/widgets')).status).toBe(503);
      fail = null;
      expect((await tap({ token: s.token })).holding).toBe(true);
    });
  });
});

it('follows a renamed game under its old name', async () => {
  const renamed = defineFeature({
    name: 'renamed',
    async setup(app) {
      const list = app.catalog.list;
      app.catalog.list = async () => [
        ...(await list()),
        { slug: 'race', formerly: ['dash'] } as any,
      ];
    },
  });
  const a = await arena({}, [], [renamed, tables, moderation, previews, widgets]);
  Object.assign(await a.publish('race', race, summary, widget), { ownerId: null, app: {} });
  const call = async (body: object) =>
    (await a.as(null)('/widgets/dash', body)).body as WidgetState;
  const s = await call({});
  expect(s.game).toMatchObject({ slug: 'dash', path: '/play/race' });
  const v = vault<Sealed>(await a.app.services.get(MATCHES).key('widgets'), 100_000);
  const old = v.seal({ ...v.open(s.token)!, slug: 'dash' });
  expect((await call({ token: old, cell: 0 })).holding).toBe(true);
  await a.close();
});

// Sealed on January 1, 2027. Phones may still hold tokens like it.
const KEPT =
  'DJkz1eovXErAOGZwEk1wchbuzGb8CMoQvrfdY8RWTzMdqGhfeWX_QWelgRI2IssIPGurtzf-OvUGjqruchChzr97F6nY0xYU6RhILzTO0tvur4Ng-QrGU-BbZrGnAn4RFTW6uh307Vm0s9wECrxZBGq_WWHWH5FZ_ZQEAF2NsKI-hLM2xL7sV2jI7Nc_ombgBcTS86LXgq7tlSIg8E4TxwBRbkiQM8ScyfBnwOkUjJiP11Qr5GK5tgWl8aDzwA8BSiNwyGtrzYQY0ng-R1eZA7tSsBEBYCxCE-FC7UwCW5RYwabpJGXtlouSdwH-oqxd95wsKrt5PF_jm0-QxhHqWgigYUyDx8dMbmLX3gUo38tbPqxZnvImf3z2EDYL78onJKqj';
it('still plays a token sealed long ago', async () => {
  const a = await arena({}, [], [tables, moderation, previews, widgets], {
    SEED_SECRET: 'fixture',
  });
  Object.assign(await a.publish('race', race, summary, widget), { ownerId: null, app: {} });
  const { body } = await a.as(null)('/widgets/race', { token: KEPT, cell: 1 });
  expect(body.labels[6]).toBe('Piece 1');
  await a.close();
});

it('names only the code a game wrote itself', () => {
  const program = (kit: string, own: string) =>
    `(() => {\n  // module:core.js\n  ${kit}\n  // game:game.tsx\n  ${own}\n  // entry:entry\n})();globalThis.__run;`;
  expect(ownDigest(program('a', 'x'))).toBe(ownDigest(program('b', 'x')));
  expect(ownDigest(program('a', 'x'))).not.toBe(ownDigest(program('a', 'y')));
  expect(ownDigest('plain')).toBeNull();
});

it('limits taps from one address', async () => {
  const a = await arena({}, [], [tables, moderation, previews, widgets], undefined, true);
  let last = 0;
  for (let i = 0; i <= BUDGET.widgets.perClientMinute; i++)
    last = (await a.as(null)('/widgets/none', {})).status;
  expect(last).toBe(429);
  await a.close();
});

it('opens only what it sealed', () => {
  const one = vault<object>('11'.repeat(32), 1000);
  const t = one.seal({ a: 1 });
  expect(one.open(t)).toEqual({ a: 1 });
  expect(vault<object>('22'.repeat(32), 1000).open(t)).toBeNull();
  // The second to last character always carries bits of a byte.
  expect(one.open(`${t.slice(0, -2)}${t.at(-2) === 'A' ? 'B' : 'A'}A`)).toBeNull();
  expect(one.open('')).toBeNull();
});

it('turns the board around for the far side', async () => {
  const rules = directRules(race, summary, undefined, {
    ...widget,
    view: (s, c) => ({ ...widget.view(s, c), flip: true }),
  });
  const m = await rules.call('describe', {});
  const r = await startWidget(rules, m, { seed: await deriveSeed('t'), day: '2026-01-01' });
  expect(r.frame.taps).toEqual([7]);
  const held = await tapWidget(rules, m, r.game, 7);
  expect(held.frame).toMatchObject({ held: 7, targets: [6] });
});

it('shows scores and the sides a game names', async () => {
  const scored = (s: S) => ({ scores: [s.at[0], 3 - s.at[1]] });
  const sides = [{ tone: 'light' as const }, { tone: 'dark' as const, art: 'dot' }];
  const rules = directRules(race, scored, undefined, {
    ...widget,
    scored: true,
    view: (s, c) => ({ ...widget.view(s, c), sides }),
  });
  const m = await rules.call('describe', {});
  const r = await startWidget(rules, m, { seed: await deriveSeed('t'), day: '2026-01-01' });
  expect(r.frame).toMatchObject({ sides, scores: [0, 0], status: 'Your turn · 0 to 0' });
  const held = await tapWidget(rules, m, r.game, 0);
  const next = await tapWidget(rules, m, held.game, 1);
  expect(next.before).toMatchObject({ up: 1, scores: [1, 0], status: '1 to 0' });
  expect(next.frame).toMatchObject({ up: 0, scores: [1, 1] });
});

const games = join(import.meta.dirname, '../../../../games');
const slugs = readdirSync(games).filter((d) => {
  const f = join(games, d, 'summary.ts');
  return existsSync(f) && readFileSync(f, 'utf8').includes('defineWidget');
});
it.each(slugs)('plays %s as a widget', async (slug) => {
  const { default: make, widget: w } = await import(join(games, slug, 'summary.ts'));
  const { game } = await import(join(games, slug, 'game.tsx'));
  const rules = directRules(game, make, undefined, w);
  const m = await rules.call('describe', {});
  expect(fitsWidget(m)).toBe(true);
  expect(JSON.parse(readFileSync(join(games, slug, 'listing.json'), 'utf8')).app).toBeTruthy();
  const start = await startWidget(rules, m, { seed: await deriveSeed('t'), day: '2026-01-01' });
  let { game: g, frame } = start;
  expect(drawBoard(frame, start.setup.art, 240).length).toBeGreaterThan(100);
  const sides = frame.sides.map((p) => drawPiece(p, start.setup.art, 48).toString('base64'));
  expect(new Set(sides).size).toBe(sides.length);
  for (let i = 0; i < 24 && !frame.over; i++) {
    expect(frame.taps.length).toBeGreaterThan(0);
    const open = frame.targets.length ? frame.targets : frame.taps;
    const seq = g.match.seq;
    ({ game: g, frame } = await tapWidget(rules, m, g, open[(i * 7) % open.length]));
    expect(g.match.seq > seq || frame.held !== null, frame.status).toBe(true);
    // The pieces under the board stay the same all game.
    expect(frame.sides).toEqual(start.frame.sides);
  }
});

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import type { WidgetState } from 'zolvery/platform';
import {
  deriveSeed,
  directRules,
  fitsWidget,
  type Game,
  startWidget,
  tapWidget,
  type Widget,
} from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import previews from '../previews';
import { drawBoard } from '../previews/draw';
import tables from '../tables';
import widgets from '.';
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
    expect(s.wait).toBeGreaterThan(0);
    expect(s.labels[6]).toBe('Piece 1');
    for (const i of [1, 2, 2, 3]) s = await tap({ token: s.token, cell: i });
    expect(s).toMatchObject({ over: true, won: true, taps: [], status: 'You won! · Done' });
    expect(s.before).toBeUndefined();
  });

  it('starts over when a token is foreign or its rules changed', async () => {
    const s = await tap({ token: 'nonsense', cell: 0 });
    expect(s.status).toBe('Started a new game');
    await admit('other', widget);
    expect((await tap({ token: s.token }, 'other')).status).toBe('Started a new game');
    await admit('race', widget);
    expect((await tap({ token: s.token })).status).toBe('Started a new game');
    expect((await a.as(null)('/widgets/race', { cell: 'x' })).status).toBe(400);
    expect((await a.as(null)('/widgets/race', { token: 5 })).status).toBe(400);
  });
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
  expect(one.open(`${t.slice(0, -2)}AA`)).toBeNull();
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
  for (let i = 0; i < 24 && !frame.over; i++) {
    expect(frame.taps.length).toBeGreaterThan(0);
    const open = frame.targets.length ? frame.targets : frame.taps;
    const seq = g.match.seq;
    ({ game: g, frame } = await tapWidget(rules, m, g, open[(i * 7) % open.length]));
    expect(g.match.seq > seq || frame.held !== null, frame.status).toBe(true);
  }
});

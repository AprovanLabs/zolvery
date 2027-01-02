import { expect, it } from 'vitest';
import { defineGame } from '../../core';
import { type Mini, type MiniPart, type MiniView, miniGrid } from '../../mini';
import type { Summarizer } from '../../summary';
import { directRules, ExecError, sandboxRules } from '../rules';
import { markMini, withSummary } from '../summary';
import { createMini } from './check';
import { layPreview, miniPreview, PREVIEW_ROOM, previewOf, tryPreview } from './preview';

const game = defineGame({
  name: 'Count',
  seats: [2, 4],
  setup: ({ seats }) => ({ n: 0, seats, secret: 'hidden' }),
  turn: (s) => s.n % s.seats,
  moves: {
    go(s) {
      s.n++;
    },
  },
  view: (s, seat) => ({ n: s.n, sees: seat === null ? null : s.secret }),
  bot: () => ['go'],
  end: (s) => (s.n >= 30 ? { winners: [0] } : null),
});
const board = miniGrid(3, 3, (i) => (i % 2 ? null : { piece: { seat: 0, a11y: 'Knight' } }));
const cards: MiniPart = {
  table: {
    piles: [
      { card: '3C', label: 'Pile', count: 4 },
      { card: { card: '4C', sub: 'Led', dim: true } },
    ],
  },
};
const dice: MiniPart = { dice: { dice: [1, 2, 3, 4], total: true } };
const scene = (shapes: unknown[], width = 200, height = 200) =>
  ({ scene: { width, height, label: 'Pond', shapes } }) as MiniPart;
const dots = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ circle: [10 + (i % 10) * 18, 20 + i, 5], fill: 1 }));

async function setup(view: MiniView | Mini['view'], more: Partial<Mini> = {}, sum?: Summarizer) {
  const mini: Mini = { view: typeof view === 'function' ? view : () => view, ...more };
  const rules = directRules(game, sum, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: ['Ann', 'Sam'].map((name) => ({ name, bot: null })),
  });
  const seen = await rules.call('view', { match, seat: null });
  return { rules, m, match, seen, mini };
}
const shownOf = async (view: MiniView, more?: Partial<Mini>) => {
  const { rules, match, seen } = await setup(view, more);
  return (await rules.preview!(match, seen)).shown!;
};
const trial = async (...a: Parameters<typeof setup>) => {
  const { rules, m } = await setup(...a);
  return tryPreview(rules, m);
};

it('draws one part and leaves out what only matters in play', async () => {
  const shown = await shownOf({ parts: [dice, cards, { hand: { cards: ['AS'] } }] });
  const v = miniPreview(shown, 2, true)!;
  expect(v.part.kind).toBe('table');
  const text = JSON.stringify(v);
  for (const gone of ['AS', 'Pile', 'count', 'Led', 'dim', 'a11y'])
    expect(text).not.toContain(gone);
  expect(miniPreview(shown, 2, true, 'dice')!.part).toMatchObject({ kind: 'dice' });
  expect(miniPreview(shown, 2, true, 'grid')).toBeNull();
  expect(miniPreview(await shownOf({ parts: [cards, board] }), 2, true)!.part.kind).toBe('grid');
  const none = async (part: MiniPart) =>
    expect(miniPreview(await shownOf({ parts: [part] }), 2, true)).toBeNull();
  await none({ dice: { dice: [] } });
  await none({ table: { piles: [{ card: { back: true } }, { seat: 1 }] } });
  await none(scene([{ text: 'No bids yet', at: [100, 50], size: 20 }]));
  await none(scene([0, 1, 2, 3].map((i) => ({ rect: [i * 50, 0, 40, 40], fill: 'soft' }))));
});

it('keeps back private views of games that hide nothing themselves', async () => {
  const shown = await shownOf({ parts: [board], private: true });
  expect(miniPreview(shown, 2, false)).toBeNull();
  expect(miniPreview(shown, 2, true)).not.toBeNull();
  expect(miniPreview(await shownOf({ parts: [board] }, { preview: false }), 2, true)).toBeNull();
});

it('seats one card for each player around the table', async () => {
  const shown = await shownOf({
    parts: [{ table: { piles: [{ card: '3C', seat: 1, won: true }, { seat: 0 }] } }],
  });
  expect(miniPreview(shown, 2, true)!.part).toMatchObject({
    trick: [{ seat: 1, card: { card: '3C' } }],
    winner: 1,
  });
});

it('fills its room and names the players', async () => {
  const wide = scene([...dots(4), { text: '{1}', at: [100, 50], size: 20 }], 400, 100);
  const v = miniPreview(await shownOf({ parts: [wide] }), 2, true)!;
  expect(v.wide).toBe(true);
  const l = layPreview(v, undefined, ['Ann', 'Sam'])!;
  expect(l.marks.flatMap((m) => (m.text ? [m.text.text] : []))).toEqual(['Sam']);
  expect(l.h * l.k).toBeLessThanOrEqual(PREVIEW_ROOM.wide.h + 0.01);
  expect(miniPreview(await shownOf({ parts: [wide] }), 6, true)!.wide).toBeUndefined();
});

it('names the pieces of players whose pieces lack seat colors', async () => {
  const plain = await shownOf({ parts: [board], sides: [{ seat: 0 }, { seat: 1 }] });
  expect(miniPreview(plain, 2, true)!.sides).toBeUndefined();
  const stones = await shownOf({ parts: [board], sides: [{ tone: 'dark' }, { tone: 'light' }] });
  expect(miniPreview(stones, 2, true)!.sides).toHaveLength(2);
});

it('asks for the summary and the spectators view together', async () => {
  const asked: unknown[] = [];
  const sum: Summarizer = (v, ctx) => {
    asked.push(Object.keys(ctx).sort());
    return { note: `${v.sees}` };
  };
  const s = await setup(
    (v, ctx) => ({ parts: [board], prompt: `${v.sees} ${ctx.watching}` }),
    {},
    sum,
  );
  const both = await s.rules.preview!(s.match, s.seen);
  expect(both.summary).toEqual({ note: 'null' });
  expect(both.shown!.prompt).toBe('null true');
  await s.rules.summarize!(s.match, s.seen);
  expect(asked[0]).toEqual(asked[1]);

  const alone = await setup({ parts: [board], scores: [1, 2], unit: 'points' });
  expect((await previewOf(alone.rules, alone.match, alone.seen, true, 'grid')).summary).toEqual({
    scores: [1, 2],
    unit: 'points',
  });
});

it('keeps the summary when the view fails', async () => {
  const sum: Summarizer = () => ({ note: 'Fine' });
  const s = await setup(
    () => {
      throw new Error('Broken');
    },
    {},
    sum,
  );
  expect(await previewOf(s.rules, s.match, s.seen, true, 'grid')).toEqual({
    summary: { note: 'Fine' },
    view: null,
  });
  expect((await tryPreview(s.rules, s.m)).failed).toContain('Broken');

  let kind = 'budget';
  const run = createMini({ view: () => ({ parts: [board] }) }, sum);
  const rules = sandboxRules(
    {
      run: (_, [input]: any) => {
        if (input.ask === 'preview') throw new ExecError(kind, 'No');
        return run(input);
      },
    },
    withSummary('rules;globalThis.__run;', markMini('sum')),
  );
  expect(await rules.preview!(s.match, s.seen)).toEqual({ summary: { note: 'Fine' }, shown: null });
  kind = 'busy';
  await expect(rules.preview!(s.match, s.seen)).rejects.toThrow('No');
});

it('chooses one kind of part for the whole game', async () => {
  // A keypad shows now and then, and the cards most of the time.
  const t = await trial((v) => ({ parts: v.n % 5 === 0 ? [board] : [cards] }));
  expect(t).toMatchObject({ preview: true, kind: 'table' });
  expect(await trial({ parts: [board] })).toMatchObject({ preview: true, kind: 'grid' });
});

it('turns down views that read poorly', async () => {
  const why = async (...a: Parameters<typeof setup>) => (await trial(...a)).why;
  expect(await why({ parts: [board] }, { preview: false })).toBe('The game opts out');
  expect(await why({ parts: [{ dice: { dice: [3] } }] })).toMatch(/Too little/);
  const words = (n: number, size: number) =>
    Array.from({ length: n }, (_, i) => ({ text: 'Orchard', at: [100, 10 + i * 12], size }));
  expect(await why({ parts: [scene([...dots(2), ...words(6, 12)])] })).toBe('Mostly text');
  expect(await why({ parts: [scene([...dots(20), ...words(5, 4)])] })).toMatch(/too small/);
  // It falls through to the next kind.
  expect(await trial({ parts: [scene([...dots(2), ...words(6, 12)]), dice] })).toMatchObject({
    kind: 'dice',
  });
  const crowd = Array.from({ length: 30 }, (_, i) => ({
    piece: { seat: i % 2 },
    at: [10 + (i % 6) * 30, 10 + Math.floor(i / 6) * 30],
    size: 20,
  }));
  expect(await why({ parts: [scene(crowd)] })).toBe('Too crowded');
  const sketch: Summarizer = () => ({
    board: { rows: 6, cols: 3, cells: Array(18).fill(null) },
  });
  expect(await why({ parts: [cards] }, {}, sketch)).toBe('Its sketch shows more');
  expect(await why({ parts: [board] }, {}, sketch)).toBe('Its sketch shows more');
});

import { expect, it, vi } from 'vitest';
import { defineGame } from '../core';
import { MINI_INPUT, type MiniPart, type MiniView, miniGrid, miniPlaces } from '../mini';
import { sendParts } from '../runtime/bridge';
import { runMini } from '../runtime/mini/check';
import { describeMini } from '../runtime/mini/describe';
import { miniFrame } from '../runtime/mini/play';
import { directRules } from '../runtime/rules';
import {
  type GroupKind,
  IS,
  locate,
  locateBridge,
  readSighting,
  type Sighting,
  type Spot,
} from '.';
import { answerLocating } from './frame';
import { askText, packSighting, readLocate } from './wire';

const game = defineGame({
  name: 'Any',
  seats: [2, 2],
  setup: () => ({ n: 0 }),
  turn: () => 0,
  moves: {
    go(s) {
      s.n++;
    },
  },
  end: () => null,
});
const names = ['Ann', 'Sam'];

/** Finds each action of a view on a made-up screen. */
async function find(view: MiniView, seen: Sighting) {
  const mini = { view: () => view };
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: names.map((name) => ({ name, bot: null })),
  });
  const frame = miniFrame(m, match, 0, runMini(mini, match, match.state, 0), {});
  const d = describeMini(frame, { names });
  const at = locate(frame, d, seen);
  return d.actions.map((a) => at(a, a.targets));
}

type Bit = Partial<Spot>;
function screen(kind: GroupKind, bits: Bit[], cols = 0): Sighting {
  const spot = kind === 'grid' || kind === 'free' ? 'cell' : kind === 'hand' ? 'card' : 'control';
  return {
    w: 400,
    h: 600,
    groups: [{ kind, label: '', cols }],
    spots: bits.map((b, i) => ({
      kind: spot,
      id: '',
      label: '',
      text: '',
      group: 0,
      within: -1,
      is: IS.control | IS.live,
      x: (cols ? i % cols : i) * 50,
      y: (cols ? Math.floor(i / cols) : 0) * 50,
      w: 40,
      h: 40,
      ...b,
    })),
  };
}
const cells = (n: number, bit: (i: number) => Bit = (): Bit => ({})) =>
  screen(
    'grid',
    Array.from({ length: n * n }, (_, i) => ({ id: `${i}`, ...bit(i) })),
    n,
  );

const board: MiniView = {
  parts: [miniGrid(3, 3, (i) => (i === 6 || i === 7 ? { piece: { seat: 0 } } : null))],
  moves: [{ from: 6, to: 3, move: ['go', 1] }],
};
const held = (i: number) => (i === 6 || i === 7 ? IS.full : 0);

it('finds cells by index and draws travel', async () => {
  const seen = cells(3, (i) => ({ is: IS.control | held(i) | (i === 6 ? IS.live : 0) }));
  expect(await find(board, seen)).toEqual([{ at: [[6], [3]], travels: true }]);
  const pair: MiniView = {
    ...board,
    moves: [{ from: 6, to: 7, move: ['go', 1], a11y: { label: 'Pair them', icon: 'move' } }],
  };
  expect(
    await find(
      pair,
      cells(3, (i) => ({ is: held(i) })),
    ),
  ).toEqual([{ at: [[6], [7]] }]);
});

it('tells two boards apart by which can be played', async () => {
  const one = cells(3);
  const two: Sighting = {
    ...one,
    groups: [one.groups[0], one.groups[0]],
    spots: [
      ...one.spots.map((s) => ({ ...s, is: 0 })),
      ...one.spots.map((s) => ({ ...s, group: 1 })),
    ],
  };
  expect(await find(board, two)).toEqual([{ at: [[15], [12]], travels: true }]);
  const alike = { ...two, spots: two.spots.map((s) => ({ ...s, is: 0 })) };
  expect(await find(board, alike)).toEqual([null]);
});

it('refuses indexes the two sides disagree on', async () => {
  // Pieces elsewhere.
  expect(
    await find(
      board,
      cells(3, (i) => ({ is: i < 2 ? IS.full : 0 })),
    ),
  ).toEqual([null]);
  // Another shape.
  expect(await find(board, cells(4))).toEqual([null]);
  // Names that run the other way are followed by name.
  const named: MiniView = {
    parts: [miniGrid(3, 3, (i) => ({ a11y: `Station ${i + 1}` }))],
    moves: [{ to: 2, move: ['go', 1] }],
  };
  expect(
    await find(
      named,
      cells(3, (i) => ({ label: `Station ${i + 1}` })),
    ),
  ).toEqual([{ at: [[2]] }]);
  expect(
    await find(
      named,
      cells(3, (i) => ({ label: `Station ${9 - i}` })),
    ),
  ).toEqual([{ at: [[6]] }]);
  expect(
    await find(
      named,
      cells(3, (i) => ({ label: `Harbor ${9 - i}` })),
    ),
  ).toEqual([null]);
});

it('trusts a track only with evidence', async () => {
  const view: MiniView = {
    parts: [
      {
        track: {
          places: miniPlaces(4, 1, [
            [0, 0],
            [1, 0],
            [2, 0],
            [3, 0],
          ]),
          cells: [1, 2, 3, 4].map((n) => ({ a11y: `Stop ${n}` })),
        },
      },
    ],
    moves: [{ to: 'track:1', move: ['go', 1] }],
  };
  const row = (label: (i: number) => string) =>
    screen(
      'free',
      [0, 1, 2, 3].map((i) => ({ id: `${i}`, label: label(i) })),
    );
  expect(
    await find(
      view,
      row((i) => `Stop ${i + 1}`),
    ),
  ).toEqual([{ at: [[1]] }]);
  expect(
    await find(
      view,
      row(() => ''),
    ),
  ).toEqual([null]);
});

it('outlines a whole column that makes one move', async () => {
  const view: MiniView = {
    parts: [miniGrid(3, 3, () => null)],
    moves: [1, 4, 7].map((to) => ({ to, move: ['go', 1] as [string, number] })),
  };
  const seen = cells(3, (i) => ({ label: `Column ${(i % 3) + 1}, row ${3 - Math.floor(i / 3)}` }));
  expect(await find(view, seen)).toEqual([{ at: [[1, 7]] }]);
});

it('finds cards, piles, dice, and keys', async () => {
  const cards: MiniView = {
    parts: [{ hand: { cards: ['AS', '2H', 'KD'] } }],
    moves: [{ to: 'hand:1', move: ['go', 1] }],
  };
  const hand = (...ids: string[]) =>
    screen(
      'hand',
      ids.map((id) => ({ id })),
    );
  expect(await find(cards, hand('KD', 'AS', '2H'))).toEqual([{ at: [[2]] }]);
  expect(await find(cards, hand('3C', '4C', '2H'))).toEqual([null]);

  const table: MiniView = {
    parts: [{ table: { piles: [{ id: 'a', card: '3C' }] } }],
    moves: [{ to: 'table:a', move: ['go', 1] }],
  };
  const pile = screen('cards', [{ kind: 'pile' }, { kind: 'card', id: '3C', within: 0 }]);
  expect(await find(table, pile)).toEqual([{ at: [[0]] }]);

  const dice: MiniView = {
    parts: [{ dice: { dice: [2, 5, 5] } }],
    moves: [{ to: 2, move: ['go', 1] }],
  };
  const rolled = (...f: number[]) =>
    screen(
      'dice',
      f.map((n) => ({ kind: 'die', id: `${n}` })),
    );
  expect(await find(dice, rolled(2, 5, 5))).toEqual([{ at: [[2]] }]);
  expect(await find(dice, rolled(5, 2, 5))).toEqual([null]);

  const keys = screen(
    'keys',
    [...'abc'].map((id) => ({ kind: 'key', id })),
  );
  expect(
    await find(
      { parts: [{ keys: { keys: 'abc' } }], moves: [{ to: 'keys:1', move: ['go', 1] }] },
      keys,
    ),
  ).toEqual([{ at: [[1]] }]);
  expect(
    await find(
      {
        parts: [{ keys: { keys: 'abc' } }],
        moves: [{ enter: { length: 2, move: ['go', MINI_INPUT], a11y: 'Spell' } }],
      },
      keys,
    ),
  ).toEqual([{ at: [[0, 2]] }]);
});

const buttons = (...labels: string[]) =>
  screen(
    'other',
    labels.map((label) => ({ label })),
  );
const scene = (labels: string[], at?: [number, number][]): MiniPart => ({
  scene: {
    width: 200,
    height: 200,
    label: 'Map',
    shapes: [{ circle: [100, 100, 90], fill: 1 }],
    spots: labels.map((label, i) => {
      const [x, y] = at?.[i] ?? [(i % 4) * 50, Math.floor(i / 4) * 50];
      return { r: [x, y, 40, 40] as [number, number, number, number], label };
    }),
  },
});
const each = (n: number, label?: (i: number) => string): MiniView['moves'] =>
  Array.from({ length: n }, (_, to) => ({
    to,
    move: ['go', to] as [string, number],
    ...(label ? { a11y: label(to) } : {}),
  }));

it('finds cells by the coordinates in their labels', async () => {
  const what = ['shell', 'sand', 'rock', 'sand', 'shell', 'weed', 'weed', 'rock', 'sand'];
  const view: MiniView = {
    parts: [miniGrid(3, 3, (i, r, c) => ({ a11y: `Row ${r + 1}, column ${c + 1}, ${what[i]}` }))],
    moves: [{ to: 5, move: ['go', 1] }],
  };
  const drawn = (label: (i: number) => string) =>
    screen(
      'other',
      what.map((_, i) => ({ label: label(i) })),
      3,
    );
  expect(
    await find(
      view,
      drawn((i) => `Column ${(i % 3) + 1}, row ${Math.floor(i / 3) + 1}: ${what[i]}`),
    ),
  ).toEqual([{ at: [[5]] }]);
  const square = (i: number) => `${'abc'[i % 3]}${3 - Math.floor(i / 3)}`;
  expect(
    await find(
      view,
      drawn((i) => `${square(i)}, ${what[i]}`),
    ),
  ).toEqual([{ at: [[5]] }]);
  // Across notations, contents that disagree mean no match.
  expect(
    await find(
      view,
      drawn((i) => `${square(i)}, ${what[8 - i]}`),
    ),
  ).toEqual([null]);
});

it('finds buttons by name and shows nothing when unsure', async () => {
  const view: MiniView = {
    parts: [
      {
        choices: {
          items: [
            { id: 'a', label: 'Go home' },
            { id: 'b', label: 'Call' },
            { id: 'c', label: 'Restart' },
          ],
        },
      },
    ],
    moves: each(3, (i) => `Do thing ${i}`),
  };
  expect(
    await find(view, buttons('Start over', 'Go home with 3', 'Call Flint', 'Call Ash')),
  ).toEqual([{ at: [[1]] }, null, { at: [[0]] }]);
  // A picture with the same name is no button.
  const picture = screen('other', [{ kind: 'thing', label: 'Go home', is: IS.full }]);
  expect((await find(view, picture))[0]).toBeNull();
  // A control that says exactly what the move does.
  expect((await find(view, buttons('Do thing 1')))[1]).toEqual({ at: [[0]] });
});

it('finds places by distinctive words and draws travel between them', async () => {
  const view: MiniView = {
    parts: [scene(['Dev, empty hands', 'June, empty hands', 'Lena, holds socks'])],
    moves: [
      { from: 0, to: 2, move: ['go', 1], a11y: { label: 'Walk from Dev to Lena', icon: 'move' } },
    ],
  };
  const seen = buttons('June loves teapots', 'Lena loves socks', 'Dev loves cacti');
  expect(await find(view, seen)).toEqual([{ at: [[2], [1]], travels: true }]);
  expect(await find(view, buttons('June loves teapots', 'Ann loves socks'))).toEqual([null]);
});

it('settles look-alikes by where they sit', async () => {
  const at: [number, number][] = [
    [0, 0],
    [160, 0],
    [0, 160],
    [160, 160],
    [40, 80],
    [120, 80],
  ];
  const names = ['Oak', 'Pine', 'Elm', 'Ash', 'Red flag', 'Red flag'];
  const view: MiniView = { parts: [scene(names, at)], moves: [{ to: 5, move: ['go', 1] }] };
  const order = [5, 0, 1, 4, 2, 3];
  const seen = screen(
    'other',
    order.map((i) => ({ label: names[i], x: at[i][0] * 2, y: at[i][1] * 2 })),
  );
  expect(await find(view, seen)).toEqual([{ at: [[0]] }]);
});

it('finds numbered things to arrange', async () => {
  const view: MiniView = {
    parts: [{ groups: { groups: [{ items: [2, 7, 10] }], move: ['go', '$mini.0'] } }],
  };
  const seen = screen('other', [
    { label: '10 King' },
    { kind: 'card', label: '10, King', within: 0 },
    { label: '2' },
    { label: '7' },
    { label: 'Start' },
  ]);
  expect(await find(view, seen)).toEqual([{ at: [[2], [3], [0]] }]);
  expect(await find(view, screen('other', [{ label: '2' }, { label: 'Start' }]))).toEqual([null]);
});

it('carries a list and positions across the bridge', async () => {
  const seen = cells(3, (i) => ({ label: `Cell ${i}` }));
  expect(readSighting(packSighting(seen))).toEqual(seen);
  expect(readLocate(askText({ op: 'hold', id: '4', spots: [1, 2] }))).toEqual({
    op: 'hold',
    id: '4',
    spots: [1, 2],
  });
  expect(readLocate('some-element')).toBeNull();

  const asked: string[] = [];
  const b = locateBridge(
    () => 'next' as never,
    (t) => void asked.push(t),
  );
  const call = (args: object) => b.call('match', 'locate', args as never) as Promise<unknown>;
  expect(b.call('match', 'move', {})).toBe('next');
  expect(call({ id: '1', at: 0, part: 'x', last: true })).toMatchObject({ ok: false });

  const got = b.look(1000);
  await sendParts(async (p) => call({ id: '1', ...p }), packSighting(seen), 100);
  expect(await got).toEqual(seen);
  const tell = vi.fn();
  const drop = b.hold([2, 3], tell);
  expect(asked.at(-1)).toBe('zolvery-locate:hold:1:2,3');
  call({ id: '1', boxes: [[1, 2, 3, 4, 0, 0, 0.5], 0] });
  expect(tell).toHaveBeenCalledWith([{ x: 1, y: 2, w: 3, h: 4, r: 0, turn: 0, light: 0.5 }, null]);
  expect(call({ id: '1', boxes: [[1, 2, 3, 4, 0, 0, 9], 0] })).toMatchObject({ ok: false });
  drop();
  expect(asked.at(-1)).toBe('zolvery-locate:drop:1');
  expect(call({ id: '1', boxes: [0, 0] })).toMatchObject({ ok: false });
});

it('gives up on silence and malformed lists', async () => {
  const b = locateBridge(
    () => null as never,
    () => {},
  );
  expect(await b.look(5)).toBeNull();
  const bad = b.look(1000);
  b.call('match', 'locate', { id: '2', at: 0, part: '[1,2]', last: true });
  expect(await bad).toBeNull();
  const far = JSON.parse(packSighting(cells(2)));
  far[3][0][4] = 7;
  expect(readSighting(JSON.stringify(far))).toBeNull();
});

it('passes other notices on and survives a failure inside the frame', async () => {
  const other = vi.fn();
  const call = vi.fn(async () => ({ ok: true }));
  const r = answerLocating({ call, onReveal: other });
  r.onReveal('hello');
  expect(other).toHaveBeenCalledWith('hello');
  // There is no document here, so looking fails.
  r.onReveal(askText({ op: 'look', id: '1' }));
  await vi.waitFor(() =>
    expect(call).toHaveBeenCalledWith('match', 'locate', { id: '1', failed: true }),
  );
});

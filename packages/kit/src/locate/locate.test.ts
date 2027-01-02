import { expect, it, vi } from 'vitest';
import { defineGame } from '../core';
import { MINI_INPUT, type MiniPart, type MiniView, miniGrid, miniPlaces } from '../mini';
import { sendParts } from '../runtime/bridge';
import { runMini } from '../runtime/mini/check';
import { describeMini } from '../runtime/mini/describe';
import { miniFrame } from '../runtime/mini/play';
import { directRules } from '../runtime/rules';
import {
  type Around,
  coordMemory,
  coordsOf,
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

async function moment(view: MiniView) {
  const mini = { view: () => view };
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: names.map((name) => ({ name, bot: null })),
  });
  const frame = miniFrame(m, match, 0, runMini(mini, match, match.state, 0), {});
  return { frame, d: describeMini(frame, { names }) };
}

/** Finds each action of a view on a made-up screen. */
async function find(view: MiniView, seen: Sighting) {
  const { frame, d } = await moment(view);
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
  // A key alone doesn't show the word it makes.
  expect(
    await find(
      {
        parts: [{ keys: { keys: 'abc' } }],
        moves: [{ to: 'keys:1', move: ['go', 1], a11y: 'Change to born' }],
      },
      keys,
    ),
  ).toEqual([{ at: [[1]], partial: true }]);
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

const go = (n: number): [string, number] => ['go', n];

it('says when an outline leaves out part of a move', async () => {
  const view: MiniView = {
    parts: [scene(['Harbor', 'Meadow', 'Quarry', 'Secret door'])],
    moves: [
      { to: 0, label: 'Rest', move: go(1) },
      { to: 0, label: 'Trade', move: go(2) },
      { to: 1, move: go(3), a11y: { label: 'Move the cart on 2 to 5', icon: 'move' } },
      { from: 2, to: 3, move: go(4) },
    ],
  };
  const got = await find(view, buttons('Harbor', 'Meadow', 'Quarry'));
  expect(got).toEqual([
    { at: [[0]], partial: true },
    { at: [[0]], partial: true },
    { at: [[1]], partial: true },
    { at: [[2]], partial: true },
  ]);
});

it('outlines runs of cells named in a move', async () => {
  const seen = cells(3, (i) => ({
    label: [i < 3 && '1 Across', i % 3 === 0 && '1 Down'].filter(Boolean).join(' and ') || 'Block',
  }));
  const view: MiniView = {
    parts: [scene(['1 Down, 3 letters', 'All clues'])],
    moves: [
      { to: 0, move: go(1) },
      { to: 1, label: 'Choose 1 Across', move: go(2) },
      { to: 1, label: 'Choose 9 Across', move: go(3) },
    ],
  };
  expect(await find(view, seen)).toEqual([{ at: [[0, 6]] }, { at: [[0, 2]] }, null]);

  const fit = cells(3, (i) => ({ label: i % 3 === 1 ? '3 down, empty' : 'Block' }));
  const slots: MiniView = {
    parts: [scene(['3 letters down from row 1, column 2', '5 letters down from row 1, column 2'])],
    moves: each(2),
  };
  expect(await find(slots, fit)).toEqual([{ at: [[1, 7]] }, null]);
});

it('finds cards in piles, empty places, and details after a colon', async () => {
  const view: MiniView = {
    parts: [scene(['Three of hearts in column 1', 'Empty free cell 1'])],
    moves: [{ from: 0, to: 1, move: go(1) }],
  };
  const seen = screen('cards', [
    { kind: 'pile', label: 'Free cell 1: empty' },
    { kind: 'pile', label: 'Free cell 2: empty' },
    { kind: 'pile', label: 'Column 1: Two of clubs, Three of hearts' },
    { kind: 'card', id: '2C', label: 'Two of clubs', within: 2 },
    { kind: 'card', id: '3H', label: 'Three of hearts', within: 2 },
  ]);
  expect((await find(view, seen))[0]?.at).toEqual([[4], [0]]);

  const orders: MiniView = {
    parts: [scene(['Left order: 2 apples for 5 points', 'Right order: 1 fish for 3 points'])],
    moves: each(2),
  };
  expect(
    await find(
      orders,
      buttons('Order: 1 fish for 3 points, 1 missing', 'Order: 2 apples for 5 points'),
    ),
  ).toEqual([{ at: [[1]] }, { at: [[0]] }]);
});

it('finds things by their owner, their order, and the tool they press', async () => {
  const nests: MiniView = { parts: [scene(["Sam's keys", 'Your keys'])], moves: each(2) };
  const thing = (label: string, group: number, within = -1): Bit => ({
    kind: 'thing',
    label,
    group,
    within,
    is: IS.full,
  });
  const seen = screen('other', [
    thing('All nests', 0),
    thing('Keys: 1 hoard', 1, 0),
    thing('Bells: 0 hoards', 1, 0),
    thing('Keys: 0 hoards', 2, 0),
    thing('Bells: 2 hoards', 2, 0),
  ]);
  seen.groups = ['', "Sam's nest", 'Your nest'].map((label) => ({ kind: 'other', label, cols: 0 }));
  expect(await find(nests, seen)).toEqual([{ at: [[1]] }, { at: [[3]] }]);

  const army: MiniView = {
    parts: [
      {
        groups: {
          ordered: true,
          groups: [{ items: ['Flag', { label: 'Trap', value: 1 }, { label: 'Trap', value: 2 }] }],
          move: ['go', '$mini.0'],
        },
      },
    ],
  };
  const laid = cells(3, (i) => ({
    label: `${'abc'[i % 3]}${3 - Math.floor(i / 3)}, ${['flag', 'trap', 'trap'][i - 6] ?? 'empty'}`,
    is: i >= 6 ? IS.full : 0,
  }));
  expect(await find(army, laid)).toEqual([{ at: [[6], [7], [8]] }]);

  const menu: MiniView = {
    parts: [miniGrid(3, 3, () => null)],
    moves: [
      { to: 'menu', move: go(1), label: 'Get a hint' },
      { to: 'menu', move: go(2), label: 'Finish early', a11y: 'Finish early for today' },
    ],
  };
  const tools = screen('other', [{ id: 'hint', label: 'Hint' }, { label: 'Finish early' }]);
  expect(await find(menu, tools)).toEqual([{ at: [[0]] }, { at: [[1]] }]);
});

it('finds cells without coordinates by the shape of their board', async () => {
  const at: [number, number][] = [
    [1, 0],
    [0, 1],
    [1, 1],
    [2, 1],
    [0, 2],
    [2, 2],
  ];
  const faces = ['', '12', '', '7', '30', '5'];
  const view: MiniView = {
    parts: [
      {
        track: {
          places: miniPlaces(3, 3, at),
          cells: at.map(([c, r], i) => ({
            ...(faces[i] ? { text: faces[i] } : {}),
            a11y: `${faces[i] || 'Empty gap'} in row ${r + 1}, column ${c + 1}`,
          })),
        },
      },
    ],
    moves: [{ to: 'track:2', move: ['go', 1] }],
  };
  const drawn = (face: (i: number) => string) =>
    screen(
      'other',
      at.map(([c, r], i) => ({
        label: `${face(i) || 'Empty'}. Sum`,
        text: face(i),
        x: c * 80,
        y: r * 80,
      })),
    );
  expect(
    await find(
      view,
      drawn((i) => faces[i]),
    ),
  ).toEqual([{ at: [[2]] }]);
  expect(
    await find(
      view,
      drawn((i) => (i === 1 ? '99' : faces[i])),
    ),
  ).toEqual([null]);
});

// Coordinates.

const around = (seen: Sighting, more: Partial<Around> = {}): Sighting => ({
  ...seen,
  around: {
    light: 1,
    beside: [],
    boards: seen.groups.map(() => null),
    holders: [],
    busy: seen.spots.map(() => 0),
    ...more,
  },
});
const inset = (seen: Sighting, by = 40): Sighting => ({
  ...seen,
  spots: seen.spots.map((s) => ({ ...s, x: s.x + by, y: s.y + by })),
});
async function coords(view: MiniView, seen: Sighting, memory = coordMemory()) {
  const { frame, d } = await moment(view);
  return coordsOf(frame, d, seen, memory);
}
const on = (c: Awaited<ReturnType<typeof coords>>, side: string) =>
  c.labels
    .filter((l) => l.at === side)
    .map((l) => l.text)
    .join(' ');

const rc = (i: number) => `row ${Math.floor(i / 5) + 1}, column ${(i % 5) + 1}`;
const field = (say = (i: number) => `Dig at ${rc(i)}`): MiniView => ({
  parts: [miniGrid(5, 5, (i) => ({ a11y: `${rc(i)}, soil` }))],
  moves: [0, 7, 24].map((to) => ({ to, move: go(to), a11y: say(to) })),
});

it('labels the rows and columns that moves name', async () => {
  const seen = inset(cells(5));
  const c = await coords(field(), seen);
  expect(on(c, 'top')).toBe('1 2 3 4 5');
  expect(on(c, 'left')).toBe('1 2 3 4 5');
  expect(c.labels[0]).toEqual({ text: '1', x: 60, y: 30, at: 'top' });
  expect(c.anchors).toEqual([0, 24]);

  const cols = await coords(
    field((i) => `Drop in column ${(i % 5) + 1}`),
    seen,
  );
  expect(on(cols, 'top')).toBe('1 2 3 4 5');
  expect(on(cols, 'left')).toBe('');
  // Places are read as spoken moves are.
  const spoken = await coords(
    field((i) => `Dig in column ${(i % 5) + 1} of row ${Math.floor(i / 5) + 1}`),
    seen,
  );
  expect(spoken.labels).toEqual(c.labels);
  expect(
    (
      await coords(
        field(() => 'Dig here'),
        seen,
      )
    ).labels,
  ).toEqual([]);
  // Too small a board to need them.
  const small: MiniView = {
    parts: [miniGrid(3, 3, () => null)],
    moves: [{ to: 4, move: go(1) }],
  };
  expect((await coords(small, inset(cells(3)))).labels).toEqual([]);
});

it('keeps labels between turns and makes room beside a tight board', async () => {
  const memory = coordMemory();
  const seen = cells(5);
  const c = await coords(field(), seen, memory);
  expect(c.need.left).toBeGreaterThan(0);
  expect(c.need.top).toBeGreaterThan(0);
  const waiting: MiniView = { ...field(), moves: [] };
  expect((await coords(waiting, seen, memory)).labels).toEqual(c.labels);
  expect((await coords(waiting, seen)).labels).toEqual([]);
});

it('labels squares with letters and skips what the board prints', async () => {
  const sq = (i: number) => `${'abcde'[i % 5]}${5 - Math.floor(i / 5)}`;
  const view: MiniView = {
    parts: [miniGrid(5, 5, (i) => ({ a11y: i % 2 ? `Pawn at ${sq(i)}` : sq(i) }))],
    moves: [{ to: 6, move: go(1), a11y: `Go to ${sq(6)}` }],
  };
  const seen = inset(cells(5, (i) => ({ label: sq(i) })));
  const c = await coords(view, seen);
  expect(on(c, 'bottom')).toBe('a b c d e');
  expect(c.labels.find((l) => l.at === 'left' && l.text === '5')?.y).toBe(60);
  const printed = around(seen, {
    beside: c.labels.map((l) => ({ text: l.text, x: l.x - 4, y: l.y - 5, w: 8, h: 10 })),
  });
  expect((await coords(view, printed)).labels).toEqual([]);
  // Clues that match a few labels by chance are not printed labels.
  const clues = around(seen, {
    beside: c.labels
      .filter((l) => l.at === 'left')
      .map((l, i) => ({ text: i < 3 ? l.text : '9', x: l.x - 4, y: l.y - 5, w: 8, h: 10 })),
  });
  expect((await coords(view, clues)).labels).toHaveLength(10);
});

it('numbers points that moves name', async () => {
  const pts = [1, 2, 3, 4, 5, 6, 7, 8];
  const view: MiniView = {
    parts: [scene(pts.map((n) => `Point ${n}, empty`))],
    moves: [{ from: 0, to: 5, move: go(1), a11y: 'Move 1 to 6' }],
  };
  const tall = inset(
    screen(
      'other',
      pts.map((n, i) => ({
        label: `Point ${n}, empty`,
        x: (i % 4) * 40,
        y: i < 4 ? 0 : 150,
        w: 30,
        h: 150,
      })),
    ),
  );
  const c = await coords(view, tall);
  expect(on(c, 'top')).toBe('1 2 3 4');
  expect(on(c, 'bottom')).toBe('5 6 7 8');

  const stalls: MiniView = {
    parts: [scene(pts.slice(0, 4).map((n) => `Stall ${n}: apples`))],
    moves: each(4, (i) => `Take apples at stall ${i + 1}`),
  };
  const row = (text = (_: number) => '') =>
    inset(
      screen(
        'other',
        pts
          .slice(0, 4)
          .map((n) => ({ label: `Stall ${n}: apples`, text: text(n), w: 60, h: 60, x: n * 70 })),
      ),
    );
  expect(on(await coords(stalls, row()), 'in')).toBe('1 2 3 4');
  expect(
    (
      await coords(
        stalls,
        row((n) => `${n}`),
      )
    ).labels,
  ).toEqual([]);
  const quiet: MiniView = { ...stalls, moves: each(4, () => 'Take apples') };
  expect((await coords(quiet, row())).labels).toEqual([]);
});

it('numbers the places things are taken from', async () => {
  const view: MiniView = {
    parts: [scene(['2 plums from bowl 1', '1 plum from bowl 2', '3 figs from bowl 2'])],
    moves: [
      { to: 0, move: go(1), a11y: 'Take 2 plums from bowl 1' },
      { to: 1, move: go(2), a11y: 'Take 1 plum from bowl 2' },
    ],
  };
  const seen = screen('other', [
    { label: '2 plums from bowl 1', x: 20, y: 20 },
    { label: '1 plum from bowl 2', x: 220, y: 20 },
    { label: '3 figs from bowl 2', x: 270, y: 20 },
    { kind: 'thing', label: 'Bowl 3, empty', x: 0, y: 200, w: 180, h: 80, is: IS.full },
    { kind: 'thing', label: 'Bowl 4, empty', x: 200, y: 200, w: 180, h: 80, is: IS.full },
  ]);
  const holders = [1, 2].map((n) => ({ text: `Bowl ${n}`, x: (n - 1) * 200, y: 0, w: 180, h: 80 }));
  const c = await coords(view, around(seen, { holders }));
  expect(on(c, 'in')).toBe('1 2 3 4');
  expect(c.labels[1].x).toBeLessThan(220);
});

it('asks beside other questions without disturbing them', async () => {
  const seen = around(cells(2), {
    beside: [{ text: 'a', x: 1, y: 2, w: 3, h: 4 }],
    boards: [[0, 0, 90, 90]],
    busy: [0, 1, 15, 4],
  });
  expect(readSighting(packSighting(seen))).toEqual(seen);
  const bad = JSON.parse(packSighting(seen));
  bad[4][4] = 'zz';
  expect(readSighting(JSON.stringify(bad))).toBeNull();

  const b = locateBridge(
    () => null as never,
    () => {},
  );
  const call = (args: object) => b.call('match', 'locate', args as never) as Promise<unknown>;
  const got = b.look(1000);
  await sendParts(async (p) => call({ id: '1', ...p }), packSighting(cells(2)), 500);
  await got;
  const tell = vi.fn();
  b.hold([1], tell);
  const side = b.side.look(1000);
  await sendParts(async (p) => call({ id: 's-1', ...p }), packSighting(seen), 500);
  expect(await side).toEqual(seen);
  call({ id: '1', boxes: [0] });
  expect(tell).toHaveBeenCalledWith([null]);
});

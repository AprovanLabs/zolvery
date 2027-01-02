import { expect, it } from 'vitest';
import { defineGame, refuse } from '../../core';
import { MINI_INPUT, type Mini, type MiniView, miniGrid, miniPlaces, miniTrick } from '../../mini';
import { directRules } from '../rules';
import { attachArt, runMini, SUBMIT } from './check';
import { describeMini, miniGaps, miniInputMove, nameSeats, teller } from './describe';
import { layMini, miniRoom } from './layout';
import { figureSvgs } from './paint';
import { miniFrame, playMini, seatMini, startMini } from './play';
import { CONTROL, type MiniHeld, miniMoves, reach, settleHeld, tapMini } from './select';
import { tryMini } from './trial';

const game = defineGame({
  name: 'Count',
  seats: [2, 4],
  setup: ({ seats }) => ({ n: Array<number>(seats).fill(0), turn: 0, last: '' }),
  turn: (s) => s.turn,
  moves: {
    go(s, x: unknown, { seat }) {
      if (x === 'no') refuse('Not that');
      s.n[seat]++;
      s.last = JSON.stringify(x ?? null);
      s.turn = (seat + 1) % s.n.length;
    },
  },
  view: (s, seat) => ({ ...s, sees: seat }),
  bot: () => ['go', 1],
  end: (s) => (s.n.includes(3) ? { winners: [s.n.indexOf(3)] } : null),
});
const seed = 'ab'.repeat(32);
const day = '2027-01-01';
const names = ['Ann', 'Sam'];
const board = miniGrid(2, 2, (i) => (i ? null : { piece: { seat: 0, a11y: 'Knight' } }));
const buttons = { choices: { items: [{ id: 'ok', label: 'Go', main: true }] } };

async function setup(view: MiniView | Mini['view'], more: Partial<Mini> = {}) {
  const mini: Mini = { view: typeof view === 'function' ? view : () => view, ...more };
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed,
    day,
    seats: names.map((name) => ({ name, bot: null })),
  });
  const shown = runMini(mini, match, match.state, 0);
  const frame = (held: MiniHeld = {}) => miniFrame(m, match, 0, shown, held);
  return { rules, m, match, shown, frame };
}

/** Taps in turn and returns the move made. */
function taps(s: Awaited<ReturnType<typeof setup>>['shown'], ...cells: number[]) {
  let t: ReturnType<typeof tapMini> = { held: {}, move: null };
  for (const c of cells) t = tapMini(s, settleHeld(s, JSON.parse(JSON.stringify(t.held))), c);
  return t;
}

it('fills in names', () => {
  expect(nameSeats("{1} took {0's} card", 0, names)).toBe('Sam took your card');
  expect(nameSeats('{0} {0:take|takes} it', 0, names)).toBe('You take it');
  expect(nameSeats('{0} {0:take|takes} it', 1, names)).toBe('Ann takes it');
});

it('follows paths and asks between moves that share one', async () => {
  const { shown } = await setup({
    parts: [board],
    moves: [
      { path: [0, 1, 2], move: ['go', 1] },
      { from: 0, to: 3, move: ['go', 2], label: 'Two' },
      { from: 0, to: 3, move: ['go', 3], label: 'Three' },
    ],
  });
  expect(taps(shown, 0).held.path).toEqual([0]);
  expect(taps(shown, 0, CONTROL.idle).held).toEqual({});
  expect(taps(shown, 0, 1, 2).move).toEqual(['go', 1]);
  expect(taps(shown, 0, 3).move).toBeNull();
  expect(taps(shown, 0, 3, CONTROL.choose + 1).move).toEqual(['go', 3]);
});

it('picks, enters, and chooses numbers', async () => {
  const { shown, frame } = await setup({
    parts: [
      { dice: { dice: [1, 1, 5] } },
      buttons,
      {
        id: 'bid',
        choices: {
          range: { min: 0, max: 100, step: 5, label: 'Bid {n}', move: ['go', MINI_INPUT] },
        },
      },
      { keys: { keys: 'abc', layout: 'rack' } },
    ],
    moves: [
      {
        pick: {
          submit: 'choices:ok',
          alike: [[0, 1]],
          sets: [{ set: [0] }, { set: [0, 2] }],
          move: ['go', MINI_INPUT],
        },
      },
      { enter: { length: 2, as: 'upper', move: ['go', MINI_INPUT], a11y: 'Spell' } },
    ],
  });
  expect(taps(shown, 1000).move).toBeNull();
  expect(taps(shown, 1, 1000).move).toEqual(['go', [0]]);
  expect(taps(shown, 2, 1000).move).toEqual(['go', [0, 2]]);
  expect(taps(shown, 3000, 3000, 3001, CONTROL.enter).move).toEqual(['go', 'AB']);
  expect(taps(shown, CONTROL.range + 7, CONTROL.range + 8).move).toEqual(['go', 5]);

  const { actions } = describeMini(frame(), { names });
  const enter = actions.find((a) => a.kind === 'enter')!;
  expect(enter.label).toBe('Spell');
  expect(miniInputMove(shown, enter, 'ca')).toEqual(['go', 'CA']);
  expect(miniInputMove(shown, enter, 'aa')).toBeNull();
  const bid = actions.find((a) => a.kind === 'range')!;
  expect(miniInputMove(shown, bid, 35)).toEqual(['go', 35]);
  expect(miniInputMove(shown, bid, 33)).toBeNull();
});

it('keeps the chosen tool across turns', async () => {
  const { shown } = await setup({
    parts: [
      board,
      {
        choices: {
          tool: true,
          items: [
            { id: 'a', label: 'A' },
            { id: 'b', label: 'B' },
          ],
        },
      },
    ],
    moves: [
      { to: 1, tool: 'a', move: ['go', 'a'] },
      { to: 1, tool: 'b', move: ['go', 'b'] },
    ],
  });
  expect(taps(shown, 1).move).toEqual(['go', 'a']);
  expect(taps(shown, 1001, 1)).toEqual({ held: { tool: 'b' }, move: ['go', 'b'] });
});

it('describes pieces, moves, and state in words', async () => {
  const { frame } = await setup({
    prompt: "{1's} move is done",
    a11y: { label: 'Round two', about: ['First to three', false], later: 'ignored' } as never,
    scores: [1, 2],
    unit: 'points',
    parts: [
      { ...board, a11y: 'Field' },
      { hand: { cards: ['AS'] } },
      { stats: [{ value: 4, a11y: 'Four left' }] },
    ],
    moves: [
      { from: 0, to: 3, move: ['go', 1], a11y: { label: 'Leap', aliases: ['jump'], icon: 'up' } },
      { to: 'hand:0', move: ['go', 2] },
    ],
  });
  const d = describeMini(frame(), { names });
  expect(d).toMatchObject({
    label: 'Round two',
    about: ['First to three'],
    status:
      "Your turn · Sam's move is done · Round two · First to three · You 1 points, Sam 2 points",
    turn: 'Your turn',
    prompt: "Sam's move is done",
    unit: 'points',
  });
  expect(d.sides[1]).toMatchObject({ label: 'Sam', score: 2 });
  expect(d.groups[0].label).toBe('Field');
  expect(d.groups[0].things[0]).toMatchObject({
    piece: { label: 'Knight' },
    seat: 0,
    at: [0, 0],
    live: true,
  });
  expect(d.groups[0].things[1]).toMatchObject({ label: 'Row 1, column 2, empty', guessed: true });
  expect(d.groups[1].things[0].label).toMatch(/ace of spades/i);
  expect(d.actions[0]).toMatchObject({
    kind: 'move',
    label: 'Leap',
    aliases: ['jump'],
    icon: 'up',
    move: ['go', 1],
  });
  expect(d.actions[1].guessed).toBe(true);
  expect(miniGaps(frame())).toEqual([]);
});

it('works out positions, extremes, aliases, and icons', async () => {
  const { frame, shown } = await setup(
    {
      parts: [
        miniGrid(5, 5, (i) =>
          i === 20
            ? { piece: { seat: 0, a11y: { thing: 'horse' } } }
            : i === 10
              ? { piece: { seat: 1, a11y: { thing: 'horse' } } }
              : i === 24
                ? { piece: { seat: 0, a11y: { thing: 'horse' } } }
                : null,
        ),
        { hand: { cards: ['2C', 'TH', 'KS'] } },
        {
          choices: {
            items: [
              { id: 'bank', label: 'Bank' },
              { id: 'b', label: 'Pass' },
            ],
          },
        },
      ],
      moves: [
        { from: 20, to: 10, move: ['go', 1] },
        { from: 24, to: 23, move: ['go', 2], a11y: { about: ['blocks the door'] } },
        { to: 'hand:0', move: ['go', 3] },
        { to: 'hand:1', move: ['go', 4] },
        { to: 'choices:bank', move: ['go', 5] },
        { to: 'choices:b', move: ['go', 6] },
      ],
    },
    { things: { horse: { label: 'knight', about: ['jumps'], aliases: ['horse'] } } },
  );
  const d = describeMini(frame(), { names });
  const [take, slide, low, high, bank, pass] = d.actions;
  expect(d.groups[0].things[20]).toMatchObject({
    label: 'Row 5, column 1, your knight',
    about: ['jumps'],
  });
  expect(take).toMatchObject({ icon: 'attack', aliases: expect.arrayContaining(['horse']) });
  expect(take.label).toMatch(/^Capture Sam's knight/);
  expect(take.derived).toContain('moves up, 2 squares');
  expect(take.derived).toContain('leftmost piece that can move');
  expect(slide).toMatchObject({ icon: 'left', about: ['blocks the door'] });
  expect(low.derived).toContain('lowest, smallest, fewest of these');
  expect(high).toMatchObject({ icon: 'card', value: 10 });
  expect(high.derived).toEqual(expect.arrayContaining(['10 of hearts', 'red ten']));
  expect(bank.icon).toBe('score');
  expect(bank.aliases).toContain('cash in');
  expect(pass).toMatchObject({ icon: 'pass', aliases: expect.arrayContaining(['skip']) });
  expect(d.groups[1].things[2].derived).toContain('highest, biggest, most');

  // Screen readers hear what the game says and none of what was worked out.
  const say = teller(shown, {}, 0, names).say;
  expect(say(20)).toBe('Row 5, column 1, your knight, jumps');
  expect(say(1001)).toBe('Ten of hearts');
  expect(teller(shown, { path: [24] }, 0, names).say(23)).toMatch(/blocks the door$/);
});

it('plays a described action in one step', async () => {
  const { rules, m } = await setup({
    parts: [board],
    moves: [{ from: 0, to: 3, move: ['go', 1], a11y: 'Leap' }],
  });
  const start = await startMini(rules, m, { seed, day });
  const [a] = describeMini(start.frame, { names }).actions;
  const next = await playMini(rules, m, start.game, a.move!);
  expect(next.game.match.seq).toBeGreaterThan(start.game.match.seq);
});

it('refuses unknown icons and things', async () => {
  const view = (a11y: object): MiniView => ({
    parts: [board],
    moves: [{ to: 1, move: ['go'], a11y }],
  });
  await expect(setup(view({ icon: 'nope' }))).rejects.toThrow(/icon/);
  await expect(setup(view({ thing: 'nope' }))).rejects.toThrow(/thing/);
});

it('points out what is left unsaid', async () => {
  const { frame } = await setup({
    parts: [miniGrid(1, 2, () => ({ piece: { seat: 0 } })), { stats: [{ value: 3 }] }],
    moves: [
      { to: 0, move: ['go', 1], a11y: 'Same' },
      { to: 1, move: ['go', 2], a11y: 'Same' },
    ],
  });
  expect(miniGaps(frame()).join('\n')).toMatch(/grid[\s\S]*stats[\s\S]*both called[\s\S]*view/);
});

it('lays out every kind of part with labels', async () => {
  const views: MiniView[] = [
    { parts: [board], moves: [{ to: 1, move: ['go'] }] },
    { parts: [miniGrid(2, 2, () => ({ card: 'QH' }))], moves: [{ to: 1, move: ['go'] }] },
    {
      parts: [
        {
          groups: {
            groups: [
              { label: 'Red', items: ['a', 'b'] },
              { label: 'Blue', items: ['c', 'd'] },
            ],
            move: ['go', MINI_INPUT],
          },
        },
      ],
    },
    {
      parts: [
        {
          track: {
            places: miniPlaces(3, 1, [
              [0, 0],
              [1, 0],
              [2, 0],
            ]),
            cells: [{ piece: { seat: 1 } }, null, null],
            links: [
              [0, 1],
              [1, 2],
            ],
          },
        },
      ],
      moves: [{ to: 'track:e1', move: ['go'] }],
    },
    miniTrick({ me: 0, myTurn: true, result: null } as never, {
      hand: ['AS', '2H'],
      trick: [{ seat: 1, card: 'KS' }],
      play: (c) => ['go', c],
      center: { value: 3, a11y: 'Prize 3' },
    }),
    {
      parts: [
        {
          table: {
            piles: [
              { id: 'a', card: { back: true }, count: 9, label: 'Stock' },
              { card: '3C', seat: 1 },
            ],
          },
        },
      ],
      moves: [{ to: 'table:a', move: ['go'] }],
    },
    {
      parts: [{ table: { piles: [{ cards: ['3C', '4C'], value: 7 }] } }],
      moves: [{ to: 'table:0.1', move: ['go'] }],
    },
    {
      parts: [
        { dice: { dice: [2, 5], total: true } },
        { stats: [{ label: 'Left', value: 2, of: 5, look: 'meter' }] },
      ],
      moves: [{ to: 1, move: ['go'] }],
    },
    { parts: [buttons], moves: [{ to: 0, move: ['go'] }] },
    { parts: [{ choices: { range: { min: 1, max: 5, move: ['go', MINI_INPUT] } } }] },
    {
      parts: [{ keys: { layout: 'letters' } }],
      moves: [{ enter: { length: 5, move: ['go', MINI_INPUT] } }],
    },
    {
      parts: [{ roster: { players: [{ seat: 1, tag: 'Ready' }] } }],
      moves: [{ to: 'roster:1', move: ['go'] }],
    },
    {
      parts: [
        {
          scene: {
            width: 100,
            height: 100,
            label: 'Pond',
            shapes: [{ circle: [50, 50, 30], fill: 1 }],
            spots: [{ r: [20, 20, 60, 60], label: 'Stone', round: true }],
          },
        },
      ],
      moves: [{ to: 0, move: ['go'] }],
    },
  ];
  for (const v of views) {
    const { shown, frame } = await setup(v);
    for (const watch of [false, true]) {
      const size = miniRoom(undefined, watch);
      const l = layMini(frame(), shown.setup!, size, {
        name: 'Count',
        names,
        picker: true,
        opens: true,
        tool: { again: true, label: 'New game' },
      });
      if (!watch) {
        expect(l.tight).toBeUndefined();
        expect(l.areas.some((a) => a.cell !== undefined)).toBe(true);
        expect(l.areas.some((a) => a.pick)).toBe(true);
      }
      expect(l.marks.length).toBeGreaterThan(0);
      for (const a of l.areas) {
        expect(a.label).toBeTruthy();
        expect(a.r.x + a.r.w).toBeLessThanOrEqual(size.w);
        expect(a.r.y + a.r.h).toBeLessThanOrEqual(size.h);
      }
    }
  }
});

it('offers to submit what was typed', async () => {
  for (const keys of [
    { layout: 'letters' as const },
    { keys: 'abc' },
    { keys: 'abc', bare: true },
  ]) {
    const { shown, frame } = await setup({
      parts: [{ keys }],
      moves: [{ enter: { length: 2, move: ['go', MINI_INPUT], a11y: 'Spell' } }],
    });
    const { held } = taps(shown, 0, 1);
    for (const watch of 'layout' in keys ? [false] : [false, true]) {
      const l = layMini(frame(held), shown.setup!, miniRoom(undefined, watch), {
        name: 'Count',
        names,
      });
      expect(l.areas.find((a) => a.cell === CONTROL.enter)?.label).toMatch(/spell/i);
      expect(l.areas.some((a) => a.cell === CONTROL.erase)).toBe(true);
    }
  }
});

it('plays against computers and at any seat', async () => {
  const { rules, m } = await setup(
    (v, { watching }) => ({
      prompt: `${v.sees ?? 'none'}${watching ? ' watching' : ''}`,
      parts: [{ choices: { items: [{ label: 'Go' }, { label: 'No' }] } }],
      moves: [
        { to: 0, move: ['go', 1] },
        { to: 1, move: ['go', 'no'] },
      ],
    }),
    { players: 3 },
  );
  const start = await startMini(rules, m, { seed, day });
  expect(start.frame.seats).toBe(3);
  const no = await playMini(rules, m, start.game, 1);
  expect(no).toMatchObject({ feel: 'nope', frame: { said: 'Not that' } });
  let now = await playMini(rules, m, start.game, 0);
  expect(now.before?.still).toBe(true);
  expect(now.game.match.seq).toBe(3);
  now = await playMini(rules, m, now.game, 0);
  now = await playMini(rules, m, now.game, 0);
  expect(now.frame).toMatchObject({ over: true, won: true });

  const other = await seatMini(rules, m, start.game.match, 1, { cell: 0 });
  expect(other.move).toBeNull();
  expect(other.frame.shown.prompt).toBe('1');
  const mine = await seatMini(rules, m, start.game.match, 0, { cell: 0 });
  expect(mine.move).toEqual(['go', 1]);
  const seen = await seatMini(rules, m, start.game.match, 0, { cell: 0, watching: true });
  expect(seen.frame.shown.prompt).toBe('none watching');
  expect(seen.move).toBeNull();

  await expect(tryMini(rules, m, { seed, day })).rejects.toThrow(/refused move/);
  const fine = await setup({ parts: [buttons], moves: [{ to: 0, move: ['go'] }] });
  const t = await tryMini(fine.rules, m, { seed, day });
  expect(t).toMatchObject({ stuck: 0, watch: true, moves: 5 });
});

it('offers an automatic move that opens a turn at a table', async () => {
  const { rules, m, match } = await setup({
    parts: [{ dice: { dice: [] } }],
    moves: [{ auto: ['go'] }],
  });
  const open = await seatMini(rules, m, match, 0, { cell: null, setup: true });
  expect(open).toMatchObject({ move: null, stuck: false });
  const l = layMini(open.frame, open.setup!, miniRoom(undefined), { name: 'Count', names });
  const roll = l.areas.find((a) => a.label === 'Roll')!;
  expect((await seatMini(rules, m, match, 0, { cell: roll.cell! })).move).toEqual(['go']);
  expect((await seatMini(rules, m, match, 0, { cell: null, follow: true })).move).toEqual(['go']);
  const own = await setup({ parts: [buttons], moves: [{ auto: ['go'], to: 'choices:ok' }] });
  expect((await seatMini(own.rules, m, own.match, 0, { cell: 0 })).move).toEqual(['go']);
});

it('refuses what does not fit', async () => {
  await expect(setup({ parts: [board], moves: [{ to: 9, move: ['go'] }] })).rejects.toThrow(
    /Nothing in grid/,
  );
  await expect(setup({ parts: [board], a11y: 'x'.repeat(300) })).rejects.toThrow(/a11y/);
  expect(miniRoom([10, 10], true)).toMatchObject({ w: 140, h: 120, room: 'watch' });
  expect(miniRoom([480, 300]).room).toBe('wide');
});

it('shows a long hand on a watch where cards can be played', async () => {
  const cards = [...'23456789TJQK'].map((r) => `${r}S` as '2S');
  const cells = async (playable: number[], ...more: number[]) => {
    const { shown, frame } = await setup({
      parts: [{ hand: { cards } }],
      moves: playable.map((k) => ({ to: `hand:${k}`, move: ['go', k] })),
    });
    const held = more.length ? taps(shown, ...more).held : {};
    return layMini(frame(held), shown.setup!, miniRoom([176, 120], true), {
      name: 'Count',
      names,
    }).areas.filter((a) => a.cell !== undefined);
  };
  // A few playable cards stand alone.
  expect(await cells([3, 11])).toMatchObject([{ cell: 3 }, { cell: 11 }]);
  // A hand that is all playable pages.
  const all = cards.map((_, k) => k);
  expect((await cells(all)).at(-1)).toMatchObject({ cell: CONTROL.cycle, aside: true });
  expect((await cells(all, CONTROL.cycle))[0].cell).toBeGreaterThan(0);
});

const lay = (t: Awaited<ReturnType<typeof setup>>, held: MiniHeld = {}, watch = false) =>
  layMini(t.frame(held), t.shown.setup!, miniRoom(undefined, watch), {
    name: 'Count',
    names,
    picker: true,
    tool: { again: true, label: 'New game' },
  });
const cellsOf = (l: ReturnType<typeof lay>) => l.areas.flatMap((a) => a.cell ?? []);

it('names colors as written', async () => {
  const { frame } = await setup({
    parts: [
      miniGrid(1, 2, (i) => (i ? { piece: { tone: 'teal' } } : { tint: 'purple' })),
      { hand: { cards: [{ label: '7', tone: 'orange' }] } },
    ],
    moves: [{ to: 0, move: ['go'], a11y: 'Claim' }],
  });
  const d = describeMini(frame(), { names });
  expect(d.groups[0].things[0].label).toMatch(/purple/);
  expect(d.groups[0].things[1].label).toMatch(/teal/);
  expect(JSON.stringify(d.groups[1].things[0])).toMatch(/orange/);
});

it('tells the senses of "draw" apart', async () => {
  const say = async (parts: MiniView['parts'], ...labels: string[]) => {
    const { frame } = await setup({
      parts,
      moves: labels.map((a11y, i) => ({ to: i, move: ['draw', i], a11y })),
    });
    return describeMini(frame(), { names }).actions;
  };
  const [line, tie] = await say([board], 'Draw a line', 'Offer a draw');
  expect(line.icon).toBe('place');
  expect(line.aliases).not.toContain('take a card');
  expect(tie.aliases).toContain('offer a tie');
  const [card] = await say([{ hand: { cards: ['2C'] } }], 'Draw');
  expect(card.aliases).toContain('take a card');
});

it('keeps side actions in a menu and asks before a confirmed move', async () => {
  const t = await setup({
    parts: [board],
    moves: [
      { to: 1, move: ['go', 1], confirm: true, label: 'Burn', ask: 'Burn it?' },
      { path: [0, 2, 3], move: ['go', 2], ask: ['First', 'Second'] },
      { to: 'menu', move: ['go', 3], label: 'Resign' },
    ],
  });
  const { shown } = t;
  expect(taps(shown, 1).move).toBeNull();
  expect(reach(shown, taps(shown, 1).held).ask).toBe('Burn it?');
  expect(taps(shown, 1, CONTROL.choose).move).toEqual(['go', 1]);
  expect(reach(shown, taps(shown, 0, 2).held).ask).toBe('Second');
  expect(cellsOf(lay(t))).toContain(CONTROL.menu);
  expect(taps(shown, CONTROL.menu, CONTROL.choose).move).toEqual(['go', 3]);
  expect(miniMoves(shown)).not.toContainEqual(['go', 3]);
  expect(describeMini(t.frame(), { names }).actions[2]).toMatchObject({
    label: 'Resign',
    targets: [],
    move: ['go', 3],
  });
});

it('pages through long menus', async () => {
  const t = await setup({
    parts: [board],
    moves: Array.from({ length: 30 }, (_, i) => ({
      to: 1,
      move: ['go', i] as [string, number],
      label: `Choice ${i}`,
    })),
  });
  for (const watch of [false, true]) {
    let { held } = taps(t.shown, 1);
    const seen = new Set<number>();
    for (let k = 0; k < 30; k++) {
      const l = lay(t, held, watch);
      expect(l.tight).toBeUndefined();
      const cells = cellsOf(l);
      for (const c of cells) if (c >= CONTROL.choose && c < CONTROL.page) seen.add(c);
      const on = cells.find((c) => c === CONTROL.page + 1);
      if (on === undefined) break;
      held = settleHeld(t.shown, tapMini(t.shown, held, on).held);
    }
    expect(seen.size).toBe(30);
  }
  expect(taps(t.shown, 1, CONTROL.choose + 29).move).toEqual(['go', 29]);
});

it('offers room in the bar', async () => {
  const view: MiniView = {
    parts: [board],
    moves: [{ path: [0, 1], move: ['go', 1] }],
  };
  const plain = lay(await setup(view)).spare!;
  expect(plain.later).toBe(false);
  expect(plain.r.w).toBeGreaterThanOrEqual(140);
  const scored = lay(await setup({ ...view, scores: [12, 10] })).spare!;
  expect(scored.r.w).toBeGreaterThan(plain.r.w);
  expect(lay(await setup({ ...view, prompt: 'Go on' })).spare?.later).toBe(false);
  const told = await setup({ ...view, prompt: 'Go on' }, { lines: 0 });
  expect(lay(told).spare?.later).toBe(true);
  expect(lay(told, { path: [0] }).spare).toBeUndefined();
  expect(lay(told, {}, true).spare).toBeUndefined();
});

it('gives a full board the places of the bar buttons', async () => {
  const t = await setup(
    {
      parts: [miniGrid(10, 10, () => null)],
      moves: Array.from({ length: 100 }, (_, i) => ({
        to: i,
        move: ['go', i] as [string, number],
      })),
    },
    { lines: 0 },
  );
  const l = lay(t);
  expect(l.tight).toBeUndefined();
  expect(cellsOf(l).filter((c) => c < 100)).toHaveLength(100);
});

it('asks before the first hint of a daily puzzle', async () => {
  const view: MiniView = {
    parts: [{ choices: { items: [{ id: 'h', label: 'Hint' }] } }],
    moves: [{ to: 'choices:h', move: ['hint'] }],
  };
  const { match } = await setup(view);
  const solo = { ...match, seats: match.seats.slice(0, 1), daily: true };
  const at = (hints: number, daily = true) =>
    runMini(
      { view: (_, c) => ({ ...view, prompt: String(c.daily) }) },
      { ...solo, daily },
      { hints },
      0,
    );
  const first = at(0);
  expect(first.prompt).toBe('true');
  expect(taps(first, 0).move).toBeNull();
  expect(reach(first, taps(first, 0).held).ask).toMatch(/leaderboard/);
  expect(taps(first, 0, CONTROL.choose).move).toEqual(['hint']);
  expect(taps(at(1), 0).move).toEqual(['hint']);
  expect(taps(at(0, false), 0).move).toEqual(['hint']);
});

it('offers some sets of a free pick outright', async () => {
  const pick = async (cards: ('2C' | '3C' | '4C' | '5C' | '6C' | '7C')[], more = {}) => {
    const t = await setup({
      parts: [{ hand: { cards } }],
      moves: [
        {
          pick: {
            from: cards.map((_, i) => i),
            max: cards.length,
            label: 'Play {n}',
            move: ['go', MINI_INPUT],
            a11y: 'Play cards',
            ...more,
          },
        },
      ],
    });
    return { ...t, actions: describeMini(t.frame(), { names }).actions };
  };
  const few = await pick(['2C', '3C', '4C']);
  expect(few.actions[0].kind).toBe('pick');
  expect(few.actions.filter((a) => a.kind === 'move')).toHaveLength(7);
  const { held } = taps(few.shown, 0, 2);
  expect(lay(few, held).areas.find((a) => a.cell === SUBMIT)?.label).toBe('Play 2');
  expect(taps(few.shown, 0, 2, SUBMIT).move).toEqual(['go', [0, 2]]);
  const many = await pick(['2C', '3C', '4C', '5C', '6C']);
  expect(many.actions).toHaveLength(6);
  const own = await pick(['2C', '3C'], { suggest: [{ set: [0, 1], a11y: 'Both' }] });
  expect(own.actions.map((a) => a.label)).toEqual(['Play cards', 'Both']);
});

it('opens input after other taps', async () => {
  const t = await setup({
    parts: [
      { hand: { cards: ['2C', '3C', '4C'] } },
      { table: { piles: [{ card: '5H' }, { card: '6H' }] } },
      {
        choices: {
          range: { after: 'hand:2', min: 0, max: 1000, label: 'Bid {n}', move: ['go', MINI_INPUT] },
        },
      },
    ],
    moves: [
      { from: 'hand:1', to: 'table:0', move: ['go', 'direct'] },
      ...[0, 1].map((i) => ({
        pick: {
          after: `hand:${i}`,
          via: 'Combine',
          ask: 'Which?',
          from: ['table:0', 'table:1'],
          max: 2,
          label: 'Take',
          move: ['go', [i, MINI_INPUT]] as [string, (number | string)[]],
        },
      })),
    ],
  });
  const { shown } = t;
  expect(cellsOf(lay(t))).not.toContain(1000);
  const open = taps(shown, 0).held;
  expect(reach(shown, open).ask).toBe('Which?');
  expect(cellsOf(lay(t, open))).toEqual(expect.arrayContaining([1000, 1001, CONTROL.back]));
  expect(taps(shown, 0, 1001, SUBMIT).move).toEqual(['go', [0, [1]]]);
  expect(taps(shown, 0, 1001, CONTROL.back).held).toEqual({});

  expect(taps(shown, 1, 1000).move).toEqual(['go', 'direct']);
  expect(cellsOf(lay(t, taps(shown, 1).held))).toContain(CONTROL.via);
  expect(taps(shown, 1, CONTROL.via, 1000, SUBMIT + 1).move).toEqual(['go', [1, [0]]]);

  expect(taps(shown, CONTROL.jump + 5).held).toEqual({});
  expect(taps(shown, 2, CONTROL.jump + 5, CONTROL.range + 8).move).toEqual(['go', 25]);

  const held = taps(shown, 0, 1001).held;
  const seat = await seatMini(t.rules, t.m, t.match, 0, { held, cell: SUBMIT });
  expect(seat.mended).toEqual(held);

  const { actions } = describeMini(t.frame(), { names });
  expect(actions.filter((a) => a.kind === 'pick')[1].label).toMatch(/three of clubs/i);
  expect(actions.find((a) => a.kind === 'range')!.label).toMatch(/0–1000 with four of clubs/i);
});

it('rearranges groups by swapping', async () => {
  const t = await setup({
    parts: [
      {
        groups: {
          groups: [
            {
              label: 'A',
              items: [
                { label: 'one', value: 1, fixed: true },
                { label: 'two', value: 2 },
              ],
            },
            { label: 'B', items: [3, 4] },
          ],
          move: ['go', { all: MINI_INPUT, b: '$mini.1', first: '$mini.0.0' }],
          change: true,
          label: 'Seat',
        },
      },
    ],
  });
  const { shown } = t;
  const done = CONTROL.range + 2;
  expect(taps(shown, done).move).toBeNull();
  expect(taps(shown, 0).held).toEqual({});
  expect(taps(shown, 2, 3).held.order).toBeUndefined();
  const move = [
    'go',
    {
      all: [
        [1, 3],
        [2, 4],
      ],
      b: [2, 4],
      first: 1,
    },
  ];
  expect(taps(shown, 1, 2, done).move).toEqual(move);
  const held = taps(shown, 1, 2).held;
  expect((await seatMini(t.rules, t.m, t.match, 0, { held, cell: done })).mended).toEqual(held);

  const d = describeMini(t.frame(), { names });
  expect(d.groups[0].things[2]).toMatchObject({ target: 2, about: ['in B'] });
  const [a] = d.actions;
  expect(a).toMatchObject({ kind: 'pick', targets: [1, 2, 3], min: 1, max: 3 });
  expect(miniInputMove(shown, a, [2])).toEqual(move);
  expect(miniInputMove(shown, a, [1])).toBeNull();
  expect(miniInputMove(shown, a, [0])).toBeNull();

  const line = await setup({
    parts: [{ groups: { groups: [{ items: ['x', 'y', 'z'] }], move: ['go', '$mini.0'] } }],
  });
  expect(taps(line.shown, 0, 2, done).move).toEqual(['go', ['z', 'y', 'x']]);
});

it('describes cards in grids and scenes', async () => {
  const t = await setup({
    parts: [
      miniGrid(1, 2, () => ({ card: { card: 'JH', sub: 'Bower' } })),
      {
        scene: {
          width: 200,
          height: 100,
          label: 'Spread',
          shapes: [
            { card: 'QS', r: [0, 0, 60, 84] },
            { card: '9D', r: [100, 0, 60, 84] },
          ],
          spots: [{ r: [0, 0, 60, 84] }],
        },
      },
    ],
    moves: [{ from: 'scene:0', to: 'grid:1', move: ['go'] }],
  });
  const d = describeMini(t.frame(), { names });
  expect(d.groups[0].things[0]).toMatchObject({ value: 11 });
  expect(d.groups[0].things[0].label).toMatch(/jack of hearts, Bower/i);
  expect(d.groups[1].things.map((x) => x.label)).toEqual(['Queen of spades', 'Nine of diamonds']);
  expect(d.groups[1].things[0].value).toBe(12);
  expect(lay(t, taps(t.shown, 1000).held).tight).toBeUndefined();
});

it('keeps a prize clear of the cards in a trick', async () => {
  const t = await setup(
    miniTrick(
      { me: 0, myTurn: true, result: null },
      {
        hand: ['AS', '2H'],
        trick: [{ seat: 1, card: 'KS' }],
        play: (c) => ['go', c],
        center: { value: 3, a11y: 'Prize 3' },
      },
    ),
  );
  for (const seats of [3, 4]) {
    const l = layMini({ ...t.frame(), seats }, t.shown.setup!, miniRoom(undefined), {
      name: 'Count',
      names: ['A', 'B', 'C', 'D'].slice(0, seats),
    });
    const at = l.areas.findIndex((a) => a.label.startsWith('Prize'));
    const p = l.areas[at].r;
    for (const { r } of l.areas.slice(at + 1, at + 1 + seats))
      expect(p.x + p.w <= r.x || r.x + r.w <= p.x || p.y + p.h <= r.y || r.y + r.h <= p.y).toBe(
        true,
      );
  }
});

it('keeps the dot of a marked spot off its text', async () => {
  const dots = async (words: boolean) => {
    const t = await setup({
      parts: [
        {
          scene: {
            width: 200,
            height: 100,
            label: 'Yard',
            shapes: words ? [{ text: 'Build +1', at: [150, 50], size: 14 }] : [],
            spots: [
              { r: [0, 30, 90, 40], label: 'Twig' },
              { r: [105, 30, 90, 40], label: 'Build' },
            ],
          },
        },
      ],
      moves: [{ from: 0, to: 1, move: ['go'] }],
    });
    const l = lay(t, taps(t.shown, 0).held);
    const { r } = l.areas.find((a) => a.cell === 1)!;
    const inside = l.marks.filter(
      (k) =>
        k.disc &&
        Math.abs(k.disc[0] - (r.x + r.w / 2)) < 1 &&
        Math.abs(k.disc[1] - (r.y + r.h / 2)) < 1,
    );
    return inside.length;
  };
  expect(await dots(false)).toBe(1);
  expect(await dots(true)).toBe(0);
});

it('draws pictures from the art folder on cells, pieces, and stats', async () => {
  const view: MiniView = {
    parts: [
      miniGrid(2, 2, (i) =>
        i === 0
          ? { art: 'rose', piece: { seat: 0 }, a11y: 'Knight on a rose' }
          : i === 1
            ? { piece: { art: 'rose' }, a11y: 'Rose' }
            : null,
      ),
      { stats: [{ art: 'rose', label: 'Roses', value: 2 }] },
    ],
    moves: [{ to: 0, move: ['go', 1] }],
  };
  await expect(setup(view)).rejects.toThrow('No drawing named rose');
  const { m, match } = await setup({ parts: [board] });
  const mini: Mini = { view: () => view };
  attachArt(mini, ['rose']);
  const shown = runMini(mini, match, match.state, 0);
  expect(shown.setup!.files).toEqual(['rose']);
  const l = layMini(miniFrame(m, match, 0, shown, {}), shown.setup!, miniRoom(undefined), {
    name: 'Count',
    names,
  });
  expect(l.marks.filter((k) => k.image === 'art:rose')).toHaveLength(3);
});

it("draws the kit's figures in their own color or the one given", async () => {
  const view: MiniView = {
    parts: [
      miniGrid(
        2,
        2,
        (i) =>
          [
            { art: 'crown' },
            { art: { name: 'crown', tone: 'accent' as const } },
            { piece: { art: 'cat', seat: 0 } },
            { art: 'pawn' },
          ][i],
      ),
      { choices: { items: [{ label: 'Go', art: { name: 'key', tone: 'bad' } }] } },
    ],
    sides: [{ seat: 0 }, { seat: 1 }],
    moves: [{ to: 0, move: ['go', 1] }],
  };
  const fills = async (more: Partial<Mini>) => {
    const { shown, frame } = await setup(view, more);
    const l = layMini(frame(), shown.setup!, miniRoom(undefined), { name: 'Count', names });
    return l.marks.filter((k) => k.image?.startsWith('figure:')).map((k) => [k.image, k.fill]);
  };
  expect(await fills({ accent: 'leaf' })).toEqual([
    ['figure:crown', '#ffd84d'],
    ['figure:crown', '#8fd694'],
    ['figure:cat', '#7aa2ff'],
    ['figure:pawn', '#8fd694'],
    ['figure:key', '#ff7b72'],
  ]);
  // A game's own drawing of the same name comes first.
  const own = await fills({ art: { pawn: [{ circle: [50, 50, 40] }] } });
  expect(own.map(([n]) => n)).not.toContain('figure:pawn');
});

it("draws the kit's animals in each mood and in their own colors", async () => {
  const svgs = new Map(figureSvgs());
  expect(svgs.size).toBe(figureSvgs().length);
  for (const svg of svgs.values()) expect(svg).not.toMatch(/var\(|undefined/);
  expect(new Set(['fox', 'happy-fox', 'sad-fox'].map((n) => svgs.get(n))).size).toBe(3);
  const view: MiniView = {
    parts: [
      miniGrid(
        2,
        2,
        (i) =>
          [
            { art: 'fox' },
            { art: 'happy-rabbit' },
            { piece: { art: 'sad-bear', seat: 0 } },
            { art: { name: 'owl', tone: '#123456' as const } },
          ][i],
      ),
    ],
    sides: [{ seat: 0 }, { seat: 1 }],
    moves: [{ to: 0, move: ['go', 1] }],
  };
  const { shown, frame } = await setup(view, { things: { bear: 'grizzly' } });
  const l = layMini(frame(), shown.setup!, miniRoom(undefined), { name: 'Count', names });
  expect(
    l.marks.filter((k) => k.image?.startsWith('figure:')).map((k) => [k.image, k.fill]),
  ).toEqual([
    ['figure:fox', '#ff9a62'],
    ['figure:happy-rabbit', '#e4dcef'],
    ['figure:sad-bear', '#7aa2ff'],
    ['figure:owl', '#123456'],
  ]);
  const said = JSON.stringify(describeMini(frame(), { names }));
  expect(said).toContain('happy rabbit');
  expect(said).toContain('grizzly');
  await expect(setup({ parts: [miniGrid(1, 1, () => ({ art: 'angry-fox' }))] })).rejects.toThrow(
    'No drawing named angry-fox',
  );
});

it('recolors pictures from the art folder and draws them in scenes and menus', async () => {
  const view: MiniView = {
    parts: [
      miniGrid(2, 2, (i) =>
        i === 0
          ? { art: 'rose', text: '7', a11y: 'Seven on a rose' }
          : i === 1
            ? { piece: { art: { name: 'rose', tone: '#ABCDEF' }, label: '3' }, a11y: 'Rose' }
            : null,
      ),
      {
        scene: {
          width: 100,
          height: 50,
          shapes: [
            { rect: [0, 0, 100, 50], fill: '#cfe2ff' },
            { art: { name: 'rose', tone: 'bad' }, at: [50, 25], size: 40, dim: true },
          ],
          spots: [{ r: [30, 5, 40, 40], label: 'Garden' }],
        },
      },
    ],
    moves: [
      { to: 0, move: ['go', 1], label: 'One', art: 'key' },
      { to: 0, move: ['go', 2], label: 'Two' },
    ],
  };
  const { m, match } = await setup({ parts: [board] });
  const mini: Mini = { view: () => view };
  attachArt(mini, [['rose', '#d9a877']]);
  const shown = runMini(mini, match, match.state, 0);
  expect(shown.setup!.files).toEqual(['rose']);
  const lay = (held: MiniHeld = {}) =>
    layMini(miniFrame(m, match, 0, shown, held), shown.setup!, miniRoom(undefined), {
      name: 'Count',
      names,
    }).marks;
  const marks = lay();
  const roses = marks.filter((k) => k.image === 'art:rose');
  expect(roses.map((k) => k.fill)).toEqual(['#d9a877', '#abcdef', '#ff7b72']);
  expect(roses[2].alpha).toBeLessThan(1);
  expect(marks.some((k) => k.fill === '#cfe2ff')).toBe(true);
  expect(marks.map((k) => k.text?.text)).toEqual(expect.arrayContaining(['7', '3']));
  expect(lay(taps(shown, 0).held).some((k) => k.image === 'figure:key')).toBe(true);
  await expect(
    setup({ parts: [board], moves: [{ to: 0, move: ['go', 1], label: 'Go', art: 'nothing' }] }),
  ).rejects.toThrow('No drawing named nothing');
});

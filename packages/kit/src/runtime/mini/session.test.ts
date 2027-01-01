import { expect, it } from 'vitest';
import type { Move } from '../../api';
import { defineGame } from '../../core';
import { MINI_INPUT, type Mini, type MiniView, miniGrid, miniSheet, miniSteps } from '../../mini';
import { type Sheet, type Steps, sheetPuzzle, stepPuzzle } from '../../play/sheet';
import { BRIDGE_NAMESPACE } from '../bridge';
import { DRAFTS, draftsFor, shareDrafts, sharedDrafts } from '../drafts';
import { createLocalHost } from '../host';
import type { Match } from '../protocol';
import { directRules } from '../rules';
import { isDrafting, MENU, runMini } from './check';
import { describeMini, miniGaps } from './describe';
import type { MiniFrame } from './layout';
import { miniSession } from './observed';
import { playMini, seatMini, startMini } from './play';
import { CONTROL, type MiniHeld, miniMoves, sideMoves } from './select';
import { tryMini } from './trial';

const seed = 'ab'.repeat(32);
const day = '2027-01-01';
const names = ['Ann'];
const seats = [{ name: 'Ann', bot: null }];
const store = { read: () => null, write: () => {} };

const sheet = defineGame(
  sheetPuzzle({
    name: 'Fill',
    description: 'Fill four cells',
    make: () => ({}),
    solve: () => [1, 2, 1, 2],
    most: 2,
  }),
);
const sheetMini: Mini<Sheet> = {
  view: (s) => {
    const { moves, puzzle } = miniSheet(s, { most: 2, unit: { one: 'mark', many: 'marks' } });
    return { parts: [miniGrid(2, 2, (i) => ({ text: String(s.cells[i]) }))], moves, puzzle };
  },
};
const steps = defineGame(
  stepPuzzle<object, number>({
    name: 'Walk',
    description: 'Walk',
    make: () => ({}),
    solve: () => [1, 2, 3, 4, 5],
    problem: () => '',
    done: (s) => s.steps.length === 5,
  }),
);
const plan = defineGame({
  name: 'Plan',
  setup: () => ({ got: null as any }),
  turn: () => 0,
  moves: {
    go(s, x: any) {
      s.got = x;
    },
  },
  end: () => null,
});
const planMini: Mini = {
  view: (_, { draft }) => {
    const [a, b] = (draft ?? [[1, 2], [3]]) as number[][];
    return {
      draft: { name: 'plan', key: 'k' },
      prompt: `Spare ${b[0]}`,
      parts: [
        {
          groups: {
            groups: [
              { label: 'Team', items: a },
              { label: 'Spare', items: b },
            ],
            move: ['go', MINI_INPUT],
            draft: MINI_INPUT,
            label: 'Start',
            does: 'Start with this plan',
          },
        },
        { choices: { items: [{ id: 's', label: 'Shuffle' }] } },
      ],
      moves: [{ to: 'choices:s', draft: [[3, 2], [1]], a11y: 'Shuffle' }],
    };
  },
};

async function load(game: any, mini: Mini) {
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const match = await rules.call('start', { seed, day, seats });
  return { rules, m, match };
}
const actions = (f: MiniFrame) => describeMini(f, { names }).actions;
const find = (f: MiniFrame, label: string) => actions(f).find((a) => a.label === label);
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));

it('undoes fills made in a widget and tells what a check found', async () => {
  const { rules, m } = await load(sheet, sheetMini);
  let now = await startMini(rules, m, { seed, day });
  const play = async (what: number | Move | null) => {
    now = (await playMini(rules, m, copy(now.game), what)) as typeof now;
  };
  const cells = () => (now.game.match.state as unknown as Sheet).cells;
  expect(find(now.frame, 'Undo')).toBeUndefined();
  expect(find(now.frame, 'Check')).toBeUndefined();
  expect(find(now.frame, 'Get a hint')).toBeDefined();

  await play(1);
  // With one fill, clearing is undoing.
  expect(find(now.frame, 'Clear')).toBeUndefined();
  expect(find(now.frame, 'Undo')?.aliases).toContain('clear');
  expect(find(now.frame, 'Undo')?.caution).toBeUndefined();
  await play(1);
  await play(0);
  expect(cells()).toEqual([1, 2, 0, 0]);
  await play(find(now.frame, 'Undo')!.move!);
  expect(cells()).toEqual([0, 2, 0, 0]);
  // Through the menu, as a tap would.
  await play(MENU);
  await play(CONTROL.choose);
  expect(cells()).toEqual([0, 1, 0, 0]);

  await play(['check']);
  expect(now.frame.shown.prompt).toBe('1 mark is wrong');
  await play(null);
  expect(now.frame.shown.prompt).toBe('1 mark is wrong');
  await play(2);
  expect(find(now.frame, 'Clear')?.caution).toBeTruthy();
  await play(find(now.frame, 'Clear')!.move!);
  expect(cells()).toEqual([0, 0, 0, 0]);
  expect(now.frame.shown.prompt).toBeUndefined();
  await play(find(now.frame, 'Undo')!.move!);
  expect(cells()).toEqual([0, 1, 1, 0]);

  await play(['hint']);
  expect(find(now.frame, 'Undo')).toBeUndefined();
});

it('carries fills between taps at a table and ignores forged ones', async () => {
  const { rules, m, match } = await load(sheet, sheetMini);
  const t = await seatMini(rules, m, match, 0, { held: {}, cell: 0 });
  const r = await rules.call('move', { match, seat: 0, move: t.move! });
  const next = (r as { match: Match }).match;
  const seen = await seatMini(rules, m, next, 0, { held: copy(t.held), cell: null });
  expect(find(seen.frame, 'Undo')?.move).toEqual(['fill', [[0, 0]]]);
  const forged = { past: { ...t.held.past, back: ['zz.1'] } };
  const plain = await seatMini(rules, m, next, 0, { held: forged, cell: null });
  expect(find(plain.frame, 'Undo')).toBeUndefined();
});

it('offers the controls of a step puzzle and leaves out those the view has', async () => {
  const mini: Mini<Steps<number>> = {
    view: (s) => ({
      parts: [
        {
          choices: {
            items: [
              { id: 'a', label: 'Go' },
              { id: 'u', label: 'Back' },
            ],
          },
        },
      ],
      moves: [
        { to: 'choices:a', move: ['step', [[s.steps.length, [1]]]] },
        ...(s.steps.length > 3
          ? [{ to: 'choices:u', move: ['step', [[0, []]]] as Move, a11y: 'Undo everything' }]
          : []),
      ],
      ...miniSteps(s, { from: Math.min(1, s.steps.length), reset: true }),
    }),
  };
  const { match } = await load(steps, mini);
  const at = (n: number) =>
    sideMoves(runMini(mini, match, { steps: Array(n).fill(1), hints: 0 }, 0));
  expect(at(1)).toEqual([['hint']]);
  expect(at(2)).toEqual([['step', [[1, []]]], ['hint']]);
  expect(at(3)).toEqual([['step', [[2, []]]], ['step', [[1, []]]], ['hint']]);
  expect(at(4)).toEqual([['step', [[1, []]]], ['hint']]);
});

it('keeps drafts between taps and submits them', async () => {
  const { rules, m } = await load(plan, planMini);
  let now = await startMini(rules, m, { seed, day });
  const play = async (what: number | Move) => {
    now = (await playMini(rules, m, copy(now.game), what)) as typeof now;
  };
  expect(miniGaps(now.frame)).toEqual([]);
  expect(miniMoves(now.frame.shown)).toEqual([['go', [[1, 2], [3]]]]);
  expect(actions(now.frame).map((a) => a.label)).toEqual(
    expect.arrayContaining(['Start with this plan', 'Swap 1 and 3', 'Swap 2 and 3', 'Shuffle']),
  );
  await play(1);
  await play(2);
  expect(now.frame.shown.prompt).toBe('Spare 2');
  await play(find(now.frame, 'Swap 1 and 2')!.move!);
  expect(now.frame.shown.prompt).toBe('Spare 1');
  expect(now.game.match.seq).toBe(0);
  await play(find(now.frame, 'Start with this plan')!.move!);
  expect((now.game.match.state as any).got).toEqual([[2, 3], [1]]);
  expect((await tryMini(rules, m, { seed, day, moves: 2 })).gaps).toEqual([]);
});

it('refuses a draft move without a draft', async () => {
  const { match } = await load(plan, planMini);
  const view: MiniView = { ...planMini.view({}, {} as never), draft: undefined };
  expect(() => runMini({ view: () => view }, match, match.state, 0)).toThrow(/draft/);
});

it('shares drafts between a frame and a session beside it', async () => {
  const { rules, m } = await load(plan, planMini);
  const host = await createLocalHost(rules, m, { seed, day, seats });
  const frame = draftsFor(shareDrafts({ ...host, get: host.get }, host), store);
  expect(frame.inputs({})).toEqual({});
  let told = 0;
  frame.watch(() => told++);
  const session = miniSession(host, sharedDrafts(host, store));
  const look = async () => (await session.look(rules, m, host.get())).frame;
  let f = await look();
  expect(told).toBe(1);
  expect(frame.inputs({})).toEqual({ drafts: [] });

  const shuffle = find(f, 'Shuffle')!.move!;
  expect(isDrafting(shuffle)).toBe(true);
  expect(await session.move(shuffle)).toEqual({ ok: true });
  expect(frame.inputs({}).drafts).toEqual([
    { name: 'plan', key: 'k', value: [[3, 2], [1]], sent: 1 },
  ]);
  f = await look();
  expect(f.shown.prompt).toBe('Spare 1');

  const edits = session.edits();
  frame.bridge(() => null)(BRIDGE_NAMESPACE, DRAFTS, {
    name: 'plan',
    key: 'k',
    value: [[1, 3], [2]],
  });
  expect(session.edits()).toBe(edits + 1);
  f = await look();
  expect(f.shown.prompt).toBe('Spare 2');
  await session.move(find(f, 'Start with this plan')!.move!);
  expect((host.get().state as any).got).toEqual([[1, 3], [2]]);
  session.close();
});

it('remembers fills in a session', async () => {
  const { rules, m } = await load(sheet, sheetMini);
  const host = await createLocalHost(rules, m, { seed, day, seats });
  const session = miniSession(host);
  const look = async () => (await session.look(rules, m, host.get())).frame;
  await look();
  await session.move(['fill', [[0, 1]]]);
  expect(find(await look(), 'Undo')).toBeDefined();
  expect(session.news()).toBeUndefined();
  await session.move(['check']);
  await look();
  expect(session.news()).toBe('No mistakes so far');
  expect((await session.move(['fill', [[9, 1]]])).ok).toBe(false);
  expect(find(await look(), 'Undo')).toBeDefined();
});

it('lets Undo speak for a shared move and leaves out facts that mislead', async () => {
  const { match, m, rules } = await load(plan, {
    view: () => ({
      parts: [
        miniGrid(3, 3, (i) =>
          i === 0
            ? { tint: 'orange', piece: { mark: 'star', tone: 'dark', a11y: 'orange star' } }
            : null,
        ),
        {
          id: 'row',
          ...miniGrid(1, 2, () => ({ text: 'x' }), { clues: { bottom: ['+1', '+2'] } }),
        },
        { choices: { items: [{ id: 'u', label: 'Undo' }] } },
      ],
      moves: [
        { to: 4, move: ['go', 1], a11y: { label: 'Go back here', icon: 'undo' } },
        { to: 'choices:u', move: ['go', 1], a11y: 'Undo the last step' },
        { from: 0, to: 8, move: ['go', 2], a11y: { label: 'Put it there', icon: 'place' } },
        { from: 0, to: 7, move: ['go', 3], a11y: 'Move there' },
        ...[1, 2, 3].map((to) => ({ to, move: ['go'] as Move, a11y: 'Get a hint' })),
      ],
    }),
  });
  const held: MiniHeld = {};
  const { frame } = await seatMini(rules, m, match, 0, { held, cell: null });
  const d = describeMini(frame, { names });
  expect(d.actions[0]).toMatchObject({ label: 'Undo the last step', icon: 'undo', targets: [4] });
  const facts = (l: string) => (find(frame, l)!.derived ?? []).join('; ');
  expect(facts('Put it there')).not.toMatch(/moves down|piece that can move/);
  expect(facts('Move there')).toMatch(/moves down/);
  expect(facts('Get a hint')).toBe('');
  expect(d.groups[0].things[0].derived).toContain('orange square');
  expect(d.groups[0].things[0].derived?.join()).not.toMatch(/piece/);
  expect(JSON.stringify(d.groups[1])).not.toMatch(/clue/);
});

it('spells out fills for a puzzle with rules of its own', async () => {
  const own = defineGame({
    name: 'Own',
    setup: () => ({ cells: [0, 0, 0] }),
    turn: () => 0,
    moves: {
      fill(s, edits: [number, string, number][]) {
        for (const [i, v, n] of edits) s.cells[i] = n === 7 ? 'abc'.indexOf(v) : 0;
      },
    },
    end: () => null,
  });
  const fills = ['a', 'b', 'c'].map((v) => [v, 7]);
  const mini: Mini<{ cells: number[] }> = {
    view: (s) => ({
      parts: [miniGrid(1, 3, (i) => ({ text: String(s.cells[i]) }))],
      moves: s.cells.map((v, i) => ({ to: i, move: ['fill', [[i, ...fills[(v + 1) % 3]]]] })),
      puzzle: { cells: s.cells, fills, without: ['check', 'hint'] },
    }),
  };
  const { rules, m, match } = await load(own, mini);
  let now = await startMini(rules, m, { seed, day });
  const play = async (what: number | Move) => {
    now = (await playMini(rules, m, copy(now.game), what)) as typeof now;
  };
  const cells = () => (now.game.match.state as any).cells;
  await play(0);
  await play(0);
  await play(1);
  expect(find(now.frame, 'Clear')?.move).toEqual([
    'fill',
    [
      [0, 'a', 7],
      [1, 'a', 7],
    ],
  ]);
  await play(find(now.frame, 'Undo')!.move!);
  expect(find(now.frame, 'Undo')?.move).toEqual(['fill', [[0, 'b', 7]]]);
  await play(find(now.frame, 'Undo')!.move!);
  expect(cells()).toEqual([1, 0, 0]);
  expect(() => runMini(mini, match, { cells: [3, 0, 0] }, 0)).toThrow(/fills/);
});

it('keeps a draft with a key while the player waits', async () => {
  const { match } = await load(plan, planMini);
  const waiting = { ...match, turn: [1] };
  const at = (draft: MiniView['draft']) =>
    runMini({ view: () => ({ parts: [], draft }) }, waiting, match.state, 0).draft;
  expect(at({ name: 'look', key: 'k' })).toEqual({ name: 'look', key: 'k' });
  expect(at({ name: 'look' })).toBeUndefined();
});

it('leaves out directions on a part that asks', async () => {
  const facts = async (directions?: false) => {
    const { rules, m, match } = await load(plan, {
      view: () => ({
        parts: [
          { ...miniGrid(3, 3, (i) => (i ? null : { piece: { seat: 0 } })), directions },
          {
            directions,
            scene: {
              width: 200,
              height: 200,
              label: 'Folded board',
              shapes: [],
              spots: [0, 1, 2, 3].map((i) => ({
                r: [(i % 2) * 140, Math.floor(i / 2) * 140, 60, 60] as [
                  number,
                  number,
                  number,
                  number,
                ],
                label: `Place ${i}`,
              })),
            },
          },
        ],
        moves: [
          { from: 0, to: 6, move: ['go', 1], a11y: 'Move there' },
          { from: 'scene:0', to: 'scene:3', move: ['go', 2], a11y: 'Move across' },
        ],
      }),
    });
    const { frame } = await seatMini(rules, m, match, 0, { held: {}, cell: null });
    const d = describeMini(frame, { names });
    return {
      grid: (find(frame, 'Move there')!.derived ?? []).join('; '),
      scene: (find(frame, 'Move across')!.derived ?? []).join('; '),
      place: (d.groups[1].things[0].derived ?? []).join('; '),
    };
  };
  const usual = await facts();
  expect(usual.grid).toMatch(/moves down/);
  expect(usual.scene).toMatch(/moves down/);
  expect(usual.place).not.toBe('');
  const none = await facts(false);
  expect(none.grid).not.toMatch(/moves down/);
  expect(none.scene).not.toMatch(/moves down/);
  expect(none.place).toBe('');
});

it('tells what a move did from the view after it', async () => {
  const { rules, m, match } = await load(plan, {
    view: (s) => ({
      parts: [],
      news: s.got == null ? [] : [{ move: ['go', s.got], says: `{0} got ${s.got}` }],
    }),
  });
  const host = await createLocalHost(rules, m, { seed, day, seats });
  const session = miniSession(host);
  const f = (await session.look(rules, m, host.get())).frame;
  expect(f.shown.news).toEqual([]);
  await session.move(['go', 4]);
  expect(session.news()).toBe('You got 4');
  const after = (await session.look(rules, m, host.get())).frame;
  expect(JSON.stringify(describeMini(after, { names }))).not.toMatch(/got 4/);
  expect(() =>
    runMini(
      { view: () => ({ parts: [], news: [{ move: ['go'], says: '' }] }) },
      match,
      match.state,
      0,
    ),
  ).toThrow(/says/);
});

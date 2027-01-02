import { expect, it } from 'vitest';
import type { Json } from '../../api';
import { defineGame } from '../../core';
import { MINI_INPUT, type Mini, type MiniMove } from '../../mini';
import { directRules } from '../rules';
import { describeMini } from './describe';
import { seatMini } from './play';

const moves = Object.fromEntries(
  ['go', 'hint', 'check', 'finish', 'resign', 'clear'].map((k) => [k, () => {}]),
);
const game = defineGame({
  name: 'Count',
  seats: [1, 2],
  setup: () => ({ n: 0 }),
  turn: () => 0,
  moves,
  end: () => null,
});

async function cautions(
  list: MiniMove[],
  o: { daily?: boolean; seats?: number; view?: Json; things?: Mini['things']; hints?: number } = {},
) {
  const items = list.map((_, i) => ({ id: `b${i}`, label: `B${i}` }));
  const mini: Mini = {
    things: o.things,
    view: () => ({
      parts: [{ choices: { items: [...items, { id: 'end', label: 'End' }] } }],
      moves: list,
      hints: o.hints,
    }),
  };
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const names = ['Ann', 'Sam'].slice(0, o.seats ?? 1);
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: names.map((name) => ({ name, bot: null })),
  });
  const { frame } = await seatMini(rules, m, { ...match, daily: !!o.daily }, 0, {
    cell: null,
    view: o.view ?? match.state,
  });
  return describeMini(frame, { names }).actions.map((a) => a.caution ?? null);
}

const tap = (i: number, label: string, move = 'go', more = {}): MiniMove => ({
  to: `choices:b${i}`,
  move: [move, i],
  a11y: { label, ...more },
});

it('carries the reason a game gives', async () => {
  expect(
    await cautions(
      [
        tap(0, 'Burn it', 'go', { caution: 'Burns every card' }),
        tap(1, 'Resign', 'resign', { caution: false }),
        { to: 'choices:end', move: ['go', 9], a11y: 'Stop here' },
        tap(3, 'Burn more', 'go', { thing: 'end' }),
        {
          pick: {
            from: ['choices:b4'],
            submit: 'choices:b3',
            move: ['go', MINI_INPUT],
            a11y: { label: 'Burn some', caution: 'Burns them' },
          },
        },
      ],
      { things: { end: { caution: 'Ends it all' } } },
    ),
  ).toEqual(['Burns every card', null, 'Ends it all', 'Ends it all', 'Burns them']);
  await expect(cautions([tap(0, 'Go', 'go', { caution: 'x'.repeat(81) })])).rejects.toThrow();
});

it('knows costly moves by their words', async () => {
  expect(
    await cautions(
      [
        tap(0, 'Resign'),
        tap(1, 'Give up'),
        tap(2, 'Give up your kite'),
        tap(3, 'Accept the draw'),
        tap(4, 'Start this target over'),
        tap(5, 'Clear all marks'),
        tap(6, 'Clear row 1, column 2'),
        tap(7, 'Start round 2'),
        tap(8, 'Quitclaim'),
        tap(9, 'Wipe', 'clear', { about: ['empties the grid'] }),
      ],
      { seats: 2 },
    ),
  ).toEqual([
    'Gives up this game',
    'Gives up this game',
    null,
    'Ends the game in a draw',
    'Undoes all your progress',
    'Clears everything you entered',
    null,
    null,
    null,
    'Empties the grid',
  ]);
});

it('carries two-tap confirmations through', async () => {
  const twice = (i: number, ask?: string): MiniMove => ({
    path: [`choices:b${i}`, `choices:b${i}`],
    move: ['go', i],
    ask,
    a11y: `Cross ${i}`,
  });
  expect(
    await cautions([
      twice(0, 'That sinks you. Tap again'),
      twice(1),
      twice(2, 'Pick a tile, or tap again to take it out'),
      { from: 'choices:b2', to: 'choices:b3', move: ['go', 7], a11y: 'Swap' },
    ]),
  ).toEqual(['That sinks you', 'This move asks first', null, null]);
});

it('carries moves that confirm in a menu through', async () => {
  const sure = (i: number, label: string, ask?: string | string[], more = {}): MiniMove => ({
    to: `choices:b${i}`,
    move: ['go', i],
    confirm: true,
    label,
    ask,
    a11y: { label, ...more },
  });
  expect(
    await cautions(
      [
        sure(0, 'Run dry', 'That runs you dry'),
        sure(1, 'Burn it', 'Burn it?', { about: ['empties your hand'] }),
        sure(2, 'Dive', 'Are you sure?', { about: ['the water is deep'] }),
        sure(3, 'Dive again'),
        sure(4, 'Strike', 'What will you do to {0}?'),
        sure(5, 'Steal', 'Choose a move'),
        sure(6, 'Leap', 'You may fall', { caution: false }),
        { to: 'menu', move: ['go', 7], label: 'Offer a draw', ask: 'Side actions' },
        { to: 'menu', move: ['resign'], label: 'Resign' },
        {
          from: 'choices:b9',
          to: 'choices:b8',
          move: ['go', 9],
          confirm: true,
          label: 'Cross',
          ask: ['Pick a shore', 'The bridge falls behind you'],
        },
      ],
      { seats: 2 },
    ),
  ).toEqual([
    'That runs you dry',
    'Empties your hand',
    'The water is deep',
    'This move asks first',
    null,
    null,
    null,
    null,
    'Gives up this game',
    'The bridge falls behind you',
  ]);
});

it('carries reasons onto suggested sets', async () => {
  expect(
    await cautions([
      {
        pick: {
          from: ['choices:b0', 'choices:end'],
          move: ['go', MINI_INPUT],
          suggest: [
            { set: ['choices:b0'], a11y: { label: 'Burn one', caution: 'Burns it' } },
            { set: ['choices:end'], a11y: 'Keep one' },
          ],
          a11y: 'Choose',
        },
      },
    ]),
  ).toEqual([null, 'Burns it', null]);
});

it('guards the first hint of a daily puzzle', async () => {
  const list = [tap(0, 'Get a hint', 'hint'), tap(1, 'Check my words', 'check'), tap(2, 'Check')];
  expect(await cautions(list, { daily: true, view: { hints: 0 } })).toEqual([
    "A hint takes this solve off today's leaderboard",
    "A check takes this solve off today's leaderboard",
    "A check takes this solve off today's leaderboard",
  ]);
  expect(await cautions(list, { daily: true, view: { hints: 1 } })).toEqual([null, null, null]);
  expect(await cautions(list, { daily: true, view: { hints: 0 }, hints: 2 })).toEqual([
    null,
    null,
    null,
  ]);
  expect(
    await cautions([tap(0, 'Get a hint', 'hint')], { daily: true, seats: 2, hints: 0 }),
  ).toEqual(["A hint takes this solve off today's leaderboard"]);
  expect(await cautions(list, { view: { hints: 0 } })).toEqual([null, null, null]);
  expect(await cautions(list, { daily: true, seats: 2 })).toEqual([null, null, null]);
  expect(
    await cautions([tap(0, 'Get a hint', 'hint', { about: ['costs a try'] })], { daily: true }),
  ).toEqual(['Costs a try']);
});

it('guards ending a daily run early', async () => {
  const end = tap(0, 'Finish with 2 points', 'finish');
  const undo = tap(1, 'Undo the last step', 'go', { icon: 'undo' });
  expect(await cautions([end, undo, tap(2, 'Walk on')], { daily: true })).toEqual([
    "Ends today's run",
    null,
    null,
  ]);
  expect(await cautions([end, undo], { daily: true })).toEqual([null, null]);
  expect(await cautions([end, tap(1, 'Walk on')])).toEqual([null, null]);
  expect(
    await cautions(
      [
        tap(0, 'Take lane 1', 'go', { about: ['sinks you and ends the crossing'] }),
        tap(1, 'Skip', 'go', { about: ['ends the round'] }),
      ],
      { daily: true },
    ),
  ).toEqual(['Sinks you and ends the crossing', null]);
});

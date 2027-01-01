import { expect, it } from 'vitest';
import { defineGame } from '../../core';
import { type Mini, type MiniMove, type MiniView, miniGrid, miniRace } from '../../mini';
import { directRules } from '../rules';
import { runMini } from './check';
import { layMini, layMiniPlaced, type MiniLayout, miniRoom } from './layout';
import { twoLines } from './paint';
import { miniFrame, playMini, startMini } from './play';
import { miniListing, tryMini } from './trial';
import { tryWatch } from './wrist';

const game = defineGame({
  name: 'Count',
  seats: [2, 2],
  setup: () => ({ n: 0 }),
  turn: (s) => s.n % 2,
  moves: {
    go(s) {
      s.n++;
    },
  },
  bot: () => ['go'],
  end: (s) => (s.n >= 12 ? { winners: [1] } : null),
});
const seed = 'ab'.repeat(32);
const day = '2027-01-01';
const chrome = { name: 'Count', names: ['Ann', 'Sam'] };
const WATCH = miniRoom(undefined, true);
const buttons = { choices: { items: [{ label: 'Go' }, { label: 'On' }] } };
const go = (n: number): MiniMove[] =>
  Array.from({ length: n }, (_, i) => ({ to: i, move: ['go', i] }));
const fine: MiniView = { parts: [buttons], moves: go(2) };
const words = (l: MiniLayout) => l.marks.flatMap((m) => m.text?.text ?? []);

async function setup(view: MiniView | Mini['view'], more: Partial<Mini> = {}) {
  const mini: Mini = { view: typeof view === 'function' ? view : () => view, ...more };
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const seats = chrome.names.map((name) => ({ name, bot: null }));
  const match = await rules.call('start', { seed, day, seats });
  const shown = runMini(mini, match, match.state, 0);
  const frame = miniFrame(m, match, 0, shown, {});
  const lay = (watch = true) => layMini(frame, shown.setup!, miniRoom(undefined, watch), chrome);
  return { rules, m, shown, frame, lay };
}

it('offers watches only games that play well there', async () => {
  const judge = async (view: MiniView | Mini['view'], more?: Partial<Mini>) => {
    const { rules, m } = await setup(view, more);
    return tryWatch(rules, m, { seed, day });
  };
  expect(await judge(fine)).toEqual({ watch: true, turns: 6, cut: [] });

  const board = miniGrid(3, 3, () => null);
  expect((await judge({ parts: [board], moves: go(9) })).why).toMatch(/places to choose/);
  const hidden = await judge((_, { room }) =>
    room === 'watch' ? fine : { parts: [board], moves: go(2) },
  );
  expect(hidden.why).toMatch(/place of the board/);
  const many = Array.from({ length: 12 }, (_, i) => ({ label: `Choice ${i}` }));
  expect((await judge({ parts: [{ choices: { items: many } }], moves: go(12) })).watch).toBe(false);
  const long = 'Choose whichever of these two buttons you would rather press next';
  expect(await judge({ ...fine, prompt: long })).toMatchObject({ watch: false, cut: [long] });
  expect((await judge({ ...fine, prompt: long, brief: 'Choose one' })).watch).toBe(true);
  expect(await judge(fine, { watch: false })).toEqual({ watch: false, turns: 0, cut: [] });
});

it('lists a place on watches only for games that suit one', async () => {
  const list = async (view: MiniView, more: Partial<Mini>) => {
    const { rules, m } = await setup(view, more);
    return miniListing(rules, m);
  };
  expect(await list(fine, { order: 7, watch: 2, scored: true })).toEqual({
    own: true,
    order: 7,
    watch: true,
    watchOrder: 2,
    scored: true,
  });
  const dense = { parts: [miniGrid(8, 8, () => null)], moves: go(64) };
  expect(await list(dense, { watch: 1 })).toEqual({ own: true, watch: false });
  const { rules, m } = await setup(dense, { watch: true });
  expect((await tryMini(rules, m, { seed, day })).offWatch).toBeTruthy();
});

it('fits prompts on a watch and still speaks them whole', async () => {
  expect(twoLines('Your turn', 100, 12, 9.5)).toEqual({ lines: ['Your turn'], size: 12 });
  expect(twoLines('Sam busted. Your roll now', 90, 12, 9, 11)?.lines).toEqual([
    'Sam busted.',
    'Your roll now',
  ]);
  expect(twoLines('x'.repeat(60), 90, 12, 9)).toBeNull();

  const prompt = 'Take a tile above 2 to score';
  const t = await setup({ ...fine, prompt, scores: [12, 3] });
  const l = t.lay();
  expect(l.cut).toBeUndefined();
  expect(words(l).slice(-2).join(' ')).toBe(prompt);

  const b = await setup({ ...fine, prompt, brief: 'Above 2' });
  expect(words(b.lay())).toContain('Above 2');
  expect(b.lay().status).toContain(prompt);
  expect(words(b.lay(false))).toContain(prompt);

  const race = { turn: 0, dice: [3], thrown: null, passed: [], throws: 1 } as any;
  const ctx = { me: 0, myTurn: true, result: null } as any;
  const r = miniRace(race, ctx, { moves: [], lead: '{1} captured a piece.', brief: 'Captured!' });
  expect(r).toMatchObject({
    prompt: '{1} captured a piece. Move a piece 3',
    brief: 'Captured! Move 3',
  });
});

it('holds the layout still while computers answer', async () => {
  const cards = ['2S', '5H', '9C', 'KD'] as const;
  const { rules, m } = await setup((v, { myTurn }) => ({
    parts: [
      { dice: { dice: [1, 3, 5] } },
      { hand: { cards: cards.slice(v.n ? 1 : 0) } },
      ...(myTurn ? [buttons] : []),
    ],
    moves: myTurn
      ? [
          { to: 'dice:0', move: ['go'] },
          { to: 'hand:0', move: ['go'] },
        ]
      : [],
  }));
  const start = await startMini(rules, m, { seed, day, room: 'watch' });
  const now = await playMini(rules, m, start.game, 0, 'watch');
  for (const size of [WATCH, miniRoom(undefined)]) {
    const a = layMiniPlaced(start.frame, start.setup, size, chrome);
    const b = layMini(now.before!, start.setup, size, chrome);
    const at = (l: MiniLayout, label: string) => l.areas.find((x) => x.label === label)?.r;
    const card = a.layout.areas.find((x) => /king/i.test(x.label))!;
    expect(at(b, card.label)).toEqual(card.r);
    const die = a.layout.areas.find((x) => /\b5\b/.test(x.label))!;
    expect(at(b, die.label)).toEqual(die.r);
  }
});

it('keeps the crown off dice that cannot score', async () => {
  const t = await setup({
    parts: [{ dice: { dice: [1, 1, 3, 3, 4], dim: [2, 3] } }, buttons],
    moves: [
      {
        pick: {
          submit: 'choices:0',
          alike: [
            [0, 1],
            [2, 3],
          ],
          sets: [{ set: [0] }, { set: [4] }],
          move: ['go'],
        },
      },
    ],
  });
  expect(t.shown.picks[0].from.sort()).toEqual([0, 1, 4]);

  const d = await setup({ parts: [{ dice: { dice: [1, 3], dim: [1] } }], moves: go(2) });
  expect(d.lay().areas.filter((a) => a.cell !== undefined)).toMatchObject([
    { cell: 0 },
    { cell: 1, aside: true },
  ]);
});

import { expect, it } from 'vitest';
import type { Dealt, Scene } from '../api';
import { defineGame } from '../core';
import { previewOf } from '../platform/judging';
import { checkEntry, entryProblem, entryTexts } from '../runtime/entry';
import { play } from '../test';
import { encodeDrawing } from './drawing';
import { arena } from './physics';
import {
  cutLine,
  inkGap,
  offsetAt,
  placeShapes,
  sceneProblem,
  sceneTrack,
  tracedAt,
  weekNumber,
} from './scene';

const scene: Scene = {
  width: 200,
  height: 200,
  accent: 'leaf',
  time: 2,
  shapes: [
    { circle: [20, 20, 10], fill: 'accent', move: [0, 0, 0, 2, 100, 0] },
    { path: [0, 0, 50, 50, 100, 0], smooth: true },
    { text: 'Hi', at: [100, 100] },
  ],
};

it('checks scenes and entries', () => {
  expect(sceneProblem(scene)).toBeNull();
  expect(sceneProblem({ ...scene, shapes: [{ circle: [1, 2] }] })).toMatch(/circle/);
  expect(sceneProblem({ ...scene, shapes: [{ circle: [1, 2, 3], fill: 'red' }] })).toMatch(/paint/);
  expect(checkEntry({ scene })).toEqual({ scene });
  expect(() => checkEntry({ other: 1 })).toThrow(/other/);
  expect(() => checkEntry('x', 'split')).toThrow(/choices/);
  expect(entryTexts({ title: 'A', scene })).toEqual(['A', 'Hi']);
});

it('previews entries without giving them away', () => {
  const e = { lines: ['Sly', 'Plain'], caption: '5 letters', reveal: 'otter', preview: 'Sly' };
  expect(checkEntry(e)).toEqual(e);
  expect(previewOf(e)).toEqual({ text: 'Sly', caption: '5 letters' });
  expect(previewOf({ scene, preview: { scene, title: 'T' } })).toEqual({ scene, title: 'T' });
  expect(previewOf({ text: 'A', reveal: 'B' })).toEqual({ text: 'A' });
  expect(previewOf('A')).toBe('A');
  expect(entryProblem({ text: 'A', preview: 'visit www.example.com' })).toBe('Leave out links');
  expect(() => checkEntry({ text: 'A', preview: { reveal: 'B' } })).toThrow(/reveal/);
  expect(() => checkEntry({ text: 'A', preview: { preview: 'B' } })).toThrow(/preview/);
});

it('moves and places shapes', () => {
  expect(offsetAt([0, 0, 0, 2, 100, 0], 1)).toEqual([50, 0]);
  expect(sceneTrack([0, 0, 0, 1, 10, 0, 2, 20, 0])).toEqual([0, 0, 0, 2, 20, 0]);
  expect(placeShapes([{ circle: [10, 0, 5] }], { x: 50, y: 50, scale: 2, turn: 90 })).toEqual([
    { circle: [50, 70, 10] },
  ]);
  expect(placeShapes([{ rect: [0, 0, 10, 5] }], { x: 50, flip: true })).toEqual([
    { rect: [40, 0, 10, 5] },
  ]);
});

it('traces lines over time', () => {
  const h = { path: [0, 0, 100, 0], trace: [1, 3] as [number, number] };
  expect(sceneProblem({ ...scene, shapes: [h] })).toBeNull();
  expect(sceneProblem({ ...scene, shapes: [{ ...h, trace: [3, 1] }] })).toMatch(/trace/);
  expect(sceneProblem({ ...scene, shapes: [{ circle: [1, 2, 3], trace: [0, 1] }] })).toMatch(
    /trace/,
  );
  expect([0, 2, 5].map((t) => tracedAt(h, t))).toEqual([0, 0.5, 1]);
  expect(cutLine([0, 0, 10, 0, 10, 10], 15)).toEqual([0, 0, 10, 0, 10, 5]);
  expect(placeShapes([h], { x: 5 })[0]).toEqual({ path: [5, 0, 105, 0], trace: [1, 3] });
  expect(inkGap([0, 100, 300, 100], 150, 110)).toBe(10);
});

it('measures ink and weeks', () => {
  const d = encodeDrawing({ width: 320, height: 320, strokes: [{ points: [0, 100, 300, 100] }] });
  expect(inkGap(d, 150, 110)).toBe(10);
  // 2026-12-28 is a Monday.
  expect(weekNumber('2026-12-28')).toBe(weekNumber('2026-12-27') + 1);
  expect(weekNumber('2027-01-03')).toBe(weekNumber('2026-12-28'));
});

it('drops a body down a ramp into a cup', () => {
  const a = arena({
    width: 300,
    height: 400,
    radius: 8,
    cushion: 0.3,
    walls: [{ from: [20, 100], to: [200, 160] }],
    holes: [{ at: [240, 380], r: 30 }],
  });
  const d = a.drop([60, 30], { marks: [{ at: [150, 130], r: 10 }] });
  expect(d.walls[0]).toBeGreaterThan(0);
  expect(d.marks[0]).toBeGreaterThan(0);
  expect(d.end).toBe('hole');
  expect(a.drop([60, 30]).track).toEqual(d.track);
  expect(arena({ width: 300, height: 400, radius: 8 }).drop([100, 50]).end).toBe('rest');
});

interface S {
  dealt: Dealt[];
  word: number;
  done: boolean;
  challenge: boolean;
  entered: boolean;
}
const riddles = defineGame({
  name: 'Riddles',
  daily: {},
  setup: ({ dealt, personal, challenge, entered }): S => ({
    dealt,
    entered,
    word: personal.int(0, 1e9),
    done: false,
    challenge,
  }),
  moves: {
    finish(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
  boards: {
    b: {
      title: 'Riddles',
      period: 'day',
      votes: { style: 'play', range: [0, 3], judging: { after: true } },
      entry: (s) => (s.challenge ? null : { text: 'clue', reveal: 'cat' }),
      prompt: () => 'Animals',
      examples: () => [
        { entry: 'one', secret: 1 },
        { entry: 'two', secret: 2 },
        { entry: 'three', secret: 3 },
      ],
      deal: { count: 3, secret: () => 'cat', judge: (s) => s.dealt.map(() => 2) },
    },
  },
});

it('deals entries and judges them', async () => {
  const m = await play(riddles, { dealt: [{ entry: 'mine', secret: 'dog' }] });
  expect(m.manifest.boards[0]).toMatchObject({
    deal: { count: 3 },
    votes: { style: 'play', judging: { after: true, hours: 24 } },
  });
  expect(m.state.dealt.map((d) => d.example)).toEqual([false, true, true]);
  await m.move(['finish']);
  expect(await m.entries()).toEqual([
    {
      board: 'b',
      seat: 0,
      kind: 'votes',
      entry: { text: 'clue', reveal: 'cat' },
      prompt: 'Animals',
      secret: 'cat',
      judged: [2, 2, 2],
    },
  ]);
  const c = await play(riddles, { dealt: [{ entry: 'x' }], challenge: true, player: 'b' });
  expect(c.state.dealt).toHaveLength(1);
  expect([c.state.entered, (await play(riddles, { entered: true })).state.entered]).toEqual([
    false,
    true,
  ]);
  expect(c.state.word).not.toBe(m.state.word);
  await c.move(['finish']);
  expect(await c.entries()).toEqual([
    { board: 'b', seat: 0, kind: 'votes', entry: null, judged: [2] },
  ]);
});

it('fills in defaults for each style', async () => {
  const of = (votes: any) =>
    play(
      defineGame({
        name: 'V',
        setup: () => ({}),
        moves: {},
        boards: { b: { title: 'B', period: 'day', entry: () => 'x', votes } },
      }),
    );
  expect((await of({ style: 'rate' })).manifest.boards[0]).toMatchObject({
    votes: { range: [1, 3], entrantsOnly: true, judging: { hours: 12 } },
  });
  expect((await of({ style: 'pick', batch: 3 })).manifest.boards[0]).toMatchObject({
    votes: { range: [0, 1], batch: 3 },
  });
  await expect(of({ style: 'play' })).rejects.toThrow(/deal/);
});

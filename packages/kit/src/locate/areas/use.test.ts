import { afterEach, expect, it } from 'vitest';
import { defineGame } from '../../core';
import { type MiniView, miniGrid } from '../../mini';
import { runMini } from '../../runtime/mini/check';
import { describeMini } from '../../runtime/mini/describe';
import { miniFrame } from '../../runtime/mini/play';
import { directRules } from '../../runtime/rules';
import { coordsOf, IS, locate, mayHaveCoords, type Sighting } from '..';
import { AREAS, type LocateArea } from '.';

const game = defineGame({
  name: 'Any',
  setup: () => ({ n: 0 }),
  turn: () => 0,
  moves: { go() {} },
  end: () => null,
});

async function moment(view: MiniView) {
  const mini = { view: () => view };
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: [{ name: 'Ann', bot: null }],
  });
  const frame = miniFrame(m, match, 0, runMini(mini, match, match.state, 0), {});
  return { frame, d: describeMini(frame, { names: ['Ann'] }) };
}

const seen: Sighting = {
  w: 400,
  h: 600,
  groups: [{ kind: 'grid', label: '', cols: 3 }],
  spots: Array.from({ length: 9 }, (_, i) => ({
    kind: 'cell',
    id: `${i}`,
    label: '',
    text: '',
    group: 0,
    within: -1,
    is: IS.control | IS.live,
    x: (i % 3) * 50,
    y: Math.floor(i / 3) * 50,
    w: 40,
    h: 40,
  })),
};
const view: MiniView = {
  parts: [miniGrid(3, 3, () => null)],
  moves: [{ to: 0, move: ['go', 1], a11y: 'One' }],
};

const areas = AREAS as LocateArea[];
const real = areas.slice();
afterEach(() => void areas.splice(0, areas.length, ...real));

it('asks only the areas a view has cues for', async () => {
  const label = { text: 'A', x: 5, y: 5, at: 'in' as const };
  areas.splice(0, areas.length, {
    name: 'table',
    pair: () => new Map([[0, 8]]),
    find: (_, a) => (a.label === 'Two' ? { at: [[4]] } : undefined),
    labels: () => true,
    coords: () => [label],
  });
  const plain = await moment(view);
  expect(locate(plain.frame, plain.d, seen)(plain.d.actions[0], [0])).toEqual({ at: [[0]] });

  const { frame, d } = await moment({ ...view, cues: { table: { things: [] } } });
  const find = locate(frame, d, seen);
  const [a] = d.actions;
  expect(find(a, [0])).toEqual({ at: [[8]] });
  expect(find({ ...a, label: 'Two' }, [0])).toEqual({ at: [[4]] });
  expect(mayHaveCoords(d)).toBe(true);
  const c = coordsOf(frame, d, seen);
  expect(c.labels).toContainEqual(label);
  expect(c.anchors.length).toBeGreaterThan(0);
  expect(find(a, [1, 2, 5], false, true)).toEqual({ at: [[1], [5], [2]], travels: true });
});

import { expect, it } from 'vitest';
import { checkEntry } from 'zolvery/runtime';
import { gameData } from 'zolvery/test';
import { game, OBJECTS } from '../../games/dusty-placard/game';
import { type Exhibit, giveaway, readExhibit } from '../../games/dusty-placard/label';

it('has a drawable scene and nine examples for each', () => {
  const all = Object.values(gameData<Exhibit>(game));
  expect(all).toHaveLength(OBJECTS);
  expect(new Set(all.map((e) => e.name)).size).toBe(OBJECTS);
  for (const e of all) {
    expect(readExhibit(e)).toEqual(e);
    expect(e.examples.length).toBeGreaterThanOrEqual(9);
    checkEntry({ title: e.name, scene: e.scene });
    for (const x of e.examples) expect([x, giveaway(x, e.name, e.also)]).toEqual([x, null]);
  }
});

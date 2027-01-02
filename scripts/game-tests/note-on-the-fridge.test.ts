import { expect, it } from 'vitest';
import {
  describeMini,
  directRules,
  layMini,
  miniFrame,
  miniGaps,
  miniMoves,
  miniRoom,
  showMini,
} from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { dayAt, dayCount, readDay } from '../../games/note-on-the-fridge/bank';
import { game } from '../../games/note-on-the-fridge/game';
import mini from '../../games/note-on-the-fridge/mini';
import {
  DRAFT,
  draftKey,
  MOST,
  noteProblem,
  type Piece,
  piecesOf,
} from '../../games/note-on-the-fridge/note';

const days = Array.from({ length: dayCount }, (_, i) => dayAt(i));

it('has four months of sound prompts', () => {
  expect(dayCount).toBeGreaterThanOrEqual(120);
  expect(new Set(days.map((d) => d.prompt)).size).toBe(dayCount);
  for (const d of days) {
    expect(readDay(d), d.prompt).toEqual(d);
    expect(d.examples, d.prompt).toHaveLength(9);
    expect(d.prompt.length, d.prompt).toBeLessThanOrEqual(46);
  }
});

it('lets ordinary pairs of tiles through the word filter', () => {
  const refused: string[] = [];
  for (const { prompt, tiles } of days) {
    const filler = tiles.findIndex((t) => t.length <= 5);
    for (let a = 0; a < tiles.length; a++)
      for (let b = 0; b < tiles.length; b++) {
        const note: Piece[] = [
          [a, ''],
          [b, ''],
          [filler, ''],
        ];
        if (noteProblem(note, tiles)) refused.push(`${prompt}: ${tiles[a]} ${tiles[b]}`);
      }
  }
  expect(refused).toEqual([]);
});

it('fits every prompt in mini mode, with notes of any length', async () => {
  const rules = directRules(game, undefined, undefined, undefined, mini);
  const m = await rules.call('describe', {});
  const chrome = { name: m.name, names: ['You'] };
  for (const d of days) {
    const t = await play(game, { content: d });
    const setup = (await showMini(rules, m, t.match, 0, { setup: true })).setup!;
    const longest = d.tiles
      .map((_, i) => i)
      .sort((a, b) => d.tiles[b].length - d.tiles[a].length)
      .slice(0, MOST)
      .map((i): Piece => [i, '']);
    for (const value of [[], piecesOf(d.examples[0], d.tiles)!, longest]) {
      const draft = { name: DRAFT, key: draftKey(d.prompt), value };
      const shown = await showMini(rules, m, t.match, 0, { draft });
      const f = miniFrame(m, t.match, 0, shown, { draft });
      expect(layMini(f, setup, miniRoom(undefined), chrome).tight, d.prompt).toBeUndefined();
      expect(miniGaps(f), d.prompt).toEqual([]);
      const labels = describeMini(f, { names: ['You'] }).actions.map((a) => a.label);
      expect(new Set(labels).size, d.prompt).toBe(labels.length);
      expect(miniMoves(shown).length > 0, d.prompt).toBe(!noteProblem(value, d.tiles));
    }
  }
});

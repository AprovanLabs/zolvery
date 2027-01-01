import { defineMini, type MiniPart, type MiniTap, type Move, miniGrid, type Sheet } from 'zolvery';
import {
  bit,
  boxOf,
  type Cage,
  clashes,
  digitOf,
  noted,
  notesOf,
  type Puzzle,
  peers,
  regions,
  SIZE,
} from './cages';

const DIGITS = [1, 2, 3, 4, 5, 6];
const WORDS = ['', '', 'two', 'three', 'four'];
const BOXES = [
  'top left',
  'top right',
  'middle left',
  'middle right',
  'bottom left',
  'bottom right',
];

function asks(cage: Cage, cells: number[]): string {
  const n = cage.cells.length;
  const sum = cage.cells.reduce((a, i) => a + digitOf(cells[i]), 0);
  const gaps = cage.cells.filter((i) => !digitOf(cells[i])).length;
  return gaps && gaps < n && sum < cage.total
    ? `Sum ${cage.total}, ${cage.total - sum} to go`
    : `These ${WORDS[n]} total ${cage.total}`;
}

export default defineMini<Puzzle & Sheet>({
  settings: { level: 'easy' },
  accent: 'lilac',
  lines: 0,
  things: {
    put: { icon: 'number' },
    erase: { icon: 'discard' },
  },
  view(s, { result }) {
    const { cages, cells } = s;
    const groups = regions(s);
    const fixed = new Set(s.fixed ?? []);
    const wrong = new Set(s.wrong);
    const clash = result ? new Set<number>() : clashes(s, cells);
    const all = cells.map((_, i) => i);
    const open = all.filter((i) => !fixed.has(i));
    const filled = open.filter((i) => digitOf(cells[i])).length;
    const spot = (i: number) => `row ${Math.floor(i / SIZE) + 1}, column ${(i % SIZE) + 1}`;

    const parts: MiniPart[] = [
      {
        ...miniGrid(
          SIZE,
          SIZE,
          (i) => {
            const v = digitOf(cells[i]);
            const cage = cages[groups[i]];
            const box = boxOf(i);
            const mine = !fixed.has(i);
            const bad = !result && (wrong.has(i) || clash.has(i));
            const marks = result ? [] : DIGITS.filter((d) => notesOf(cells[i]) & bit(d));
            const rest = cage.cells.flatMap((j) =>
              j !== i && digitOf(cells[j]) ? [cells[j]] : [],
            );
            return {
              text: v ? String(v) : marks.length ? marks.join('') : undefined,
              faint: !v && marks.length > 0,
              note: mine && cage.cells[0] === i ? String(cage.total) : undefined,
              // Thick lines outline the groups, so shading tells the boxes apart.
              tint: result
                ? mine
                  ? 'good'
                  : undefined
                : bad
                  ? 'bad'
                  : (box + Math.floor(box / 2)) % 2
                    ? 'accent'
                    : undefined,
              a11y: {
                label: `Row ${spot(i).slice(4)}, ${v || (marks.length ? `notes ${marks.join(' ')}` : 'empty')}`,
                about: [
                  mine ? `${cage.cells.length} cells add up to ${cage.total}` : 'fixed',
                  `${BOXES[box]} box`,
                  !result && rest.length > 0 && `with ${rest.join(' and ')}`,
                  !result && (wrong.has(i) ? 'wrong' : clash.has(i) && 'clashes'),
                ],
              },
            };
          },
          { look: 'framed', regions: groups },
        ),
        a11y: 'Killer Sudoku grid',
      },
    ];

    const moves: MiniTap[] = [];
    if (!result) {
      parts.push({
        a11y: 'Numbers',
        keys: {
          layout: 'pad',
          bare: true,
          cols: 7,
          keys: [
            ...DIGITS.map((d) =>
              cells.filter((v) => v === d).length >= SIZE
                ? { key: String(d), tone: 'quiet' as const, a11y: { about: ['all 6 are placed'] } }
                : String(d),
            ),
            { key: '×', a11y: 'Erase' },
          ],
        },
      });
      if (filled)
        moves.push({
          to: 'menu',
          label: 'Check',
          mark: 'check',
          move: ['check'],
          a11y: {
            label: 'Check my numbers',
            icon: 'yes',
            about: ['marks wrong numbers', 'counts as a hint'],
            aliases: ['check'],
          },
        });
      moves.push({
        to: 'menu',
        label: 'Hint',
        mark: 'star',
        move: ['hint'],
        a11y: {
          label: 'Take a hint',
          icon: 'choose',
          about: ['fills in or fixes one number'],
          aliases: ['hint', 'clue'],
        },
      });
      for (const i of open) {
        const v = digitOf(cells[i]);
        const ask = asks(cages[groups[i]], cells);
        if (cells[i])
          moves.push({
            from: i,
            to: 'keys:×',
            move: ['fill', [[i, 0]]],
            ask,
            a11y: { label: `Clear ${v || 'notes'} from ${spot(i)}`, thing: 'erase' },
          });
        for (const d of DIGITS) {
          if (d === v) continue;
          const fills: [number, number][] = [[i, d]];
          for (const j of all) {
            const mask = notesOf(cells[j]);
            if (j !== i && mask & bit(d) && (peers(i, j) || groups[i] === groups[j]))
              fills.push([j, noted(mask & ~bit(d))]);
          }
          const move: Move = ['fill', fills];
          // Described from the key, so the cell's facts aren't read as a piece moving.
          moves.push({
            from: `keys:${d}`,
            to: i,
            move,
            ask: `Pick a cell for ${d}`,
            a11y: { label: `Put ${d} in ${spot(i)}`, thing: 'put', value: d },
          });
          moves.push({ from: i, to: `keys:${d}`, move, ask });
        }
      }
    }

    return {
      score: `${filled}/${open.length}`,
      prompt: result
        ? ''
        : wrong.size
          ? `${wrong.size} wrong`
          : clash.size
            ? 'Something clashes'
            : filled === open.length
              ? 'Something is off'
              : 'Fill in 1 to 6',
      a11y: {
        label: result ? 'Every number is right' : `${filled} of ${open.length} numbers filled in`,
        about: result
          ? []
          : [
              'use 1 to 6 once in each row, column, and 2 by 3 box',
              'the numbers in each group add up to its total without repeating',
            ],
      },
      parts,
      moves,
    };
  },
});

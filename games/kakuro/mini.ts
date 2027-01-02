import {
  defineMini,
  type MiniPart,
  type MiniTap,
  type Move,
  miniGrid,
  miniSheet,
  type Sheet,
} from 'zolvery';
import { DIGITS, type Puzzle, type Run, standing } from './runs';

const clue = (r: Run) => `${r.sum} ${r.down ? 'down' : 'across'}`;
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

export default defineMini<Puzzle & Sheet>({
  settings: { level: 'easy' },
  accent: 'lilac',
  things: {
    put: { icon: 'number' },
    erase: { icon: 'discard' },
  },
  view(s, { result }) {
    const { rows, cols, runs, cells } = s;
    const through: Run[][] = cells.map(() => []);
    const clues: Run[][] = cells.map(() => []);
    for (const r of runs) {
      clues[r.at].push(r);
      for (const i of r.cells) through[i].push(r);
    }
    const stands = new Map(runs.map((r) => [r, standing(r, cells)]));
    const wrong = new Set(result ? [] : s.wrong);
    const open = cells.flatMap((_, i) => (through[i].length ? [i] : []));
    const filled = open.filter((i) => cells[i]).length;
    // Numbered as the full game does, past the border of clues.
    const spot = (i: number) => `row ${Math.floor(i / cols)}, column ${i % cols}`;
    const clashes = (i: number) =>
      !result && !!cells[i] && through[i].some((r) => stands.get(r) === 'off');

    const parts: MiniPart[] = [
      {
        ...miniGrid(
          rows,
          cols,
          (i) => {
            const t = through[i];
            if (!t.length) {
              const c = clues[i];
              if (!c.length) return { off: true };
              const across = c.find((r) => !r.down);
              const down = c.find((r) => r.down);
              const bad = !result && c.some((r) => stands.get(r) === 'off');
              return {
                // Down before the stroke and across after it, as on paper.
                text: `${down?.sum ?? ''}\\${across?.sum ?? ''}`,
                tint: bad ? 'bad' : 'accent',
                a11y: `Clue: ${c.map(clue).join(', ')}`,
              };
            }
            const v = cells[i];
            const bad = wrong.has(i) || clashes(i);
            return {
              text: v ? String(v) : undefined,
              tint: result ? 'good' : bad ? 'bad' : undefined,
              a11y: {
                label: `${cap(spot(i))}, ${v || 'empty'}`,
                about: [
                  ...t.map((r) => `${clue(r)} in ${r.cells.length} cells`),
                  wrong.has(i) ? 'wrong' : bad && 'clashes',
                ],
              },
            };
          },
          { look: 'framed' },
        ),
        a11y: 'Kakuro grid',
      },
    ];

    const moves: MiniTap[] = [];
    if (!result) {
      parts.push({
        a11y: 'Digits',
        keys: {
          layout: 'pad',
          bare: true,
          cols: 5,
          keys: [...DIGITS.map(String), { key: '×', a11y: 'Erase' }],
        },
      });
      // Large custom boards offer one order of taps, to stay within the limit on moves.
      const both = open.length <= 30;
      for (const i of open) {
        const v = cells[i];
        const ask = through[i].map((r) => `${clue(r)} (${r.cells.length} cells)`).join(', ');
        if (v)
          moves.push({
            from: i,
            to: 'keys:×',
            move: ['fill', [[i, 0]]],
            ask,
            a11y: { label: `Clear ${v} from ${spot(i)}`, thing: 'erase' },
          });
        for (const d of DIGITS) {
          if (d === v) continue;
          const move: Move = ['fill', [[i, d]]];
          // Described from the key, so the cell's facts aren't read as a piece moving.
          moves.push({
            from: `keys:${d}`,
            to: i,
            move,
            ask: `Pick a cell for ${d}`,
            a11y: { label: `Put ${d} in ${spot(i)}`, thing: 'put', value: d },
          });
          if (both) moves.push({ from: i, to: `keys:${d}`, move, ask });
        }
      }
    }

    const off = runs.find((r) => stands.get(r) === 'off');
    return {
      score: `${filled}/${open.length}`,
      prompt: result
        ? ''
        : wrong.size
          ? `${wrong.size} wrong`
          : off
            ? `${clue(off)} can't work`
            : filled === open.length
              ? 'Something is off'
              : 'Down \\ across: make each sum',
      a11y: {
        label: result ? 'Every digit is right' : `${filled} of ${open.length} digits filled in`,
        about: result ? [] : ['each run holds different digits 1 to 9 that add up to its clue'],
      },
      parts,
      moves,
      puzzle: miniSheet(s, {
        open: () => false,
        most: 9,
        without: ['clear'],
        unit: { one: 'digit', many: 'digits' },
        says: {
          check: { about: ['marks wrong digits', 'counts as a hint'] },
          hint: { about: ['fills in or fixes one digit', 'counts as a hint'] },
        },
      }).puzzle,
    };
  },
});

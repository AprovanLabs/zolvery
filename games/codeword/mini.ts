import { defineMini, miniCipher, miniGrid, miniSheet, type Sheet } from 'zolvery';
import { letterOf, type Puzzle, slotsOf } from './code';

export default defineMini<Puzzle & Sheet>({
  voiceOnly: true,
  view(s, { myTurn, result }) {
    const { rows, cols, code, cells } = s;
    const slots = slotsOf(s);
    const letter = (k: number) => letterOf(cells[k]).toUpperCase();
    const play = miniCipher(s, {
      live: myTurn && !result,
      keys: cells.map((_, k) => k + 1),
      words: slots.map((w) => w.cells.map((i) => code[i] - 1)),
      targets: cells.map((_, k) => code.flatMap((c, i) => (c === k + 1 ? [i] : [])).slice(0, 6)),
      spans: slots.map((w) => [w.cells[0], w.cells[w.cells.length - 1]]),
    });
    const filled = cells.filter(Boolean).length;
    return {
      prompt: result ? '' : 'Say which letter a number stands for',
      a11y: `${filled} of ${cells.length} letters filled in`,
      parts: [
        {
          a11y: 'Codeword grid',
          ...miniGrid(rows, cols, (i) =>
            code[i] ? { a11y: `${code[i]}, ${letter(code[i] - 1) || 'empty'}` } : null,
          ),
        },
      ],
      moves: play.moves,
      cues: play.cues,
      puzzle: miniSheet(s, { most: 26, unit: { one: 'letter', many: 'letters' } }).puzzle,
    };
  },
});

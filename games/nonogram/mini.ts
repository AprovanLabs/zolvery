import { defineMini, miniGrid, miniRanges, miniSheet, type Sheet } from 'zolvery';
import { CROSS, linesOf, type Picture, runs, SHADE, sameRuns } from './picture';

const WHAT = ['empty', 'crossed out', 'shaded'];

export default defineMini<Picture & Sheet>({
  voiceOnly: true,
  view(s, { myTurn, result }) {
    const { size, cells } = s;
    const lines = linesOf(size);
    const clues = s.rows.concat(s.cols);
    const met = lines.map((line, l) => sameRuns(runs(cells, line), clues[l]));
    const implied = new Set<number>();
    lines.forEach((line, l) => {
      if (met[l]) for (const i of line) if (!cells[i]) implied.add(i);
    });
    const play = miniRanges(s, {
      rows: size,
      cols: size,
      live: myTurn && !result,
      lines: true,
      sides: ['bottom', 'right'],
      shown: { value: CROSS, cells: [...implied] },
      tools: [
        {
          value: SHADE,
          does: 'Fill',
          done: 'shaded',
          icon: 'place',
          words: [
            'shade',
            'shaded',
            'shading',
            'color',
            'colour',
            'paint',
            'black',
            'blacken',
            'darken',
            'mark',
            'ink',
          ],
        },
        {
          value: CROSS,
          does: 'Cross out',
          done: 'crossed out',
          icon: 'choose',
          words: ['cross', 'crossed', 'x', 'ex', 'exclude', 'strike', 'block', 'eliminate'],
        },
      ],
    });
    const done = met.filter(Boolean).length;
    return {
      prompt: result ? s.title : 'Shade squares to match the numbers',
      a11y: result
        ? `Solved: ${s.title || 'the picture'}`
        : `${size} by ${size} picture, ${done} of ${lines.length} lines done`,
      parts: [
        {
          a11y: 'Picture',
          ...miniGrid(size, size, (i) => ({
            a11y: `${play.name(i)}, ${WHAT[implied.has(i) ? CROSS : cells[i]]}`,
          })),
        },
      ],
      moves: play.moves,
      cues: play.cues,
      puzzle: miniSheet(s, { most: SHADE, unit: { one: 'square', many: 'squares' } }).puzzle,
    };
  },
});

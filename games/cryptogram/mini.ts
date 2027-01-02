import { defineMini, miniCipher, miniSheet, type Sheet } from 'zolvery';
import { isLetter, letterOf, type Puzzle } from './cipher';

export default defineMini<Puzzle & Sheet>({
  voiceOnly: true,
  view(s, { myTurn, result }) {
    const words = s.code
      .split(' ')
      .map((w) => [...w].filter(isLetter).map((c) => s.keys.indexOf(c)))
      .filter((w) => w.length);
    const keys = [...s.keys];
    // Targets are the letters in reading order, as the full game lays them out.
    const targets: number[][] = keys.map(() => []);
    const spans: number[][] = [];
    let t = 0;
    for (const w of words) {
      spans.push(w.length > 1 ? [t, t + w.length - 1] : [t]);
      for (const k of w) {
        if (targets[k].length < 6) targets[k].push(t);
        t++;
      }
    }
    const play = miniCipher(s, {
      live: myTurn && !result,
      keys,
      words,
      targets,
      spans,
      other: true,
      numbered: true,
    });
    const wide = 20;
    const flat = words.flat();
    const filled = s.cells.filter(Boolean).length;
    return {
      prompt: result ? '' : 'Say what a coded letter stands for',
      a11y: `${filled} of ${keys.length} letters filled in`,
      parts: [
        {
          a11y: 'Coded sentence',
          directions: false,
          track: {
            places: {
              width: wide,
              height: Math.ceil(flat.length / wide),
              at: flat.map((_, i) => [(i % wide) + 0.5, Math.floor(i / wide) + 0.5] as const),
            },
            cells: flat.map((k) => ({
              a11y: `Code ${keys[k].toUpperCase()}, ${letterOf(s.cells[k]).toUpperCase() || 'empty'}`,
            })),
          },
        },
      ],
      moves: play.moves,
      cues: play.cues,
      puzzle: miniSheet(s, { most: 26, unit: { one: 'letter', many: 'letters' } }).puzzle,
    };
  },
});

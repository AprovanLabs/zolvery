import { defineMini, miniPush, type PushPuzzle, type PushWay, type Steps } from 'zolvery';
import { board, pen, verdict } from './field';

export default defineMini<PushPuzzle & Steps<PushWay>>({
  accent: 'leaf',
  watch: false,
  things: {
    sheep: {
      label: 'sheep',
      aliases: ['lamb', 'ewe'],
      about: ['stays put and blocks the way'],
    },
    dog: { label: 'your dog', aliases: ['dog', 'sheepdog', 'you'] },
    bale: { label: 'hay bale', aliases: ['bale', 'hay', 'block'], about: ['can be pushed'] },
    hedge: { label: 'hedge', aliases: ['bush', 'wall'], about: ['blocks the way'] },
    grass: { label: "sheep's grass", about: ['the sheep can reach it'] },
  },
  view: miniPush(board, {
    label: 'Field',
    prompt: (f) => `Fence in exactly ${f.extra.size} squares`,
    a11y: (f, p) => {
      const c = p.at;
      return `The sheep has ${pen(f, p).cells.length} squares of grass and wants ${f.extra.size}. ${verdict(f, p)} Your dog is at row ${f.grid.row(c) + 1}, column ${f.grid.col(c) + 1}.`;
    },
    score: (f, p) => pen(f, p).cells.length,
    walker: { art: 'dog', a11y: { thing: 'dog', about: ['must end outside the pen'] } },
    block: () => ({ art: 'bale', a11y: { thing: 'bale' } }),
    name: () => 'bale',
    floor(s, p, f) {
      if (s.floor === '#') return { tint: 'gray', a11y: { thing: 'hedge' } };
      if (s.cell === f.extra.sheep)
        return {
          tint: 'accent',
          a11y: { about: ['counts as one square of grass'] },
          piece: { art: board.won(f, p) ? 'sheep-awake' : 'sheep', a11y: { thing: 'sheep' } },
        };
      return pen(f, p).cells.includes(s.cell) ? { tint: 'accent', a11y: { thing: 'grass' } } : null;
    },
    about(f, a, b) {
      const was = pen(f, a);
      const is = pen(f, b);
      if (was.cells.length === is.cells.length && was.inside === is.inside) return [];
      return [
        `leaves the sheep ${is.cells.length} squares`,
        was.inside && !is.inside && 'shuts the dog out of the pen',
        !was.inside && is.inside && 'lets the dog into the pen',
      ];
    },
  }),
});

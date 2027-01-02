import { video } from 'kit';
import { writeSteps } from 'zolvery';
import { board, pen } from 'repo/games/just-enough-grass/field';
import { draw, lastPushes, push } from './shared/jan1-puzzles';

const field = (content: string, before = '') => push(board, content, ['.z-stats', '.z-cells'], before);

export default video({
  hook: 'Fence the sheep into exactly five squares',
  caption: "Your dog pushes hay bales to fence in a sheep. Count the sheep's own square too.",
  takes: {
    a: field('#..../.b..#/....#/.b.##/...s./..b@# 5', 'luuullururdd'),
    b: field('....#/..@../#b#b#/...../s.#.. 5'),
  },
  parts: [
    { take: 'a', say: 'Which bale do you push down?', cap: 'The left one gives the sheep five' },
    { take: 'b', head: 'The sheep has four squares too many', say: 'Which bale trims the pen to five?', cap: 'The right bale cuts off the extra four' },
  ],
  find: {
    // Endings where one nearby push fits and another leaves the pen a square off.
    ends() {
      for (const { room, from, win, others, before } of lastPushes(board, 'just-enough-grass')) {
        const size = room.extra.size;
        const near = others.find((s) => {
          const p = pen(room, s.to);
          return s.steps.length <= 3 && !p.inside && Math.abs(p.cells.length - size) === 1;
        });
        if (!near || win.steps.length > 3 || room.cols > 6 || room.rows > 6) continue;
        console.log(room.text, before, writeSteps(win.steps), 'near miss', writeSteps(near.steps), pen(room, near.to).cells.length);
        console.log(draw(room, [from, win.to, near.to], (p, i) => (room.floor[i] === '.' && pen(room, p).cells.includes(i) ? ',' : room.floor[i])));
      }
    },
  },
});

import { video, type Take } from 'kit';

// A block, then a classic fork: opposite corners, a weak reply on the edge, and two threats at once.
const BLOCK = [1, 0, 4, 3, 6, 7, 2];
const FORK = [0, 4, 8, 1, 6, 3, 7];

function play(moves: number[], at: number, n: number, gap = 1.2, tail = 0.5): Take {
  const log = moves.map((i, k) => ({ seat: k % 2, move: ['mark', i] }));
  return {
    open: { seed: 1, speed: 'brisk', w: 460, h: 640, dpr: 2.4, css: '.z-board{padding-inline:10px!important;gap:16px!important}', replay: log.slice(0, at), hold: true },
    async setup(c) {
      await c.skip(1000, 100);
      await c.around(['.z-seats', '.ttt'], 10);
    },
    async play(c) {
      await c.rec(0.4);
      for (const [k, { seat, move }] of log.slice(at, at + n).entries()) {
        if (seat === 0) {
          const p = await c.mid(`[data-place="${move[1]}"]`);
          c.tap(p.x, p.y);
          await c.rec(0.2);
          c.mark('m' + k);
          await c.move(move);
        } else {
          c.mark('m' + k);
          await c.bot(move);
        }
        await c.rec(gap);
      }
      await c.rec(tail);
    },
  };
}

export default video({
  hook: 'Set up two ways to win at once',
  caption: 'Take opposite corners and your rival has to answer carefully. One wrong reply leaves two open lines.',
  takes: {
    a: play(BLOCK, 4, 3, 1.1),
    b: play(FORK, 2, 3, 1.1),
    c: play(FORK, 5, 2, 1.3, 1.3),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Block their line before they finish it' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Take a third corner for two threats' },
    { take: 'c', from: 0.1, to: 'end', cap: 'They block one, you win on the other' },
  ],
});

import { video, drag, type Take } from 'kit';
import { write } from 'repo/games/cocklewalk/sandbar';

/** Each square is its height and, after it, what its shell is worth. */
function sandbar(rows: string[], walked: number[], rest: number[], par: number): Take {
  const sq = rows.join(' ').split(/\s+/);
  const content = write({ heights: sq.map((x) => +x[0]), shells: sq.map((x) => +(x[1] ?? 0)) }, par, [...walked, ...rest]);
  let path: number[] = [];
  return {
    open: { daily: true, content, w: 460, h: 720, dpr: 2.4, speed: 'normal', css: '.cockle{justify-content:flex-start!important}' },
    async prepare(s, o) {
      // The game turns the sandbar each day, so follow its own copy of the walk.
      const best: number[] = (await s.start(o)).state.best;
      path = best.slice(walked.length - 1);
      return { replay: [{ seat: 0, move: ['step', [[0, best.slice(0, walked.length)]]] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.around(['.z-stats', '.z-cells'], 10);
    },
    async play(c) {
      await c.rec(0.2);
      const pts = await Promise.all(path.map((i) => c.mid(c.loc(`[data-cell="${i}"]`))));
      const sec = 0.4 * rest.length;
      await drag(c, pts, sec, { hold: 0.1, end: 0.1 });
      // Finishing drains the tide again, so hold on the last shell.
      await c.rec(3 - sec);
      const st = await c.state();
      if (st.steps.join() !== st.best.join()) throw new Error('the drag missed: ' + st.steps);
    },
  };
}

export default video({
  hook: 'Grab the shells before the tide comes in',
  caption: 'Walk your crab across a sandbar while the tide rises every three steps. A new sandbar each day.',
  takes: {
    a: sandbar([
      '1  1  1  23 2  1 ',
      '1  1  24 2  22 1',
      '1  34 4  3  32 1',
      '1  1  4  1  1  1',
      '1  1  55 4  1  1 ',
      '1  1  1  1  1  1',
    ], [4, 10, 9, 8, 14, 15, 16, 15, 14], [13, 14, 20, 26], 14),
    b: sandbar([
      '1  1  1  1  1  1',
      '1  1  2  23 1  1 ',
      '1  24 2  3  1  1',
      '1  1  45 3  4  43',
      '1  1  1  1  1  54',
      '1  1  1  1  1  1',
    ], [9, 8, 14, 13, 14, 15, 14, 15, 21], [22, 23, 29], 11),
  },
  parts: [
    { take: 'a', say: 'Which shell do you take first?', cap: 'Low sand first, then the 5 up high' },
    { take: 'b', head: 'The biggest shell sits by itself', say: 'Which way scores more?', cap: 'Skip the 5 and collect 7 points' },
  ],
});

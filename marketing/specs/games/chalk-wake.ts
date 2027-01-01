import { video, drag, type Take } from 'kit';
import * as W from 'repo/games/chalk-wake/wake';

/** Traces the wake up to its last few hours, then drags the rest. */
function wake(seed: number, left: number): Take {
  let path: number[] = [];
  return {
    open: { seed, settings: { level: 'easy' }, w: 480, h: 720, dpr: 2.4, speed: 'normal', css: '.chalk{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state, k = st.hours - left;
      path = st.solution.slice(k - 1);
      return { replay: [{ seat: 0, move: ['step', [[0, st.solution.slice(0, k)]]] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.around(['.cw-clock', '.z-cells'], 10);
    },
    async play(c) {
      await c.rec(0.2);
      const pts = await Promise.all(path.map((i) => c.mid(c.loc(`[data-cell="${i}"]`))));
      await drag(c, pts, 0.45 * left, { hold: 0.1, end: 0.1 });
      await c.rec(3.2 - 0.45 * left);
      if (!(await c.over())) throw new Error('the wake is not finished');
    },
  };
}

export default video({
  hook: 'Trace the thief back through the night',
  caption: 'Work out the one route a thief took past the harbor lanterns. A new night to solve every day.',
  takes: { a: wake(2, 3), b: wake(21, 2) },
  parts: [
    { take: 'a', say: 'Which way back to the edge?', cap: 'Past the barge robbed at hour 1' },
    { take: 'b', head: 'The next square is in the light', say: 'How did the thief get past?', cap: 'The lantern moves and the light clears' },
  ],
  find: {
    async forks(s) {
      for (let seed = 1; seed <= 80; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        for (const left of [2, 3, 4]) {
          const k = st.hours - left, w = { ...st, steps: st.solution.slice(0, k) }, next = st.solution[k];
          const alts = W.NEAR[W.headOf(w)].filter((i) => i !== next && !W.problem(w, i));
          if (alts.length) console.log(seed, left, W.lit(st.loops, next, left) ? 'lit now' : '', alts.map((i) => W.unfit(st, i, left - 1) || 'open').join(' | '));
        }
      }
    },
  },
});

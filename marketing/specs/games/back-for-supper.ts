import { video, type Take } from 'kit';
import * as W from 'repo/games/back-for-supper/walk';
import * as L from 'repo/games/back-for-supper/land';

/** Walks all but the last `left` stops of the best walk, then films those and the way home. */
function walk(seed: number, left: number): Take {
  let rest: number[] = [];
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 700, dpr: 2.4, speed: 'normal', css: '.supper{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const { best } = (await s.start(o)).state;
      rest = best.slice(-left);
      return { replay: [{ seat: 0, move: ['step', [[0, best.slice(0, -left)]]] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.around(['.z-stats', '.s-ground'], 10);
    },
    async play(c) {
      await c.rec(0.2);
      for (const stop of rest) {
        await c.click(c.loc('.s-flag').nth(stop - 1));
        await c.rec(left > 1 ? 0.9 : 1.2);
      }
      await c.move(['finish']);
      await c.rec(left > 1 ? 1.8 : 2);
      if (!(await c.over())) throw new Error('the walk did not end');
    },
  };
}

export default video({
  hook: 'One more flag before you head home',
  caption: 'Plan a walk past the best flags and save enough daylight to get home. A new map comes out every day.',
  takes: { a: walk(273, 1), b: walk(207, 2) },
  parts: [
    { take: 'a', say: 'Which flag is worth the walk?', cap: 'Cross the bridge for 4 points' },
    { take: 'b', head: '29 minutes of daylight left', say: 'Which way scores the most?', cap: 'Two small flags add up to 4 points' },
  ],
  find: {
    // Endings where one flag, or a pair of small ones, is the clear best choice.
    async endings(s) {
      for (let seed = 1; seed <= 300; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        const b: number[] = st.best, g = L.groundOf(st.land);
        const pre = b.slice(0, -1), last = b.at(-1)!, w = W.walk(st, pre), o = W.open(st, pre);
        const trip = (x: number) => W.between(st, w.at, x) + W.between(st, x, 0);
        const others = o.filter((x) => x !== last);
        const far = [1, 2, 3, 4, 5, 6, 7, 8].filter((x) => !pre.includes(x) && !o.includes(x) && st.worth[x] > st.worth[last]);
        const show = (x: number) => `${st.worth[x]}pts/${trip(x)}min`;
        if (pre.length >= 2 && others.length && others.length <= 2 && far.length && others.every((x) => st.worth[x] < st.worth[last] && !W.open(st, [...pre, x]).length))
          console.log('one', seed, `${w.left}min left`, 'take', show(last), 'over', others.map(show).join(' '), 'too far', far.map(show).join(' '), L.across(g, st.stops[w.at], st.stops[last]) ? 'bridge' : '');
        const pre2 = b.slice(0, -2), [x, y] = b.slice(-2), w2 = W.walk(st, pre2), o2 = W.open(st, pre2);
        const big = o2.filter((k) => !b.includes(k) && st.worth[k] > st.worth[x] && st.worth[k] < st.worth[x] + st.worth[y] && !W.open(st, [...pre2, k]).length);
        if (pre2.length && big.length && o2.length <= 4)
          console.log('two', seed, `${st.worth[x]}+${st.worth[y]}`, 'over', big.map((k) => st.worth[k]).join(' '), 'open', o2.length, L.across(g, st.stops[w2.at], st.stops[x]) ? 'bridge' : '');
      }
    },
  },
});

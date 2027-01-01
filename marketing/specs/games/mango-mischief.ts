import { video, type Take } from 'kit';
import { best, front, snatch, tally } from 'repo/games/mango-mischief/stall';

/** Plays the first `k` picks of the best line, then takes the rest on screen. */
function stall(seed: number, k: number): Take {
  let rest: number[] = [], all: number[] = [];
  return {
    open: { seed, w: 480, h: 700, dpr: 2.6, speed: 'normal', css: '.mango{justify-content:flex-start!important}' },
    async prepare(s, o) {
      all = (await s.start(o)).state.best;
      rest = all.slice(k);
      return { replay: all.slice(0, k).map((i) => ({ seat: 0, move: ['take', i] })) };
    },
    async setup(c) {
      await c.skip(800);
      await c.around(['.z-stats', '.m-stall'], 10);
    },
    async play(c) {
      await c.rec(0.2);
      let t = 0.2;
      for (const [n, i] of rest.entries()) {
        const cell = c.loc(`[data-cell="${i}"]`);
        const look = n ? 0.2 : 0.7, after = n ? 0.3 : 0.5;
        await c.click(cell);
        await c.rec(look);
        await c.click(cell);
        await c.rec(after);
        t += look + after;
      }
      await c.rec(Math.max(0.8, 3.4 - t));
      if ((await c.state()).picks.join() !== all.join()) throw new Error('a pick missed');
    },
  };
}

export default video({
  hook: 'A monkey grabs the best mango by yours',
  caption: 'Pick mangoes from the front of the stall and try to bring home more than the monkey. A new stall every day.',
  takes: { a: stall(222, 7), b: stall(399, 6) },
  parts: [
    { take: 'a', say: 'Which mango do you pick first?', cap: 'The 9 stands alone, so the 14 is yours' },
    { take: 'b', head: 'The monkey is ten points ahead', say: 'Which pick wins it for you?', cap: 'Take the 7 and split up the 6 and 13' },
  ],
  find: {
    // Late positions where the first pick decides who wins.
    async decisive(s, most = '400') {
      for (let seed = 1; seed <= +most; seed++) {
        const st = (await s.start({ seed })).state;
        for (let k = 5; k < st.best.length; k++) {
          const t = tally(st.stall, st.best.slice(0, k));
          const opts = front(t.left).filter((i) => i >= 0).map((i) => {
            const l = t.left.slice(), j = snatch(l, i);
            l[i] = 0;
            if (j >= 0) l[j] = 0;
            return { v: st.stall[i], end: t.score + t.left[i] + best(l).score };
          }).sort((x, y) => y.end - x.end);
          if (opts.length > 1 && opts[0].end > 68 && opts[1].end < 68) console.log(seed, k, `${t.score}-${t.lost}`, opts.map((o) => `${o.v}->${o.end}`).join(' '));
        }
      }
    },
  },
});

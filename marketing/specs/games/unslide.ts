import { video, type Take, drag } from 'kit';
import * as U from 'repo/games/unslide/ice';

/** Rewinds all but the last `left` stones, then drags those back. */
function pond(seed: number, level: string, left: number): Take {
  let st: any;
  return {
    open: { seed, settings: { level }, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['step', [[0, st.solution.slice(0, -left)]]] }] };
    },
    async setup(c) { await c.skip(500); await c.fit('.z-cells', 10); },
    async play(c) {
      await c.rec(0.25);
      for (const [k, to] of st.solution.slice(-left)) {
        const pts = await Promise.all([st.stops[k], to].map((i) => c.mid(c.loc(`[data-cell="${i}"]`))));
        await drag(c, pts, 0.6, { hold: 0.2, end: 0.15 });
        await c.rec(0.5);
      }
      await c.recUntil(c.over, 1);
      await c.rec(left > 1 ? 1.0 : 1.7);
    },
  };
}

export default video({
  hook: 'Pull each stone back as far as its number',
  caption: 'Every stone slid once across the ice. Rewind the slides to find where they all began.',
  takes: { a: pond(128, 'easy', 2), b: pond(13, 'easy', 2) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Pull the 2 up or to the left?', cap: 'Left, to clear four squares for the 4' },
    { take: 'b', from: 0, to: 'end', head: 'Stones slid until something stopped them', say: 'Which blue stone slid last?', cap: 'The 2, since the 3 below stopped it' },
  ],
  find: {
    // A last stone with two ways back, and last pairs that must go in one order.
    async ends(s, level = 'easy') {
      for (let seed = 1; seed <= 150; seed++) {
        const st = (await s.start({ seed, settings: { level } })).state;
        const g = U.shapeOf(st.size);
        const dir = ([k, to]: U.Pull) => {
          const d = Math.sign(g.row(to) - g.row(st.stops[k])), e = Math.sign(g.col(to) - g.col(st.stops[k]));
          return `${st.far[k]}${d < 0 ? 'U' : d > 0 ? 'D' : e < 0 ? 'L' : 'R'}`;
        };
        const one = { ...st, steps: st.solution.slice(0, -1) }, last = st.solution.at(-1);
        const o1 = U.options(one);
        if (o1.length > 1 && st.far[last[0]] >= 2) console.log('one', seed, dir(last), 'of', o1.map(dir).join(','));
        const two = { ...st, steps: st.solution.slice(0, -2) }, [x, y] = st.solution.slice(-2);
        const o2 = U.options(two);
        const waiting = !o2.some((p) => p[0] === y[0]);
        // The first stone was stopped by the second.
        const wall = g.step(st.stops[x[0]], [Math.sign(g.row(st.stops[x[0]]) - g.row(x[1])), Math.sign(g.col(st.stops[x[0]]) - g.col(x[1]))]);
        if (st.far[x[0]] >= 2 && st.far[y[0]] >= 2 && (waiting || wall === st.stops[y[0]])) console.log('two', seed, dir(x), dir(y), waiting ? 'waits' : '', wall === st.stops[y[0]] ? 'bumped' : '', 'opts', o2.length, 'marks', U.bare(two).length);
      }
    },
  },
});

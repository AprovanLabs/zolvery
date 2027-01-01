import { video, type Take } from 'kit';
import * as H from 'repo/games/blunt-shears/hedge';

/** Walks up to the one hedge worth cutting, then snips through and walks out. */
function maze(seed: number): Take {
  let rest: number[] = [];
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 720, dpr: 2.4, speed: 'normal', css: '.shears{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state, m = H.boardOf(st), path = [st.start, ...st.solution];
      const k = st.solution.findIndex((c: number, i: number) => m.walled(path[i], c));
      rest = st.solution.slice(k);
      return { replay: [{ seat: 0, move: ['step', [[0, st.solution.slice(0, k)]]] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      const cell = (i: number) => c.loc(`[data-cell="${i}"]`);
      await c.rec(0.2);
      await c.click(cell(rest[0]));
      await c.rec(0.7);
      await c.click(cell(rest.at(-1)!));
      await c.rec(2.5);
      if (!(await c.over())) throw new Error('still in the maze');
    },
  };
}

export default video({
  hook: 'You can cut through just one hedge',
  caption: 'Find the shortest way out of a hedge maze. On easy mazes your old shears have one snip left.',
  takes: { a: maze(7), b: maze(23) },
  parts: [
    { take: 'a', say: 'Which hedge do you snip?', cap: 'That gap saves 22 steps' },
    { take: 'b', head: 'Find the quickest way to the gate', say: 'Where does your one snip go?', cap: 'Snip here and walk out in six steps' },
  ],
  find: {
    async snips(s) {
      for (let seed = 1; seed <= 60; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state, m = H.boardOf(st), p = [st.start, ...st.solution];
        const k = st.solution.findIndex((c: number, i: number) => m.walled(p[i], c));
        const here = p[k], rest = st.solution.length - k;
        const opts = m.grid.neighbors(here).filter((i: number) => m.walled(here, i) && !p.slice(0, k).includes(i));
        const via = opts.map((o: number) => 1 + (H.shortest(m, o, st.exit, 0)?.length ?? 0));
        if (opts.length >= 2 && rest >= 3 && rest <= 7 && k >= 2) console.log(seed, 'walked', k, 'left', rest, 'on foot', H.shortest(m, here, st.exit, 0)?.length, 'each snip', via.join(' '));
      }
    },
  },
});

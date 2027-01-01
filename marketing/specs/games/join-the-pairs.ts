import { video, drag, type Take } from 'kit';
import { endAt, shapeOf } from 'repo/games/join-the-pairs/paths';

/** Joins every pair but those listed, then draws them. */
function board(seed: number, left: number[]): Take {
  let paths: number[][] = [];
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 700, dpr: 2.4, speed: 'normal', css: '.join-pairs{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state, sol: number[][] = st.solution;
      const of = (p: number[]) => endAt(st.map, p[0]);
      paths = left.map((k) => sol.find((p) => of(p) === k)!);
      return { replay: [{ seat: 0, move: ['step', [[0, sol.filter((p) => !left.includes(of(p)))]]] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.2);
      const all = paths.reduce((n, p) => n + p.length, 0);
      for (const p of paths) {
        const pts = await Promise.all(p.map((i) => c.mid(c.loc(`[data-cell="${i}"]`))));
        c.cue('slideLong', 0.5);
        await drag(c, pts, (1.8 * p.length) / all, { hold: 0.05, end: 0.05 });
        await c.rec(0.15);
      }
      await c.rec(1.2);
      if (!(await c.over())) throw new Error('the board is not full');
    },
  };
}

export default video({
  hook: 'Join the matching numbers',
  caption: 'Draw a path between each pair of numbers so that every square on the board is filled. New boards daily.',
  takes: { a: board(27, [2, 3]), b: board(6, [1]) },
  parts: [
    { take: 'a', say: 'How do both pairs connect?', cap: 'The 2s loop around the outside' },
    { take: 'b', head: 'Every square has to be filled', say: 'Which way should this path go?', cap: 'Take the long way round' },
  ],
  find: {
    // Paths much longer than the direct way between their ends.
    async detours(s) {
      for (let seed = 1; seed <= 60; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state, g = shapeOf(st.map);
        for (const p of st.solution as number[][]) {
          const a = p[0], b = p.at(-1)!, direct = Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b)) + 1;
          if (p.length - direct >= 4 && p.length <= 10) console.log(seed, 'pair', endAt(st.map, a), 'length', p.length, 'direct', direct);
        }
      }
    },
  },
});

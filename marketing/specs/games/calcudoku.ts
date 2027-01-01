import { video, type Take } from 'kit';
import { clue, made } from 'repo/games/calcudoku/cages';

/** Leaves four cells that could swap without repeating in a line, so only the groups decide. */
function grid(seed: number, left: number[]): Take {
  let sol: number[] = [];
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 700, dpr: 2.4, speed: 'normal', css: '.calcudoku{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      sol = st.solution;
      const fills = sol.flatMap((v, i) => (st.cells[i] || left.includes(i) ? [] : [[i, v]]));
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.2);
      for (const i of left) {
        await c.click(c.loc(`[data-cell="${i}"]`));
        await c.rec(0.15);
        await c.key(String(sol[i]));
        await c.rec(0.3);
      }
      await c.rec(1.4);
      if (!(await c.over())) throw new Error('the grid is not solved');
    },
  };
}

export default video({
  hook: 'Each outlined group has a target',
  caption: 'Use each number once per row and column while every group reaches its target. A new grid comes daily.',
  takes: { a: grid(9, [9, 10, 5, 6]), b: grid(4, [13, 14, 5, 6]) },
  parts: [
    { take: 'a', say: 'Where do the 2s and 3s go?', cap: '4 times 3 makes 12' },
    { take: 'b', head: 'These two numbers could trade places', say: 'Which way round do they fit?', cap: '4 divided by 1 makes 4' },
  ],
  find: {
    // Four cells in a rectangle that swap cleanly in every line but break a group of two.
    async swaps(s) {
      for (let seed = 1; seed <= 40; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state, n = st.size, sol: number[] = st.solution;
        for (let a = 0; a < n * n; a++) for (let b = a + 1; b < n * n && Math.floor(b / n) === Math.floor(a / n); b++) for (let d = n; a + d < n * n; d += n) {
          const q = [a, b, a + d, b + d];
          if (sol[a] !== sol[b + d] || sol[b] !== sol[a + d] || q.some((i) => st.cells[i])) continue;
          const sw = sol.map((v, i) => (q.includes(i) ? (v === sol[a] ? sol[b] : sol[a]) : v));
          const bad = st.cages.filter((g: any) => g.cells.length === 2 && made(g.op, g.cells.map((i: number) => sw[i])) !== g.target);
          if (bad.length) console.log(seed, q.join(','), bad.map((g: any) => `${clue(g)}=${g.cells.map((i: number) => sol[i])}@${g.cells}`).join(' '));
        }
      }
    },
  },
});

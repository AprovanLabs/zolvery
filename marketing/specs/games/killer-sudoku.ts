import { video, type Take } from 'kit';

/** Fills the grid except a few cells, crops in so the totals read, then types those in. */
function grid(seed: number, left: number[], view: [number, number]): Take {
  let sol: number[] = [];
  const [from, to] = view, row = (i: number) => Math.floor(i / 6);
  const outside = Array.from({ length: 36 }, (_, i) => i).filter((i) => row(i) < row(from) || row(i) > row(to) || i % 6 < from % 6 || i % 6 > to % 6);
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 720, dpr: 3, speed: 'normal', css: `.killer-sudoku{justify-content:flex-start!important}${outside.map((i) => `[data-cell="${i}"]`).join(',')}{visibility:hidden!important}` },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      sol = st.solution;
      const fills = sol.flatMap((v, i) => (!v || st.cells[i] || left.includes(i) ? [] : [[i, v]]));
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) {
      await c.skip(800);
      await c.around(view.map((i) => c.loc(`[data-cell="${i}"]`)), 6);
    },
    async play(c) {
      const gap = left.length > 2 ? 0.3 : 0.6;
      await c.rec(0.2);
      for (const i of left) {
        await c.click(c.loc(`[data-cell="${i}"]`));
        await c.rec(0.15);
        await c.key(String(sol[i]));
        await c.rec(gap);
      }
      await c.rec(3.3 - left.length * (gap + 0.15));
      if (!(await c.over())) throw new Error('the grid is not solved');
    },
  };
}

export default video({
  hook: 'Each dashed group adds up to its total',
  caption: 'A six by six sudoku where the numbers in each dashed group have to reach its total.',
  // Each view follows the edges of whole groups, and cells outside it are hidden.
  takes: { a: grid(1, [12, 13], [6, 21]), b: grid(57, [13, 14, 1, 2], [0, 14]) },
  parts: [
    { take: 'a', say: 'What goes in the last two cells?', cap: '6 plus 1 makes 7, and 2 plus 3 makes 5' },
    { take: 'b', head: 'Fill these four cells with 1s and 4s', say: 'Which way do the sums work out?', cap: 'The 3 needs a 1 beside it to make 4' },
  ],
  find: {
    // Four cells that could swap in every row, column, and box, so only the sums decide.
    async swaps(s) {
      for (let seed = 1; seed <= 100; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state, sol: number[] = st.solution;
        const sum = (g: any, x: number[]) => g.cells.reduce((t: number, i: number) => t + x[i], 0);
        for (let a = 0; a < 36; a++) for (let b = a + 1; b < 36 && Math.floor(a / 3) === Math.floor(b / 3); b++) for (let d = 12; a + d < 36; d += 12) {
          const q = [a, b, a + d, b + d];
          if (sol[a] !== sol[b + d] || sol[b] !== sol[a + d] || q.some((i) => st.cells[i])) continue;
          const sw = sol.map((v, i) => (q.includes(i) ? (v === sol[a] ? sol[b] : sol[a]) : v));
          const bad = st.cages.filter((g: any) => g.cells.length === 2 && sum(g, sw) !== g.total);
          if (bad.length) console.log(seed, q.join(','), bad.map((g: any) => `${g.total}=${g.cells.map((i: number) => sol[i]).join('+')}@${g.cells}`).join(' '));
        }
      }
    },
  },
});

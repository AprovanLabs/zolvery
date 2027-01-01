import { video, type Take } from 'kit';
import { clue } from 'repo/games/calcudoku/cages';

/** Fills the grid except one group of two, then types those in. */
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
        await c.rec(0.6);
      }
      await c.rec(1.8);
      if (!(await c.over())) throw new Error('the grid is not solved');
    },
  };
}

export default video({
  hook: 'These multiply to 12, with no column repeats',
  caption: 'Fill the grid without repeating a number in any row or column, while each outlined group hits its target.',
  takes: { a: grid(9, [8, 9]), b: grid(3, [6, 7]) },
  parts: [
    { take: 'a', say: 'Where do the 3 and 4 go?', cap: 'The left column has a 3, so put 4 there' },
    { take: 'b', head: 'One divided by the other makes 4', say: 'Which way round do 1 and 4 go?', cap: 'The 4 below rules out a 4 on the left' },
  ],
  find: {
    // Groups of two where a number in a crossing line decides the order.
    async pairs(s) {
      for (let seed = 1; seed <= 40; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state, n = st.size, sol: number[] = st.solution;
        for (const g of st.cages) {
          if (g.cells.length !== 2) continue;
          const [a, b] = g.cells, flat = Math.floor(a / n) === Math.floor(b / n);
          const cross = sol.filter((_, j) => j !== a && (flat ? j % n === a % n : Math.floor(j / n) === Math.floor(a / n)));
          if (cross.includes(sol[b])) console.log(seed, clue(g), `${a},${b}`, `${sol[a]},${sol[b]}`);
        }
      }
    },
  },
});

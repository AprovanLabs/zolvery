import { video, type Take } from 'kit';
import { sets } from 'repo/games/kakuro/runs';

/** Fills the grid except a few cells, then types those in. */
function grid(seed: number, left: number[]): Take {
  let sol: number[] = [];
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 720, dpr: 2.4, speed: 'normal', css: '.kakuro{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      sol = st.solution;
      const fills = sol.flatMap((v, i) => (!v || st.cells[i] || left.includes(i) ? [] : [[i, v]]));
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) {
      await c.skip(800);
      // Start with the cursor on the cell the prompt asks about.
      await c.click(c.loc(`[data-cell="${left[0]}"]`), { mark: false });
      await c.skip(400);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      const gap = 0.6;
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
  hook: 'Fill the white squares to match each sum',
  caption: 'A crossword made of sums. Fill each run with different digits that add up to its clue.',
  takes: { a: grid(3, [21, 22]), b: grid(31, [6, 11]) },
  parts: [
    { take: 'a', say: 'Which two digits make 17?', cap: 'Only 8 and 9 add up to 17' },
    { take: 'b', head: 'The lit cell has to fit 3 down and 10 across', say: 'Which digit goes there?', cap: '3 down is 1 and 2, and 1 plus 9 makes 10' },
  ],
  find: {
    // Runs of two across that only one pair of digits can make.
    async pairs(s) {
      for (let seed = 1; seed <= 40; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        for (const r of st.runs) if (!r.down && r.cells.length === 2 && sets(2, r.sum).length === 1) console.log(seed, r.cells.join(','), r.sum, '=', r.cells.map((i: number) => st.solution[i]).join('+'));
      }
    },
  },
});

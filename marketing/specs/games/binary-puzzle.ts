import { video, type Take } from 'kit';
import { lines } from 'repo/games/binary-puzzle/binary';

/** Fills the grid except two neighboring cells, then fills those. */
function grid(seed: number, left: number[]): Take {
  let sol: number[] = [];
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 640, dpr: 2.4, speed: 'normal' },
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
        const cell = c.loc(`[data-cell="${i}"]`);
        if (sol[i] === 2) {
          // A right click places a square at once, without flashing a wrong circle.
          const p = await c.mid(cell);
          c.tap(p.x, p.y);
          await c.page.mouse.click(p.x, p.y, { button: 'right' });
          await c.page.mouse.move(1, 1);
          await c.settle();
        } else await c.click(cell);
        await c.rec(0.7);
      }
      await c.rec(1.8);
      if (!(await c.over())) throw new Error('the grid is not solved');
    },
  };
}

export default video({
  hook: 'Never three of a kind in a row',
  caption: 'Fill each row and column with equal circles and squares, and never put three alike in a row.',
  takes: { a: grid(39, [9, 8]), b: grid(2, [9, 8]) },
  parts: [
    { take: 'a', say: 'Which shape goes where?', cap: 'A square next, then a circle' },
    { take: 'b', head: 'This time, check the columns', say: 'Look down each column', cap: 'Two circles below means a square here' },
  ],
  find: {
    // Pairs of empty cells in a row where swapping them breaks exactly one rule.
    async pairs(s) {
      for (let seed = 1; seed <= 60; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state, L = lines(6), sol: number[] = st.solution;
        for (let r = 1; r < 5; r++) for (let k = 1; k < 4; k++) {
          const a = L[r][k], b = L[r][k + 1];
          if (sol[a] === sol[b] || st.given[a] || st.given[b]) continue;
          const sw = sol.slice(); [sw[a], sw[b]] = [sol[b], sol[a]];
          const of = (g: number[], l: number[]) => l.map((i) => g[i]).join('');
          const three = (l: number[]) => /111|222/.test(of(sw, l));
          const row = three(L[r]), col = three(L[k + 6]) || three(L[k + 7]);
          const twin = L.slice(0, 6).some((l, j) => j !== r && of(sw, l) === of(sw, L[r]));
          const why = row && !col ? 'row' : col && !row ? 'column' : twin && !row && !col ? 'twin' : '';
          if (why) console.log(why, seed, a, b, 'row', of(sol, L[r]), 'cols', of(sol, L[k + 6]), of(sol, L[k + 7]));
        }
      }
    },
  },
});

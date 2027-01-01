import { video, type Take } from 'kit';
import * as S from 'repo/games/sudoku/sudoku';

/** Fills every cell but those in `left`, then fills those in order. `fresh` starts mid-puzzle. */
function grid(seed: number, left: number[], fresh = false): Take {
  let sol: string;
  return {
    open: { seed, settings: { level: 'medium' }, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      sol = st.solution;
      const edits = S.shape.cells.filter((i) => st.given[i] === '0' && !left.includes(i) && (!fresh || (S.boxOf(i) !== S.boxOf(left[0]) && i % 3 === 0 && sol[i] !== sol[left[0]]))).map((i) => [i, S.digit(sol, i), 0]);
      // The cursor starts on the first open cell. Hide it there so only the asked-about cell is marked.
      const idle = `.z-cell[data-cell="${st.given.indexOf('0')}"][data-cursor]`;
      const css = fresh ? `${idle} { outline: none; background: var(--z-paper) } .z-cells:has(${idle}) .z-cell[data-tone="soft"] { background: var(--z-paper) }` : '';
      return { css, replay: [{ seat: 0, move: ['fill', edits] }] };
    },
    async setup(c) {
      if (!fresh) await c.click(c.loc(`[data-cell="${left[0]}"]`), { mark: false });
      await c.skip(500);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.3);
      for (const i of left) {
        await c.click(c.loc(`[data-cell="${i}"]`));
        await c.rec(fresh ? 0.5 : 0.25);
        await c.key(sol[i]);
        await c.rec(0.5);
      }
      if (!fresh) await c.recUntil(c.over, 1);
      await c.rec(fresh ? 2.2 : 1.4);
    },
  };
}

export default video({
  hook: 'No number repeats in a row, column, or box',
  caption: 'Fill the grid so every row, column, and box holds 1 to 9 once, and see how fast you can finish.',
  takes: { a: grid(24, [41], true), b: grid(1, [21, 19]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: "Where's the 4 in the middle box?", cap: 'Other 4s block every cell but this one' },
    { take: 'b', from: 0, to: 'end', head: 'This row is missing a 4 and a 9', say: 'Which goes in the marked cell?', cap: 'A 9, since that column already has a 4' },
  ],
  find: {
    // Two gaps in one row and different boxes, settled by a number in the same column.
    async pairs(s) {
      for (let seed = 1; seed <= 10; seed++) {
        const { given, solution } = (await s.start({ seed, settings: { level: 'medium' } })).state;
        for (const a of S.shape.cells) for (const b of S.shape.cells) {
          if (a === b || given[a] !== '0' || given[b] !== '0' || S.shape.row(a) !== S.shape.row(b) || S.boxOf(a) === S.boxOf(b)) continue;
          if (S.shape.row(a) < 2 || S.shape.row(a) > 6) continue;
          const blocker = S.shape.cells.find((k) => S.shape.col(k) === S.shape.col(a) && solution[k] === solution[b] && Math.abs(S.shape.row(k) - S.shape.row(a)) <= 3 && given[k] !== '0');
          if (blocker === undefined) continue;
          console.log(seed, `[${a}, ${b}]`, solution[a], solution[b], 'blocker', blocker);
          break;
        }
      }
    },
    // A digit with one place left in the middle box, though that cell could hold others.
    async hidden(s) {
      for (let seed = 1; seed <= 60; seed++) {
        const { given, solution } = (await s.start({ seed, settings: { level: 'medium' } })).state;
        const box = S.shape.cells.filter((i) => S.boxOf(i) === 4 && given[i] === '0');
        if (box.length < 4) continue;
        const fits = (i: number, d: string) => !S.shape.cells.some((k) => S.peers(i, k) && given[k] === d);
        for (const a of box) {
          const d = solution[a];
          if (box.filter((k) => fits(k, d)).length !== 1) continue;
          const cands = [...'123456789'].filter((x) => fits(a, x)).length;
          if (cands < 2) continue;
          const others = S.shape.cells.filter((k) => given[k] === d).length;
          if (others >= 4) console.log(seed, a, 'digit', d, 'cands', cands, 'shown', others, 'open', box.length);
        }
      }
    },
  },
});

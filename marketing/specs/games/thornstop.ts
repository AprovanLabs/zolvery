import { video, type Take } from 'kit';
import * as G from 'repo/games/thornstop/garden';

/** Lays the first `k` stones of a strong defense, then taps `at`, framed on the `n` by `n` squares from `row` and `col`. */
function garden(seed: number, k: number, at: number, row: number, col: number, n = 7): Take {
  return {
    // The last stone laid is marked yellow, which would point at a square nobody is asked about.
    open: { seed, settings: { level: 'easy' }, w: 460, h: 800, room: 500, dpr: 3.2, speed: 'normal', css: `.ts-last:not([data-cell="${at}"]) .ts-stone .top{fill:var(--z-paper)}.ts-last:not([data-cell="${at}"]) .ts-stone .seam{stroke:var(--z-faint)}` },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['pave', st.best.slice(0, k)] }] };
    },
    async setup(c) {
      await c.skip(600);
      await c.around([row * 9 + col, (row + n - 1) * 9 + col + n - 1].map((i) => `[data-cell="${i}"]`), 0);
    },
    async play(c) {
      await c.rec(0.3);
      await c.click(c.loc(`[data-cell="${at}"]`));
      await c.rec(3.0);
    },
  };
}

export default video({
  hook: 'Brambles spread across and up or down',
  caption: 'Brambles spread every turn. Lay one paving stone at a time to keep them off your flower beds.',
  takes: { a: garden(121, 2, 48, 3, 2), b: garden(13, 3, 39, 3, 0) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Where does one stone save flowers?', cap: 'In the only gap leading to two flowers' },
    { take: 'b', from: 0, to: 'end', head: "Brambles can't cross ponds or stones", say: 'Which square guards three flowers?', cap: 'Close the one gap in front of them' },
  ],
  find: {
    // Stones that save flower beds no other single stone saves.
    async stones(s) {
      const beds = (g: G.Garden) => G.g.cells.filter((i) => g.cells[i] === G.BED && (g.when[i] < 0 || !g.reach.length)).length;
      for (let seed = 1; seed <= 80; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        let now = G.begin(st.cells);
        st.best.forEach((i: number, k: number) => {
          const after = G.pave(now, i);
          const gain = beds(after) - beds(now);
          if (k >= 1 && gain >= 1) {
            const rivals = G.choices(now).filter((j) => j !== i && beds(G.pave(now, j)) >= beds(after)).length;
            const seedNear = G.g.neighbors(i).some((j) => G.seeded(now.cells[j]));
            if (!rivals) console.log(seed, 'k', k, 'of', st.best.length, 'beds', gain, 'pts', after.safe - now.safe, 'when', now.when[i], 'opts', G.choices(now).length, after.reach.length ? '' : 'END', seedNear ? 'SEED' : '', 'lost', after.grown.filter((j) => after.cells[j] === G.LOST).length);
          }
          now = after;
        });
      }
    },
  },
});

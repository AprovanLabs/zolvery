import { video, type Take } from 'kit';
import * as G from 'repo/games/thornstop/garden';

/** Lays the first `k` stones of a strong defense, then taps the next `n`. */
function garden(seed: number, k: number, n: number): Take {
  let st: any;
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 800, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['pave', st.best.slice(0, k)] }] };
    },
    async setup(c) { await c.skip(600); await c.around(['.z-stats', '.z-cells'], 8); },
    async play(c) {
      await c.rec(0.3);
      for (const i of st.best.slice(k, k + n)) {
        await c.click(c.loc(`[data-cell="${i}"]`));
        await c.rec(1.0);
      }
      await c.rec(n > 1 ? 1.3 : 2.0);
    },
  };
}

export default video({
  hook: 'This bramble seed is about to sprout',
  caption: 'Brambles spread every turn. Lay one paving stone at a time to keep them off your flower beds.',
  takes: { a: garden(37, 4, 1), b: garden(6, 6, 1) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Where should the next stone go?', cap: 'Beside the seed, closing off the gap' },
    { take: 'b', from: 0, to: 'end', head: 'One stone can save seven flower beds', say: 'Where do you lay it?', cap: 'In the last gap above the pond' },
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

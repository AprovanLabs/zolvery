import { video, type Take } from 'kit';
import * as R from 'repo/games/roomy-camp/camp';

/** Pitches every tent but those in `left`, then pitches those. */
function camp(seed: number, left: number[]): Take {
  return {
    // Automatic crosses would give the answer away.
    open: { seed, settings: { level: 'easy' }, auto: false, w: 460, h: 760, room: 500, dpr: 2.4, speed: 'normal' },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      const fills = R.tentsOf(st.solution).filter((i) => !left.includes(i)).map((i) => [i, R.TENT]);
      return { replay: [{ seat: 0, move: ['fill', fills] }] };
    },
    async setup(c) { await c.skip(500); await c.fit('.z-clues', 10); },
    async play(c) {
      await c.rec(0.3);
      for (const i of left) {
        // A right click pitches a tent at once.
        const p = await c.mid(c.loc(`[data-cell="${i}"]`));
        c.tap(p.x, p.y);
        await c.page.mouse.click(p.x, p.y, { button: 'right' });
        await c.page.mouse.move(1, 1);
        await c.settle();
        await c.rec(0.8);
      }
      await c.recUntil(c.over, 1);
      await c.rec(left.length > 1 ? 1.3 : 2.0);
    },
  };
}

export default video({
  hook: 'One tree still needs a tent',
  caption: 'Pitch one tent beside every tree. Tents never touch, and the numbers count the tents in each line.',
  takes: { a: camp(1, [16]), b: camp(4, [12, 26]) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Each tree gets one tent beside it', cap: 'Above the tree, in the row short a tent' },
    { take: 'b', from: 0, to: 'end', head: 'Now find room for two more', say: 'Tents never touch, even at corners', cap: 'Each fills the row and column still open' },
  ],
  find: {
    // Last tents for a tree standing apart, with several open sides.
    async last(s) {
      for (let seed = 1; seed <= 20; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        const g = R.shapeOf(st.size), tents = R.tentsOf(st.solution);
        const side = (t: number, i: number) => (i === t - st.size ? 'above' : i === t + st.size ? 'below' : i < t ? 'left' : 'right');
        const lone = tents.flatMap((i) => {
          const trees = g.side[i].filter((j) => st.trees.includes(j));
          if (trees.length !== 1) return [];
          const t = trees[0], open = g.side[t].filter((j) => !st.trees.includes(j));
          if (open.length < 3 || open.some((j) => j !== i && tents.includes(j))) return [];
          return [{ i, t, open, at: side(t, i) }];
        });
        for (const a of lone) {
          const rest = tents.filter((i) => i !== a.i);
          const touch = a.open.filter((j) => g.around[j].some((k) => rest.includes(k))).length;
          if (touch) console.log('one', seed, a.i, a.at, 'open', a.open.length, 'touching', touch, 'size', st.size);
          for (const b of lone) {
            if (b.i <= a.i) continue;
            const dr = Math.abs(g.row(a.i) - g.row(b.i)), dc = Math.abs(g.col(a.i) - g.col(b.i));
            if (dr && dc && dr <= 3 && dc <= 3) console.log('two', seed, a.i, a.at, b.i, b.at);
          }
        }
      }
    },
  },
});

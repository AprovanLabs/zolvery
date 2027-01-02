import { video, drag, type Take } from 'kit';
import { g, now, readWay, room, unpack, writeBars, writeWay } from 'repo/games/out-the-back-gate/yard';
import { bank, cell, finish, staged } from './shared/jan1-puzzles';

/** Drags each block of the shortest way out, `pace` seconds a slide. */
function yard(content: string, pace: number): Take {
  let st: any;
  return {
    open: staged(content, [], { w: 440 }),
    async setup(c) {
      st = await c.state();
      await c.skip(500);
      await c.around(['.z-block-fence', '.z-block-gate'], 18);
    },
    async play(c) {
      const r = room(st.board);
      let blocks = now(st, st.steps);
      await c.rec(0.2);
      for (const [k, m] of st.solution.entries()) {
        const [i, to] = unpack(m), from = blocks[i].at, aim = to < 0 ? g.col(from) : to;
        const a = await c.mid(cell(c, from)), b = await c.mid(cell(c, aim));
        c.mark('m' + k);
        await drag(c, [a, b], to < 0 ? pace * 1.4 : pace, { hold: 0.05 });
        blocks = r.layout.apply(blocks, [i, to]);
        if (to >= 0) {
          await c.recUntil(async () => (await c.state()).steps.length > k, 1);
          await c.rec(pace / 3);
        }
      }
      await finish(c, 3.2);
    },
  };
}

export default video({
  hook: 'Slide the crates aside to let the cart out',
  caption: 'Every crate slides only along its length. Find the fewest moves that get the cart through the gate.',
  takes: {
    a: yard('....c/bbb.c/d...c/d..../.A.../.Aeee=cobhA!', 0.5),
    b: yard('bbccd/..A.d/..Aff/e..../e..gg/hhh..=ArfkdjcdA!', 0.4),
  },
  parts: [
    { take: 'a', say: 'Which crate moves first?', cap: 'The tall crate is blocking the long one' },
    { take: 'b', head: 'The cart can slide backward too', say: 'What has to move first here?', cap: 'Back up to let the crate beside it pass' },
  ],
  find: {
    // Stored yards whose last few moves begin by backing the cart up.
    back() {
      for (const line of bank('out-the-back-gate')) {
        const [text, way] = line.split('='), r = room(text), steps = readWay(way);
        let at: readonly number[] = r.bars.map((b) => b.at);
        steps.forEach((m, k) => {
          const [i, to] = unpack(m);
          if (!i && to > at[0] && steps.length - k <= 5) console.log(`${writeBars(r.bars.map((b, j) => ({ ...b, at: at[j] })))}=${writeWay(steps.slice(k))}`);
          at = r.track.apply(at, m);
        });
      }
    },
  },
});

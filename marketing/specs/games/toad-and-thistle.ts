import { video, type Take } from 'kit';
import * as G from 'repo/games/toad-and-thistle/garden';
import * as B from 'repo/games/toad-and-thistle/bot';

/** Plays `t` turns, lays the ground of offer `k` on `lay`, then settles its creature on `put`. */
function garden(seed: number, t: number, k: number, lay: number, put: number): Take {
  return {
    // The points printed on each open square would give the answer away.
    open: { seed, w: 420, h: 900, room: 500, dpr: 3, speed: 'normal', css: `.tt-gain{display:none}[data-cell="${lay}"]::before{display:none}.tt-happy{font-size:calc(var(--z-c)*.2)}` },
    async prepare(s, o) {
      const st = (await s.start(o)).state;
      let now = G.replay(st.start, st.deck, []);
      const replay = [];
      for (let i = 0; i < t; i++) {
        const offers = G.offersAt(st.deck, i), m = B.quick(now, offers, i);
        replay.push({ seat: 0, move: ['play', m] });
        now = G.after(now, offers[m[0]], m[1], m[2]);
      }
      return { replay };
    },
    async setup(c) {
      await c.skip(600);
      await c.click(c.loc('.tt-offer').nth(k), { mark: false });
      await c.click(c.loc(`[data-cell="${lay}"]`), { mark: false });
      await c.page.mouse.move(1, 1);
      await c.skip(600);
      await c.fit('.tt-bed', 10);
    },
    async play(c) {
      await c.rec(0.3);
      await c.click(c.loc(`[data-cell="${put}"]`));
      await c.rec(1.0);
      await c.key('Enter');
      await c.rec(2.0);
    },
  };
}

export default video({
  hook: 'Snails want three joined side by side',
  caption: 'Lay out a little garden in 12 turns. Toads want thistle and clover next door, and bees want company in a line.',
  takes: { a: garden(96, 10, 1, 6, 9), b: garden(57, 8, 2, 11, 7) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Where should this snail settle?', cap: 'Just below the pair, joining all three' },
    { take: 'b', from: 0, to: 'end', head: 'Bees want three in one row, gaps allowed', say: 'Which spot makes three bees happy?', cap: 'On the right, in line with the other two' },
  ],
  find: {
    // Creatures with three or four homes to choose from and only one that pays.
    async homes(s) {
      for (let seed = 1; seed <= 200; seed++) {
        const st = (await s.start({ seed })).state;
        let now = G.replay(st.start, st.deck, []);
        for (let t = 0; t < 11; t++) {
          const offers = G.offersAt(st.deck, t);
          if (t >= 8) offers.forEach((p, k) => {
            const c = G.creatureOf(p), lay = G.g.cells.find((i) => now.ground[i] < 0)!;
            const laid = G.after(now, p, lay, G.NONE), base = G.tally(laid).total;
            const hs = G.homes(laid, c).map((i) => ({ i, v: G.tally(G.after(now, p, lay, i)).total - base })).sort((a, b) => b.v - a.v);
            if (hs.length < 3 || hs.length > 4 || hs[0].v < 15 || hs[1].v) return;
            console.log(G.CREATURES[c], `garden(${seed}, ${t}, ${k}, ${lay}, ${hs[0].i})`, '+', hs[0].v);
          });
          const m = B.quick(now, offers, t);
          now = G.after(now, offers[m[0]], m[1], m[2]);
        }
      }
    },
  },
});

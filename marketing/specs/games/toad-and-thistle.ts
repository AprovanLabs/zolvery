import { video, type Take } from 'kit';
import * as G from 'repo/games/toad-and-thistle/garden';
import * as B from 'repo/games/toad-and-thistle/bot';

/** The turns played before the last, and every last turn with its score. */
function ending(st: any) {
  const pre: G.Turn[] = [];
  let now = G.replay(st.start, st.deck, []);
  for (let t = 0; t < 11; t++) {
    const offers = G.offersAt(st.deck, t), m = B.quick(now, offers, t);
    pre.push(m);
    now = G.after(now, offers[m[0]], m[1], m[2]);
  }
  const offers = G.offersAt(st.deck, 11);
  const all = B.turns(now, offers).map((m) => {
    const next = G.after(now, offers[m[0]], m[1], m[2]);
    return { m, pair: offers[m[0]], next, t: G.tally(next) };
  }).sort((a, b) => b.t.total - a.t.total);
  return { pre, now, offers, all };
}

/** Plays up to the last turn, then picks the best pair on offer. */
function garden(seed: number): Take {
  let e: ReturnType<typeof ending>;
  return {
    open: { seed, w: 420, h: 900, room: 500, dpr: 2.6, speed: 'normal' },
    async prepare(s, o) {
      e = ending((await s.start(o)).state);
      return { replay: e.pre.map((m) => ({ seat: 0, move: ['play', m] })) };
    },
    async setup(c) { await c.skip(600); await c.around(['.z-stats', '.tt-offers'], 10); },
    async play(c) {
      const { m, pair } = e.all[0];
      await c.rec(0.3);
      await c.click(c.loc('.tt-offer').nth(m[0]));
      if (G.homes(G.after(e.now, pair, m[1], G.NONE), G.creatureOf(pair)).length > 1) {
        await c.rec(0.7);
        await c.click(c.loc(`[data-cell="${m[2]}"]`));
        await c.rec(2.3);
      } else await c.rec(3.0);
    },
  };
}

export default video({
  hook: 'Snails are happiest three together',
  caption: 'Lay out a little garden in 12 turns. Toads want thistle and clover next door, and bees want company in a line.',
  takes: { a: garden(171), b: garden(61) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Which pair fills the last square?', cap: 'The snail joins the two below for 15' },
    { take: 'b', from: 0, to: 'end', head: 'Bees want three in a row or column', say: 'Which pair reaches the target?', cap: 'A third bee down the left side' },
  ],
  find: {
    // Last turns where one pair clearly beats the others by making creatures happy.
    async last(s) {
      for (let seed = 1; seed <= 200; seed++) {
        const st = (await s.start({ seed })).state;
        const { now, all } = ending(st);
        const best = all[0], other = all.find((x) => x.m[0] !== best.m[0]);
        if (!other || best.t.total - other.t.total < 8 || best.t.total < st.par) continue;
        const was = G.tally(now);
        const gain = best.t.life.map((v, k) => (v - was.life[k]) / 5);
        const c = G.creatureOf(best.pair);
        if (gain[c] < 1 || gain.some((v, k) => k !== c && v)) continue;
        const homes = G.homes(G.after(now, best.pair, best.m[1], G.NONE), c).length;
        console.log(seed, G.GROUNDS[G.groundOf(best.pair)], G.CREATURES[c], 'happy', gain[c], '+', best.t.total - was.total, 'margin', best.t.total - other.t.total, 'homes', homes, 'from', was.total, 'par', st.par, 'other', other.t.total);
      }
    },
  },
});

import { video, type Take } from 'kit';
import { GOODS, possible, RIVALS, tellText } from 'repo/games/going-cheap/sale';

/** Skips to a lot where the clue leaves two close prices, then buys one coin above the higher. */
function lot(seed: number, at: number): Take {
  let price = 0;
  return {
    open: { seed, w: 360, h: 640, dpr: 3, speed: 'normal', css: '.cheap{justify-content:flex-start!important}' },
    async prepare(s, o) {
      const lots = (await s.start(o)).state.lots, pool = lots.map((l: any) => l.limit);
      price = possible(lots[at].tell, pool, lots.slice(0, at).map((l: any) => l.limit))[0] + 1;
      return { replay: lots.slice(0, at).flatMap((l: any, k: number) => [{ seat: 0, move: ['buy', k === 1 ? Math.max(2, l.limit) : l.limit + 1] }, { seat: 0, move: ['next'] }]) };
    },
    async setup(c) {
      await c.skip(800);
      await c.around(['.c-pool', '.c-lot'], 12);
    },
    async play(c) {
      await c.rec(0.2);
      await c.click(c.loc(`[data-price="${price}"]`));
      c.cue('place', 0.7);
      await c.rec(0.8);
      await c.click(c.btn(`Buy for ${price}`), { dom: true, mark: false });
      c.cue('good', 0.8);
      await c.rec(2.4);
      if ((await c.state()).bids.length !== at + 1) throw new Error('nothing was bought');
    },
  };
}

export default video({
  hook: 'Pay more than Sol to win this key',
  caption: 'Hold out for a bargain at an auction where prices fall, and beat the rival who wants the same thing.',
  takes: { a: lot(71, 2), b: lot(141, 2) },
  parts: [
    { take: 'a', say: 'Lowest price that always wins?', cap: 'Sol pays 3 at most, so 4 always wins' },
    { take: 'b', head: 'Walt pays an even price, so 4 or 6', say: 'Cheapest price that always wins?', cap: '6 would tie, so pay 7 to be sure' },
  ],
  find: {
    async lots(s) {
      for (let seed = 1; seed <= 300; seed++) {
        const lots = (await s.start({ seed })).state.lots, pool = lots.map((l: any) => l.limit);
        for (const at of [2, 3, 4]) {
          const l = lots[at], seen = lots.slice(0, at).map((x: any) => x.limit), o = possible(l.tell, pool, seen);
          const rest = pool.filter((v: number) => !seen.includes(v));
          if (o.length === 2 && o[0] - o[1] <= 2 && o[0] <= 6 && Math.max(...rest) > o[0] + 1 && l.limit === o[0])
            console.log(seed, at, GOODS[l.good][0], RIVALS[l.rival], tellText(l.tell), o.join(','), 'of', rest.join(','));
        }
      }
    },
  },
});

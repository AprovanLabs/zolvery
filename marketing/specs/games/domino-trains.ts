import { drag, video, type Cap } from 'kit';
import { isDouble } from 'zolvery';
import { ev, landed, moved, span, table, type Ev, type Shot } from './shared/jan1-dice';

const cfg = {
  open: { count: 3, settings: { rounds: '1' }, w: 440 }, seeds: 120,
  crop: ['.z-seats', '.dt-table', '.z-hand'], css: '.dt-acts,.dt .z-bar{display:none!important}',
  act: async (c: Cap, e: Ev, k: number) => {
    const { tile, train } = e.mv[1];
    const card = c.loc(`.z-hand [data-card="${tile}"]`).first();
    await c.recUntil(async () => (await c.loc('.z-hand button:enabled').count()) > 0, 3);
    const was = await moved(c);
    const from = await c.mid(card), lane = await c.box(`.dt-lane[data-train="${train}"]`);
    await drag(c, [from, { x: lane.x + lane.width * 0.6, y: lane.y + lane.height / 2 }], 0.55, { hold: 0.1, end: 0.2 });
    c.mark('m' + k);
    await landed(c, was, e);
    return true;
  },
  gap: (e: Ev) => (last(e).gate ? 1.1 : e.seat ? 0.6 : 0.5),
};

const last = (e: Ev) => e.b.events[e.b.events.length - 1];
const lays = (e: Ev) => e.mv[0] === 'lay' && !e.b.over;
const on = (e: Ev, t: number) => lays(e) && e.mv[1].train === t;
const plain = (e: Ev) => lays(e) && !isDouble(e.mv[1].tile);
const filled = (e: Ev) => e.a.trains.every((t: any) => t.tiles.length >= 1) && e.a.trains[0].tiles.length >= 2;

const shots: Record<string, Shot> = {
  // A double on my own train, then another domino.
  a: {
    n: 3,
    rate: (e) => {
      const w = span(e, 3);
      if (!w.length || e.seat || !on(e, 0) || !last(e).again || !on(w[1], 0) || !plain(w[1]) || !plain(w[2]) || !filled(e)) return 0;
      return e.a.trains.some((t: any, i: number) => i < 3 && t.open) ? 0 : e.a.hands[0].length;
    },
  },
  // A rival gets stuck and I build on their train.
  b: {
    rate: (e) => {
      if (!e.seat || last(e)?.gate !== 'opened' || e.b.over || !filled(e)) return 0;
      for (let j = e.i + 1; j < Math.min(e.i + 3, e.r.log.length); j++) {
        const f = ev(e.r, j);
        if (!f.seat) return on(f, e.seat) && plain(f) ? [10 - (j - e.i) * 3 + Math.min(4, e.a.trains[e.seat].tiles.length), e.i, j - e.i + 1] : 0;
        if (!plain(f)) return 0;
      }
      return 0;
    },
  },
  // Go out with my last domino.
  c: {
    win: true, back: 1, tail: 2.7,
    rate: (e) => {
      if (e.seat || e.b.over?.out !== 0 || e.i < 1) return 0;
      const p = ev(e.r, e.i - 1), pips = e.b.over.added;
      return p.seat && plain(p) && e.mv[1].train === 0 && e.b.hands.slice(1).every((h: any) => h.length >= 2 && h.length <= 5) ? pips[1] + pips[2] : 0;
    },
  },
};

export default video({
  hook: 'Everyone builds their own line of dominoes',
  caption: 'Two to six players build out from one shared double. The player with the fewest pips left over wins.',
  ...table(cfg, shots, (e) => [last(e), e.b.hands.map((h: any) => h.length), e.b.over?.added]),
  parts: [
    { take: 'a', cap: 'Play a double to go again' },
    { take: 'b', cap: "A stuck rival's line opens to all" },
    { take: 'c', cap: 'Empty your hand to win the round' },
  ],
});

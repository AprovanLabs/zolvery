import { video, type Cap } from 'kit';
import { steady, type Step, type Game, press } from './shared/steady';

const OPEN = { w: 420, h: 800, dpr: 2.5, css: '.z-board{padding-inline:10px!important}.z-bar,.te-status,.te-bag{display:none!important}' };

/** Really clicks the element that makes the move. Sends the move itself if the click missed. */
async function act(c: Cap, t: any, m: Step) {
  const seq = () => c.ev(() => (window as any).cap.host.match.seq);
  const was = await seq();
  const l = (typeof t === 'string' ? c.loc(t) : t).first();
  if (await l.count()) await c.click(l);
  for (let k = 0; k < 6 && (await seq()) === was; k++) await c.settle(20);
  if ((await seq()) === was) { console.error('click missed', String(t)); await c.move(m.move); }
  return true;
}
const gain = (m: Step) => m.after.players[m.seat].points - m.before.players[m.seat].points;
const G: Game = {
  crop: ['.z-seats', '.te-stalls'],
  async mine(c, m, o) {
    const { stall, order } = m.move[1];
    await press(c, c.loc('.te-stall').nth(stall), o.aim ?? 0.5);
    return act(c, c.loc('.te-order').nth(order), m);
  },
  after: (c, m) => c.cue(m.seat ? 'tok' : 'place', 0.6),
  gap: (m) => (m.seat ? 1.25 : 0.8),
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${gain(m)}`;

export default video({
  hook: 'Shop the market and fill orders for points',
  caption: 'Two to four players send out two runners a round. Stalls and orders nobody takes get better each round.',
  takes: {
    a: play(246, 8, 3),
    b: play(11, 12, 2, { aim: 1.6, gap: (m) => (m.seat ? 1 : 1.1), tail: 0.3 }),
    c: play(229, 21, 3, { tail: 0.8 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Collect goods, then trade them in' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Orders left waiting earn a bigger tip',
      cam: [{ at: 0.5, z: 1.7, x: 0.72, y: 0.3, over: 0.6 }, { at: 'm0+0.1', z: 1, over: 0.6 }]  },
    { take: 'c', from: 0.1, to: 'end', cap: 'Your last errand puts you ahead' },
  ],
  find: {
    tip: (s) => search(s, 100, tag, ([x]) => (!x.seat && x.k >= 4 && x.before.stalls[x.move[1].stall].extra ? (x.after.last.order?.tip ?? 0) * 5 + gain(x) : 0), 2),
    comeback: (s) => search(s, 300, tag, ([x, , z]) => (z.last && !z.seat && z.before.players[0].points < z.before.players[1].points ? gain(z) + gain(x) / 2 : 0), 3),
  },
});

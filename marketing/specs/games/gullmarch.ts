import { video, type Take, type Cap } from 'kit';
import { paced, tap, press } from './shared/paced';
import { crossing, held, regionsOf } from 'repo/games/gullmarch/rules';

const L = (m: any) => m.b.last;
const takes = (m: any) => L(m).took > -2;
const chain = (ms: any[]) => ms.every((m, k) => m.seat === 0 && takes(m) && (k === 0 ? m.a.fresh > 0 && m.mv[1].place === m.mv[1].from : m.mv[1].from === ms[k - 1].mv[1].to && !m.a.fresh));
const sea = (m: any) => takes(m) && crossing(m.a.map, m.mv[1].from, m.mv[1].to) === 'sea';
const far = (m: any) => { const [p, q] = [m.mv[1].from, m.mv[1].to].map((i) => m.a.map.territories[i].at); return Math.hypot(p[0] - q[0], p[1] - q[1]); };

const GAME = {
  open: { settings: { land: 'islands' }, w: 640, h: 640, portrait: false, css: '.z-controls{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  w: (m: any) => (m.a.fresh ? 1.6 : 1),
  async act(c: Cap, m: any) {
    const o = m.mv[1];
    if (o.from === undefined) return tap(c, o.place ?? 0);
    if (m.a.fresh > 0 || m.a.last?.path.at(-1) !== o.from) await press(c, o.from, 0.5);
    await tap(c, o.to);
  },
};
const { match, shot, search } = paced(GAME as any);

/** The browser can draw a different map from the same seed, so it starts from the simulated one. */
function same(seed: number, from: number, n: number): Take {
  const t = shot(seed, from, n);
  return { ...t, prepare: async (s, o) => ({ ...(await t.prepare!(s, o)), patch: (await match(s, seed)).hist[0].state }) };
}

export default video({
  hook: 'Sail your army across the map to strike',
  caption: 'Conquer a new map every match with two to six players. No dice, so you always know what an attack costs.',
  takes: { a: same(8, 4, 3), b: same(106, 6, 3), c: same(60, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Raise troops and march on your neighbors' },
    { take: 'b', from: 0, to: 'end', cap: 'Sail from one harbor to any other' },
    { take: 'c', from: 0, to: 'end', cap: 'Hold enough land to win on the spot' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => chain(ms) && ms[0].a.round >= 1 && !ms.some(sea) && ms[0].a.fresh + ms.filter((m) => L(m).took === 1).length],
      b: [3, (ms) => chain(ms) && sea(ms[0]) && ms[0].a.fresh + (L(ms[0]).took === 1 ? 5 : 0) + (regionsOf(ms[2].b, 0) > regionsOf(ms[0].a, 0) ? 3 : 0) + far(ms[0]) / 60],
      end: [3, (ms) => chain(ms) && held(ms[2].b, 0) === ms[2].b.goal && ms.filter((m) => L(m).took === 1).length * 3 + held(ms[2].b, 1)],
    }, 200),
  },
});

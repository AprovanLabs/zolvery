import { territoryGraph } from 'repo/packages/kit/src/play/territory';
import { video, type Take, type Cap } from 'kit';
import { paced, tap, press, type G } from './shared/paced';
import { crossing, held, regionsOf, rough, scores } from 'repo/games/gullmarch/rules';

const L = (m: any) => m.b.last;
const takes = (m: any) => L(m).took > -2;
const chain = (ms: any[]) => ms.every((m, k) => m.seat === 0 && takes(m) && (k === 0 ? m.a.fresh > 0 && m.mv[1].place === m.mv[1].from : m.mv[1].from === ms[k - 1].mv[1].to && !m.a.fresh));
const sea = (m: any) => takes(m) && crossing(m.a.map, m.mv[1].from, m.mv[1].to) === 'sea';
const sails = (m: any) => sea(m) && !territoryGraph(m.a.map).border(m.mv[1].from, m.mv[1].to);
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
export function same(seed: number, from: number, n: number, more: Partial<G> = {}): Take {
  const t = shot(seed, from, n, more);
  return { ...t, prepare: async (s, o) => ({ ...(await t.prepare!(s, o)), patch: (await match(s, seed, more.open)).hist[0].state }) };
}

export default video({
  hook: 'Sail your army across the map to strike',
  caption: 'Conquer a new map every match with two to six players. No dice, so you always know what an attack costs.',
  takes: { a: shot(73, 7, 3), b: shot(156, 8, 3), c: shot(8, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Raise troops and march on your neighbors' },
    { take: 'b', from: 0, to: 'end', cap: 'Sail from one harbor to any other' },
    { take: 'c', from: 0, to: 'end', cap: 'Hold enough land to win on the spot' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => chain(ms) && ms[0].a.round >= 1 && !ms.some(sea) && ms[0].a.fresh + ms.filter((m) => L(m).took === 1).length],
      b: [3, (ms) => chain(ms) && sails(ms[0]) && ms[0].a.fresh + (L(ms[0]).took === 1 ? 5 : 0) + (regionsOf(ms[2].b, 0) > regionsOf(ms[0].a, 0) ? 3 : 0) + far(ms[0]) / 60],
      end: [3, (ms) => chain(ms) && held(ms[2].b, 0) === ms[2].b.goal && ms.filter((m) => L(m).took === 1).length * 3 + held(ms[2].b, 1)],
    }, 200),
    // A mid-game turn on a wide, varied map for the iPad store set.
    wide: (s, land = 'ring', count = '3') => search(s, {
      wide: [3, (ms) => {
        if (!chain(ms) || ms[0].a.round < 2 || ms[2].b.over) return 0;
        const map = ms[0].a.map, held = scores(ms[0].a);
        if (map.width / map.height < 1.35 || held.some((h) => h < 4) || ms[0].a.owner.filter((o: number) => o < 0).length > 6) return 0;
        const land = map.territories.filter((t: any) => t.terrain === 'mountain' || t.pass).length + map.borders.filter((b: any) => b.kind === 'river').length / 2;
        return land + ms.reduce((v, m) => v + 2 * rough(map, m.mv[1].from, m.mv[1].to) + (L(m).took > 0 ? 2 : 0), 0) + (regionsOf(ms[2].b, 0) > regionsOf(ms[0].a, 0) ? 4 : 0);
      }],
    }, 150, { count: +count, settings: { land } }),
  },
});

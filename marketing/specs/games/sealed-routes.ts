import { video } from 'kit';
import { steady, type Step, type Game, aim, press } from './shared/steady';
import { travel, tally } from 'repo/games/sealed-routes/rules';
import { crosses } from 'repo/games/sealed-routes/map';

const OPEN = { w: 440, h: 900, dpr: 2.5, css: '.z-board.sealed-routes{padding:10px!important;gap:10px!important}.sealed-routes .sr-hint,.sr-reveal .z-choice,.sealed-routes .z-private-head button{display:none!important}' };

const road = (e: number) => `[data-line="${e}"]`;
const joined = (m: Step) => m.after.routes[0].filter((q: any, k: number) => travel(m.after, 0, q).done && !(m.before.routes[0][k] && travel(m.before, 0, q).done)).length;
const G: Game = {
  crop: ['.z-seats', '.z-edges', '.sr-routes'],
  pad: 14,
  async mine(c, m, o) {
    const roads: number[] = m.move[1].roads;
    const f = o.focus?.[m.k];
    if (f !== undefined) await press(c, c.loc('.sr-route').nth(f), o.look ?? 0.7);
    if (roads.length === 2) await press(c, road(roads[0]), 0.45);
    await aim(c, road(roads.at(-1)!), o.aim ?? 0.35);
  },
  gap: (m) => (m.seat ? 0.8 : 0.9),
};
const { play, search } = steady(OPEN, G);
// Scores only appear at the end, so the first two parts leave the players out.
const MAP = { crop: ['.z-edges', '.sr-routes'], open: { css: OPEN.css + '.z-seats{display:none!important}' } };
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.move[1].roads.length}+${joined(m)}`;

export default video({
  hook: 'Claim roads between your secret towns',
  caption: 'Everyone starts with three secret routes on the same map. A route you leave unfinished costs you its points.',
  takes: {
    a: play(37, 4, 3, { focus: { 0: 2 }, tail: 0.5, ...MAP }),
    b: play(63, 5, 3, { focus: { 1: 2 }, look: 0.9, aim: 0.6, gap: (m) => (m.seat ? 0.9 : 1.3), ...MAP }),
    c: play(128, 10, 2, { aim: 0.7, gap: (m) => (m.seat ? 2 : 1.2), tail: 0.3 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Take two short roads each turn' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Only two bridges cross the river' },
    { take: 'c', from: 0.1, to: 'end', cap: 'One last road finishes your four routes' },
  ],
  find: {
    bridge: (s) => search(s, 150, tag, ([m]) => {
      const e = m.move[1].roads[0], s = m.before;
      return !m.seat && e !== undefined && s.divide.kind === 'river' && crosses(s.divide, s.roads[e][0], s.roads[e][1]) ? joined(m) : 0;
    }, 1),
    finale: (s) => search(s, 200, tag, ([x, y]) => (y.last && !x.seat && tally(y.after, y.after.routes).done[0] === y.after.routes[0].length ? joined(x) : 0), 2),
  },
});

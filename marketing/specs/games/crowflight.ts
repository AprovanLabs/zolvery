import { readFileSync } from 'node:fs';
import { video, type Take, REPO } from 'kit';
import { atlas, best, type Trip } from 'repo/games/crowflight/trip';

const world = atlas(readFileSync(`${REPO}/games/crowflight/cities.txt`, 'utf8'));

/** Two stops are already flown, so one is left to choose. */
function round(region: string, from: string, to: string, offer: string[], way: string[]): Take {
  const city = (n: string) => {
    const c = world[region].find((x) => x.name === n);
    if (!c) throw new Error(`no city ${n}`);
    return c;
  };
  const t: Trip = { region, from: city(from), to: city(to), offer: offer.map(city) };
  const top = best(t).stops.map((i) => offer[i]).join();
  if (top !== way.join()) throw new Error(`shortest way is ${top}`);
  return {
    open: { daily: true, content: [t, t, t], replay: best(t).stops.slice(0, 2).map((i) => ({ seat: 0, move: ['fly', i] })), w: 460, h: 700, dpr: 2.4, speed: 'normal', css: '.crowflight.z-board{padding:12px!important;gap:10px!important;min-height:0!important;justify-content:flex-start!important}.z-stats,.z-controls,.z-map-zoom,.z-heading > span{display:none!important}.crowflight .z-heading{min-height:0!important}' },
    async setup(c) {
      await c.until(() => c.loc('.z-map-land').count(), 5000);
      await c.skip(800);
      await c.around(['.z-heading', '.c-offer'], 12, 0, true);
    },
    async play(c) {
      await c.rec(0.3);
      c.mark('go');
      await c.click(c.loc('.c-offer .z-tile').nth(best(t).stops[2]));
      if (!(await c.until(async () => (await c.state()).done.length === 1, 3000))) throw new Error('stop not taken');
      c.cue('win', 0.7);
      await c.rec(3.2);
    },
  };
}

export default video({
  hook: 'One stop left between Denver and New York',
  caption: 'You choose your stops from memory, and each city appears on the map only after you pick it.',
  takes: {
    a: round('usa', 'San Francisco', 'New York', ['Atlanta', 'Denver', 'Minneapolis', 'Chicago', 'Salt Lake City', 'Nashville'], ['Salt Lake City', 'Denver', 'Chicago']),
    b: round('europe', 'Madrid', 'Warsaw', ['Vienna', 'Barcelona', 'Rome', 'Munich', 'Prague', 'Hamburg'], ['Barcelona', 'Munich', 'Prague']),
  },
  parts: [
    { take: 'a', from: 'go-0.1', to: 'end', say: 'Which keeps the trip shortest?', cap: 'Chicago is nearly on a straight line' },
    { take: 'b', from: 'go-0.1', to: 'end', head: 'One stop left between Munich and Warsaw', say: 'Which keeps the trip shortest?', cap: 'Prague is on the way, Vienna is south' },
  ],
});

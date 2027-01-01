import { widgetVideo } from 'kit';
import { best } from 'repo/games/crowflight/trip';

const KNOWN = /^(Paris|London|Rome|Madrid|Berlin|Lisbon|Athens|Vienna|Prague|Amsterdam|Barcelona|Dublin|Venice|Milan|Munich|Budapest|Chicago|Miami|Boston|Seattle|Denver|Dallas|Atlanta|Houston|Phoenix|Las Vegas|New York|Los Angeles|San Francisco|San Diego|New Orleans|Nashville|Detroit|Austin|Tokyo|Beijing|Seoul|Bangkok|Singapore|Hong Kong|Delhi|Mumbai|Shanghai|Sydney|Melbourne|Cairo|Rio de Janeiro|Lima)/;
const known = (n: string) => (KNOWN.test(n) ? 1 : 0);

export default widgetVideo({
  concept: 'home',
  hook: "What's the short way from Tokyo to Mumbai?",
  caption: 'Choose three stops from Tokyo to Mumbai using only their names, and watch your route fill in on the map.',
  caps: ['Seoul, then Chengdu', 'A short detour into another game', 'Finish the trip through Chennai'],
  seed: 93, at: 8, n: [2, 1, 1], other: 'name-the-year',
  find: {
    // Trips through well-known cities.
    async best(g) {
      const out: [number, string][] = [];
      for (let seed = 1; seed <= 300; seed++) (await g.start(seed)).game.match.state.trips.forEach((t: any, i: number) => {
        const stops = best(t).stops.map((k) => t.offer[k].name);
        out.push([known(t.from.name) * 2 + known(t.to.name) * 2 + stops.reduce((n, s) => n + known(s), 0) + (i === 2 ? 1 : 0), `seed ${seed}, at ${i * 4}  ${t.from.name} > ${stops.join(' > ')} > ${t.to.name}`]);
      });
      console.log(out.sort((a, b) => b[0] - a[0]).slice(0, 25).map((o) => o[1]).join('\n'));
    },
  },
});

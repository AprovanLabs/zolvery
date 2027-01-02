import { defineMini, type MiniMove, miniTable, miniTableWords } from 'zolvery';
import { builds, cuts, groundOf, left, over, rides, type State } from './rules';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lands = (n: number) => `${count(n, 'territory', 'territories')} of road`;

export default defineMini<State>({
  voiceOnly: true,
  scored: true,
  view(s, { me, myTurn, result, watching }) {
    const ts = s.map.territories;
    const g = groundOf(s);
    const live = myTurn && !result && !watching && !over(s) && s.turn === me;
    // Numbers stay with their territories all game, counted in reading order.
    const band = s.map.height / 5;
    const order = ts
      .map((_, i) => i)
      .sort(
        (a, b) =>
          Math.floor(ts[a].at[1] / band) - Math.floor(ts[b].at[1] / band) ||
          ts[a].at[0] - ts[b].at[0],
      );
    const num: number[] = [];
    order.forEach((i, k) => {
      num[i] = k + 1;
    });
    const flip = me === 1;
    const table = miniTable('Map', {
      noun: 'territory',
      fuzzy: true,
      place: 'below',
      ask: 'Ride where?',
      verbs: {
        build: ['extend', 'lay road', 'make road'],
        ride: ['move', 'go', 'go to', 'cut', 'attack'],
      },
    });
    ts.forEach((t, i) => {
      const o = s.road[i];
      const home = s.homes.indexOf(i);
      const rider = s.riders.indexOf(i);
      const what =
        home >= 0
          ? `{${home}'s} home`
          : g.village[i]
            ? o < 0
              ? 'village'
              : `{${o}'s} village`
            : o >= 0
              ? `{${o}'s} road`
              : g.high[i]
                ? 'mountains'
                : 'open';
      const also = g.village[i] ? ['village', 'house'] : rider === me ? ['rider', 'horse'] : [];
      table.add({
        n: num[i],
        name: t.name,
        ...(also.length ? { also } : {}),
        x: flip ? s.map.width - t.at[0] : t.at[0],
        y: flip ? s.map.height - t.at[1] : t.at[1],
        find: `#${i}`,
        label: `${num[i]}, ${t.name}, ${what}`,
        about: [rider >= 0 && `{${rider}'s} rider is here`, g.high[i] && 'mountains stop riders'],
      });
    });
    const { part, cues } = table.done();
    const last = s.last;
    const news = !last
      ? ''
      : last.kind === 'build'
        ? `{${last.seat}} built on ${num[last.at]}. `
        : `{${last.seat}} rode to ${num[last.at]}${last.cut.length ? ` and cut ${lands(last.cut.length)}` : ''}. `;
    if (!live)
      return {
        scores: s.scores,
        unit: 'points',
        a11y: result ? 'The game is over.' : `${news}${count(left(s, s.turn), 'turn')} left.`,
        parts: [part],
        ...(result || watching ? {} : { cues }),
      };
    const moves: MiniMove[] = [];
    for (const i of builds(g, s, me))
      moves.push({
        to: table.at(i),
        move: ['build', i],
        a11y: miniTableWords(`Build on ${num[i]}`, {
          icon: 'build',
          value: g.village[i] ? 1 : 0,
          about: [g.village[i] ? 'joins a village, 1 point a turn' : 'extends your road'],
        }),
      });
    for (const i of rides(g, s, me).reached) {
      const cut = cuts(g, s.road, 1 - me, i);
      const towns = cut.filter((j) => g.village[j]).length;
      moves.push({
        from: table.at(s.riders[me]),
        to: table.at(i),
        move: ['ride', i],
        a11y: miniTableWords(`Ride to ${num[i]}`, {
          icon: cut.length ? 'attack' : 'move',
          value: cut.length,
          about: [
            cut.length > 0 && `cuts ${lands(cut.length)}`,
            towns > 0 && `takes away ${count(towns, 'village')}`,
          ],
        }),
      });
    }
    return {
      prompt: `Build or ride. ${count(left(s, me), 'turn')} left`,
      a11y: `${news}Build road beside yours or ride up to three steps.`,
      parts: [part],
      moves,
      cues,
    };
  },
});

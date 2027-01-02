import { defineMini, type MiniMove, miniTable, miniTableWords } from 'zolvery';
import { LEVELS } from './land';
import { groundOf, left, open, over, type State, scores, takes, WORTH } from './rules';

const points = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
const turns = (n: number) => `${n} ${n === 1 ? 'turn' : 'turns'} left`;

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
    const kind = (i: number) => LEVELS[s.height[i]].toLowerCase();
    const table = miniTable('Map', {
      noun: 'territory',
      fuzzy: true,
      place: 'below',
      verbs: { claim: ['take', 'play', 'place', 'go to'] },
    });
    ts.forEach((t, i) => {
      const o = s.owner[i];
      table.add({
        n: num[i],
        name: t.name,
        also: [kind(i)],
        x: flip ? s.map.width - t.at[0] : t.at[0],
        y: flip ? s.map.height - t.at[1] : t.at[1],
        find: `#${i}`,
        label: `${num[i]}, ${t.name}, ${kind(i)}, ${o < 0 ? 'free' : `{${o}'s}`}`,
        about: [`worth ${points(WORTH[s.height[i]])}`],
      });
    });
    const { part, cues } = table.done();
    const last = s.last;
    const news = last
      ? `{${last.seat}} claimed ${num[last.at]}${last.took.length ? ` and took ${last.took.map((j) => num[j]).join(', ')}` : ''}. `
      : '';
    if (!live)
      return {
        scores: scores(s),
        unit: 'points',
        a11y: result ? 'The game is over.' : `${news}${turns(left(s, s.turn))}.`,
        parts: [part],
        ...(result || watching ? {} : { cues }),
      };
    const moves: MiniMove[] = open(g, s.owner, me).map((i) => {
      const took = takes(g, s.owner, me, i);
      const gain = took.reduce((n, j) => n + g.worth[j], g.worth[i]);
      return {
        to: table.at(i),
        move: ['claim', i],
        a11y: miniTableWords(`Claim ${num[i]}`, {
          icon: took.length ? 'attack' : 'place',
          value: gain,
          about: [
            `${kind(i)} worth ${points(g.worth[i])}`,
            took.length > 0 &&
              `takes ${took.map((j) => num[j]).join(', ')}, ${points(gain)} in all`,
          ],
        }),
      };
    });
    return {
      prompt: `Claim land. ${turns(left(s, me))}`,
      a11y: `${news}Claim empty land within two steps of yours.`,
      parts: [part],
      moves,
      cues,
    };
  },
});

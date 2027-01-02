import {
  defineMini,
  type MiniMove,
  type MiniResolved,
  type MiniTableCommand,
  miniTable,
  miniTableAnswer,
  miniTableWords,
  refuse,
  territoryGraph,
} from 'zolvery';
import {
  chase,
  cost,
  crossing,
  held,
  legOf,
  ROUNDS,
  type State,
  scores,
  targets,
  verdict,
} from './rules';

const troops = (n: number) => `${n} ${n === 1 ? 'troop' : 'troops'}`;
/** Most moves between one's own territories listed outright. Others are understood when said. */
const SHIFTS = 40;

/** What decides a match played from both sides. */
function stakes(s: State): string {
  const first = s.pair?.first;
  if (!first)
    return 'Sides swap for game 2. A 1–1 split goes to the faster win, then land, then troops.';
  if (s.over) return verdict(first, legOf(s)).why;
  const race = chase(first);
  if (!race) return 'Game 1 was tied. A win takes the match.';
  const r = race.before;
  const won = `{${first.winner}} won game 1`;
  if (s.round + 1 > r) return `${won} in round ${r}, too fast to beat now.`;
  const more = `by ${race.by + 1} or more`;
  if (r > ROUNDS) return `${won}. An early win or a win ${more} takes the match.`;
  if (r === 1) return `${won} in round 1. A win ${more} in round 1 takes the match.`;
  return `${won} in round ${r}. A win before then, or ${more} in round ${r}, takes the match.`;
}

export default defineMini<State>({
  voiceOnly: true,
  scored: true,
  view(s, { me, myTurn, result, watching, draft }) {
    const ts = s.map.territories;
    const g = territoryGraph(s.map);
    const live = myTurn && !result && !watching && !s.over && s.turn === me;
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
    const last = s.last;
    const lastTo = last?.path.length ? last.path[last.path.length - 1] : -1;
    const news = !last
      ? ''
      : lastTo >= 0
        ? `{${last.seat}} ${last.took > -2 ? 'took' : 'moved to'} ${num[lastTo]}. `
        : last.placed >= 0
          ? `{${last.seat}} placed troops on ${num[last.placed]}. `
          : '';
    const round = `${s.pair ? `Game ${s.pair.first ? 2 : 1} of 2. ` : ''}Round ${s.round + 1} of ${ROUNDS}. First to ${s.goal} territories wins.`;
    const told = (label: string) => (s.pair ? { label, about: [stakes(s)] } : label);
    const followed = last?.seat === me && !s.fresh ? lastTo : -1;
    const picked = Number.isInteger(draft) ? (draft as number) : followed;
    const chosen =
      picked >= 0 && picked < ts.length && live && s.owner[picked] === me && !s.fresh ? picked : -1;

    const kind = (i: number) =>
      ts[i].terrain === 'mountain'
        ? 'mountains'
        : ts[i].pass
          ? 'pass'
          : ts[i].harbor
            ? 'harbor'
            : '';
    const whose = (i: number) => (s.owner[i] < 0 ? 'free' : `{${s.owner[i]}'s}`);
    const table = miniTable('Map', {
      noun: 'territory',
      fuzzy: true,
      chain: true,
      place: 'below',
      ask: 'Where to?',
    });
    ts.forEach((t, i) => {
      table.add({
        n: num[i],
        name: t.name,
        ...(kind(i) ? { also: [kind(i)] } : {}),
        x: t.at[0],
        y: t.at[1],
        find: `#${i}`,
        ...(i === chosen ? { on: true as const } : {}),
        label: `${num[i]}, ${t.name}, ${whose(i)}, ${troops(s.troops[i])}`,
      });
    });
    // Numbers stay on the map while others move.
    if (!live) {
      const { part, cues } = table.done();
      return {
        scores: scores(s),
        unit: 'territories',
        a11y: told(result ? 'The march is over.' : `${news}${round}`),
        parts: [part],
        ...(result || watching ? {} : { cues }),
      };
    }
    const about = (i: number) => [kind(i), `in ${s.map.regions[ts[i].region].name}`];
    const moves: MiniMove[] = [];

    if (s.fresh > 0) {
      ts.forEach((_, i) => {
        if (s.owner[i] !== me) return;
        moves.push({
          to: table.at(i),
          move: ['order', { place: i }],
          a11y: miniTableWords(`Place ${troops(s.fresh)} on ${num[i]}`, {
            icon: 'place',
            value: s.troops[i],
            about: [`makes ${troops(s.troops[i] + s.fresh)} there`, ...about(i)],
          }),
        });
      });
    } else {
      const shifts: { from: number; to: number; near: boolean }[] = [];
      const wins = held(s, me) + 1 >= s.goal;
      ts.forEach((_, from) => {
        if (s.owner[from] !== me) return;
        for (const to of targets(s, from)) {
          if (s.owner[to] === me) {
            shifts.push({ from, to, near: !!crossing(s.map, from, to) });
            continue;
          }
          const c = cost(s, from, to);
          const way = crossing(s.map, from, to);
          const region = s.map.regions[ts[to].region];
          const whole = region.territories.every((j) => j === to || s.owner[j] === me);
          moves.push({
            from: table.at(from),
            to: table.at(to),
            move: ['order', { from, to }],
            a11y: miniTableWords(`Attack ${num[to]} from ${num[from]}`, {
              icon: 'attack',
              value: c,
              about: [
                `costs ${troops(c)}, ${s.troops[from] - 1 - c} move in`,
                s.owner[to] < 0 ? 'free land' : `held by {${s.owner[to]}}`,
                wins ? 'wins the game' : whole && `completes ${region.name}`,
                way === 'river'
                  ? 'across a river'
                  : way === 'sea'
                    ? g.border(from, to)
                      ? 'across the sea'
                      : 'sails to a harbor'
                    : false,
                kind(to) || false,
              ],
            }),
          });
        }
      });
      // With much land, only moves from the chosen troops and to neighbors are listed.
      const some =
        shifts.length <= SHIFTS
          ? shifts
          : [
              ...shifts.filter((m) => m.from === chosen),
              ...shifts.filter((m) => m.from !== chosen && m.near),
            ].slice(0, SHIFTS);
      const shift = (from: number, to: number) => ({
        move: ['order', { from, to }] as [string, { from: number; to: number }],
        a11y: miniTableWords(`Move ${troops(s.troops[from] - 1)} from ${num[from]} to ${num[to]}`, {
          icon: 'move',
          about: [`makes ${troops(s.troops[to] + s.troops[from] - 1)} there`, ...about(to)],
        }),
      });
      for (const { from, to } of some)
        moves.push({ from: table.at(from), to: table.at(to), ...shift(from, to) });
      const eg = shifts[0];
      if (eg)
        moves.push(
          miniTableAnswer({
            a11y: { label: 'Move troops', icon: 'move' },
            hint: 'Say where from and where to, like "3 to 5"',
            takes: { rest: true },
            sample: { said: [{ of: [eg.from] }, { of: [eg.to] }] },
            resolve: ({ said }: MiniTableCommand): MiniResolved | MiniResolved[] | null => {
              const mine = (k: number) => s.owner[k] === me;
              if (said.length === 1) {
                const [k] = said[0].of;
                if (said[0].of.length !== 1 || k === undefined) return null;
                if (chosen >= 0 && k !== chosen && mine(k) && said[0].to) {
                  if (!targets(s, chosen).includes(k)) refuse("Your troops can't go there");
                  return {
                    ...shift(chosen, k),
                    targets: [table.at(chosen), table.at(k)],
                    travels: true,
                  };
                }
                if (mine(k)) {
                  if (s.troops[k] < 2) refuse('One troop must stay behind');
                  return {
                    draft: k,
                    quick: true,
                    targets: [table.at(k)],
                    news: `Troops on ${num[k]}. Where to?`,
                    a11y: `Choose the troops on ${num[k]}`,
                  };
                }
                if (chosen >= 0 && crossing(s.map, chosen, k))
                  refuse(`You need ${troops(cost(s, chosen, k) + 2)} to take ${num[k]}`);
                refuse(`None of your troops can take ${num[k]} now`);
              }
              if (said.length !== 2) return null;
              const out: MiniResolved[] = [];
              for (const from of said[0].of)
                for (const to of said[1].of)
                  if (mine(from) && mine(to) && targets(s, from).includes(to))
                    out.push({
                      ...shift(from, to),
                      targets: [table.at(from), table.at(to)],
                      travels: true,
                    });
              if (out.length) return out;
              const [from] = said[0].of;
              const [to] = said[1].of;
              if (from === undefined || to === undefined) return null;
              if (!mine(from)) refuse(`${num[from]} isn't yours`);
              if (!mine(to) && crossing(s.map, from, to))
                refuse(`You need ${troops(cost(s, from, to) + 2)} to take ${num[to]}`);
              refuse(`Troops on ${num[from]} can't reach ${num[to]}`);
            },
          }),
        );
      moves.push({
        to: 'tools:end',
        move: ['order', { end: true }],
        a11y: miniTableWords('End turn', {
          icon: 'pass',
          aliases: ['end my turn', 'done', 'finish turn', "i'm done", 'stop here'],
          about: [`leaves ${s.left} ${s.left === 1 ? 'move' : 'moves'} unused`],
        }),
      });
    }
    const { part, cues } = table.done();
    return {
      prompt: s.fresh
        ? `Place ${troops(s.fresh)} on your land`
        : `${s.left} ${s.left === 1 ? 'move' : 'moves'} left`,
      a11y: told(`${news}${round}`),
      draft: { name: 'picked' },
      parts: s.fresh
        ? [part]
        : [part, { id: 'tools', choices: { items: [{ id: 'end', label: 'End turn' }] } }],
      moves,
      cues,
    };
  },
});

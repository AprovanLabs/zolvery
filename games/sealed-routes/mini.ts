import {
  defineMini,
  type MiniA11y,
  type MiniMove,
  miniTable,
  miniTableTool,
  miniTableWords,
} from 'zolvery';
import { crosses } from './map';
import {
  ahead,
  over,
  PER_TURN,
  points,
  type Route,
  TURNS,
  tally,
  travel,
  turnsLeft,
  type View,
} from './rules';

export default defineMini<View>({
  voiceOnly: true,
  view(v, { myTurn, result, watching, draft }) {
    const road = (e: number) => `${v.names[v.roads[e][0]]} to ${v.names[v.roads[e][1]]}`;
    const ends = (r: Route) => `${v.names[r[0]]} to ${v.names[r[1]]}`;
    if (over(v))
      return { scores: tally(v, v.routes as Route[][]).scores, unit: 'points', parts: [] };
    const last = v.last
      ? v.last.spare
        ? `{${v.last.seat}} took on a fourth route. `
        : `{${v.last.seat}} claimed ${v.last.roads.map(road).join(' and ')}. `
      : '';
    const me = v.me;
    if (!myTurn || result || watching || me < 0)
      return { a11y: last.trim() || 'Routes are sealed.', parts: [] };

    const left = turnsLeft(v, me);
    const hand = v.routes[me] ?? [];
    const stand = (r: Route, spare = false) => {
      const now = travel(v, me, r);
      if (now.done)
        return { text: `${ends(r)} is joined for ${points(now.points)}`, way: [] as number[] };
      const room = (left - (spare ? 1 : 0)) * PER_TURN;
      const way = ahead(v, me, r, room);
      if (!way || way.need > room)
        return {
          text: `${ends(r)} is out of reach and costs ${points(r[2])}`,
          way: [] as number[],
        };
      return { text: `${ends(r)} needs ${way.need} more road for ${points(r[2])}`, way: way.roads };
    };
    const routes = hand.map((r) => stand(r));
    const lit = new Set(routes.flatMap((r) => r.way));

    const isFree = (e: unknown): e is number =>
      Number.isInteger(e) &&
      (e as number) >= 0 &&
      (e as number) < v.roads.length &&
      !v.owner[e as number];
    const held = isFree(draft) && v.roads[draft][2] === 1 ? draft : -1;
    const shorts = v.roads.flatMap((r, e) => (r[2] === 1 && !v.owner[e] ? [e] : []));

    const table = miniTable('Map of towns and roads', {
      fuzzy: true,
      chain: true,
      verbs: { claim: ['build', 'take', 'buy', 'get', 'grab', 'connect', 'join', 'link'] },
    });
    v.towns.forEach(([x, y], i) => {
      table.add({ name: v.names[i], x, y, find: v.names[i] });
    });
    const crossing = v.divide.kind === 'river' ? 'bridge' : 'pass';
    const moves: MiniMove[] = [];
    v.roads.forEach(([a, b, len], e) => {
      if (v.owner[e]) return;
      const k = table.add({
        ends: [a, b],
        find: `#${e}`,
        label: road(e),
        ...(e === held ? { on: true as const } : {}),
      });
      if (e === held) return;
      const about: MiniA11y['about'] = [
        len === 2 ? 'long road, takes the whole turn' : 'short road',
        crosses(v.divide, a, b) && `a ${crossing} over the ${v.divide.kind}`,
        lit.has(e) && 'on your way',
      ];
      const to = table.at(k);
      if (len === 2 || shorts.length === 1)
        moves.push({
          to,
          move: ['claim', { roads: [e] }],
          a11y: miniTableWords(`Claim ${road(e)}`, { icon: 'build', about }),
        });
      else if (held >= 0)
        moves.push({
          to,
          move: ['claim', { roads: [held, e] }],
          a11y: miniTableWords(`Claim ${road(e)}`, {
            icon: 'build',
            about: [`with ${road(held)}`, ...about],
          }),
        });
      else
        moves.push({
          to,
          draft: e,
          quick: true,
          news: `${road(e)}. Pick a second short road`,
          a11y: miniTableWords(`Claim ${road(e)}`, { icon: 'build', about }),
        });
    });
    if (held >= 0)
      moves.push(
        miniTableTool(
          `Drop ${road(held)}`,
          { draft: -1, quick: true, news: 'Pick a road' },
          {
            icon: 'undo',
            aliases: ['undo', 'drop it', 'start again', 'other road'],
          },
        ),
      );
    if (v.spare)
      moves.push({
        to: table.at(table.add({ find: 'Spare route', label: 'Spare route' })),
        move: ['claim', { roads: [], spare: true }],
        a11y: miniTableWords('Take on the spare route', {
          icon: 'bid',
          aliases: ['take on spare', 'spare route', 'take the spare', 'fourth route'],
          about: [stand(v.spare, true).text, 'spends this whole turn'],
          caution: `Spends your turn. Unfinished, it costs ${v.spare[2]}`,
        }),
      });

    const { part, cues } = table.done();
    return {
      prompt: held >= 0 ? 'Pick a second short road' : 'Claim one long road or two short ones',
      a11y: miniTableWords(
        `${last}${left === 1 ? 'Your last turn.' : `${left} of ${TURNS} turns left.`}`,
        { about: routes.map((r) => r.text) },
        200,
      ),
      draft: { name: 'first' },
      parts: [part],
      moves,
      cues,
    };
  },
});

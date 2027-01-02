import {
  bestOf,
  flood,
  planTurn,
  type Random,
  routes,
  type Strength,
  territoryGraph,
} from 'zolvery';
import {
  attacks,
  cost,
  held,
  income,
  type March,
  march,
  type Order,
  opener,
  ROUNDS,
  rough,
  type State,
  waysOf,
} from './rules';

interface Sim {
  map: State['map'];
  owner: number[];
  troops: number[];
  left: number;
}

const NOISE: Record<Strength, number> = { easy: 5, medium: 1.5, hard: 0.3 };

export function choose(s: State, strength: Strength, random: Random): Order {
  const me = s.turn;
  const g = { ...waysOf(s.map), cells: territoryGraph(s.map).cells };
  const ts = s.map.territories;
  const counts = Array.from({ length: s.seats }, (_, i) => held(s, i));
  const rival = Math.max(...counts.filter((_, i) => i !== me));
  const roundsLeft = ROUNDS - 1 - s.round;
  const final = roundsLeft === 0;
  const first = opener(s);
  const moved = (w: number) => (w - first + s.seats) % s.seats < (me - first + s.seats) % s.seats;
  const noise = NOISE[strength];
  const jitter = g.cells.map(() => random.next() * noise);
  const careful = strength !== 'easy';

  const judge = (p: Sim) => {
    const n = held(p, me);
    if (n >= s.goal) return 1000 + p.left;
    let v = n * 10 + income(p, me) * Math.min(3, roundsLeft) * 1.6;
    for (const r of s.map.regions) {
      let mine = 0;
      for (const i of r.territories) if (p.owner[i] === me) mine++;
      if (mine < r.territories.length) v += (mine * mine * 3) / r.territories.length;
    }
    const tally = counts.map(() => 0);
    for (const i of g.cells) {
      const o = p.owner[i];
      if (o >= 0) tally[o]++;
      if (o !== me) continue;
      v += jitter[i] + p.troops[i] * (final ? 0.3 : 1.6);
      if (!careful) continue;
      // Troops far from any front are idle, and weak fronts fall.
      let front = false;
      let danger = 0;
      for (const j of g.neighbors(i)) {
        const w = p.owner[j];
        if (w === me) continue;
        front = true;
        if (w >= 0 && !(final && moved(w))) {
          const hit = p.troops[j] + 4 - 1 - p.troops[i] - rough(s.map, j, i);
          if (hit > danger) danger = hit;
        }
      }
      if (!front) v -= (p.troops[i] - 1) * 1.4;
      else if (danger > 0) v -= 2 + Math.min(4, danger * 0.4);
    }
    for (let w = 0; w < s.seats; w++) {
      if (w === me) continue;
      const weight = counts[w] === rival ? 5 : 2.5;
      v -= tally[w] * weight;
      if (tally[w] === 0) v += 6;
      if (careful && !final && tally[w] >= s.goal - 3) v -= (tally[w] - (s.goal - 4)) * 8;
    }
    return v;
  };

  const step = (p: Sim, m: March): Sim => {
    const q = { map: p.map, owner: p.owner.slice(), troops: p.troops.slice(), left: p.left - 1 };
    march(q, m.from, m.to);
    return q;
  };
  const plan = (p: Sim) =>
    planTurn<Sim, March>(p, {
      moves: (q) => (q.left > 0 && held(q, me) < s.goal ? attacks(q, me) : []),
      apply: step,
      score: judge,
      key: (q) => `${q.left}:${q.owner.join(',')}:${q.troops.join(',')}`,
      nodes: strength === 'hard' ? 160 : strength === 'medium' ? 60 : 12,
      depth: strength === 'easy' ? 1 : 3,
      width: 3,
      random,
    });

  const base: Sim = { map: s.map, owner: s.owner, troops: s.troops, left: s.left };
  const mine = g.cells.filter((i) => s.owner[i] === me);
  const foes = g.cells.filter((i) => s.owner[i] !== me);
  const away = routes(g, foes).steps;

  let placed = -1;
  let chosen: { moves: March[]; score: number } | null = null;
  if (s.fresh > 0) {
    const fronts = mine.filter((i) => away[i] === 1);
    const spots = (fronts.length ? fronts : mine)
      .map((i) => {
        const cheapest = Math.min(
          20,
          ...g
            .neighbors(i)
            .filter((j) => s.owner[j] !== me)
            .map((j) => cost(s, i, j)),
        );
        return { i, v: s.troops[i] * 1.5 - cheapest + random.next() * (noise + 1) };
      })
      .sort((a, b) => b.v - a.v)
      .slice(0, strength === 'hard' ? 5 : strength === 'medium' ? 3 : 2);
    for (const { i } of spots) {
      const p = { ...base, troops: s.troops.slice() };
      p.troops[i] += s.fresh;
      const got = plan(p);
      const score = got.score + (ts[i].terrain === 'mountain' ? 0.5 : 0);
      if (!chosen || score > chosen.score) {
        chosen = { moves: got.moves, score };
        placed = i;
      }
    }
  } else chosen = plan(base);

  const out: Order = placed >= 0 ? { place: placed } : {};
  const now: Sim = { ...base, troops: s.troops.slice() };
  if (placed >= 0) now.troops[placed] += s.fresh;
  const moves = chosen!.moves;
  if (moves.length) {
    const m = moves[0];
    return { ...out, from: m.from, to: m.to, ...(moves.length === 1 ? { end: true } : {}) };
  }

  // Nothing worth taking: bring idle troops up to the front.
  if (careful && s.left > 0) {
    const idle = bestOf(
      mine.filter((i) => away[i] > 1 && now.troops[i] > 2),
      (i) => now.troops[i],
    );
    if (idle !== undefined) {
      const reach = flood(g, idle, (j) => s.owner[j] === me).filter((j) => away[j] === 1);
      const to = bestOf(
        reach,
        (j) => {
          const threat = Math.max(
            0,
            ...g
              .neighbors(j)
              .filter((k) => s.owner[k] >= 0 && s.owner[k] !== me)
              .map((k) => s.troops[k]),
          );
          return threat - now.troops[j] * 0.5;
        },
        random,
      );
      if (to !== undefined) return { ...out, from: idle, to, end: true };
    }
  }
  return { ...out, end: true };
}

// Computer players for Branch Line. They see only their own seat's view.
import {
  bestOf,
  deduce,
  type PairClue,
  type Random,
  type Stance,
  type Strength,
  whim,
} from 'zolvery';
import {
  costOf,
  EMPTY,
  ends,
  FAR,
  gap,
  type Net,
  netOf,
  type Reach,
  reach,
  reached,
  type Statement,
  spots,
  TRACK,
  type View,
} from './rules';

export type Act = ['claim', number] | ['lay', number] | ['lift', number] | ['speak', Statement];

const NOISE: Record<Strength, number> = { easy: 1.8, medium: 0.8, hard: 0.4 };
const EAR: Record<Strength, number> = { easy: 0.6, medium: 1, hard: 1.3 };

const seedOf = (v: View) => v.depot * 131 + v.stations[0] * 17 + v.stations[v.stations.length - 1];

/** The cells of the stations needed if `out` is the rival. */
function without(v: View, out: number): number[] {
  const cells: number[] = [];
  for (let i = 0; i < v.claims.length; i++) if (i !== out) cells.push(v.stations[v.claims[i]!]);
  return cells;
}

/** How odd each seat's building looks. */
function conduct(v: View): number[] {
  const heat = v.claims.map(() => 0);
  if (!v.plays.length) return heat;
  const n = netOf({ ...v, track: v.track.map(() => -1) });
  const at = v.claims.map((k) => v.stations[k!]);
  const fields = at.map((c) => field(n, c));
  let line = [n.depot];
  const gaps = () =>
    at.map((c, i) => {
      for (const j of n.near[c]) if (n.ground[j] === TRACK) return 0;
      let g = FAR;
      for (const x of line) for (const j of n.near[x]) if (fields[i][j] < g) g = fields[i][j];
      return g;
    });
  let before = gaps();
  for (const p of v.plays) {
    n.ground[p.cell] = p.from >= 0 ? EMPTY : TRACK;
    if (p.from >= 0) line = line.filter((x) => x !== p.cell);
    else line.push(p.cell);
    const now = gaps();
    if (p.from < 0) {
      let any = false;
      for (let i = 0; i < at.length; i++) if (now[i] < before[i]) any = true;
      if (!any) heat[p.seat] += 1.2;
      // Stopping one short of one's own station.
      else if (before[p.seat] === 1 && now[p.seat] === 1) heat[p.seat] += 0.6;
    } else if (p.from !== p.seat) {
      heat[p.from] += 0.3;
      if (now[p.seat] > before[p.seat]) heat[p.seat] += 1.5;
    }
    before = now;
  }
  return heat;
}

/** For each empty cell, the pieces from there, itself included, to the station on `at`. */
function field(n: Net, at: number): number[] {
  const f = new Array<number>(n.ground.length).fill(FAR);
  const q: number[] = [];
  for (const j of n.near[at])
    if (n.ground[j] === EMPTY) {
      f[j] = 1;
      q.push(j);
    }
  for (let k = 0; k < q.length; k++) {
    const i = q[k];
    const nb = n.near[i];
    for (let d = 0; d < nb.length; d++) {
      const j = nb[d];
      if (n.ground[j] === EMPTY && f[j] === FAR) {
        f[j] = f[i] + 1;
        q.push(j);
      }
    }
  }
  return f;
}

/** The chance, as `me` sees it, that each seat is the rival. */
export function beliefs(v: View, me: number, strength: Strength = 'medium'): number[] {
  const known = (v.claims as number[]).map((k, i) =>
    i === me ? false : v.needed[k] === null ? null : !v.needed[k],
  );
  const ear = EAR[strength];
  const seed = seedOf(v);
  const lean = conduct(v).map((h, i) => h * ear + 0.6 * whim(seed, me, i));
  const pairs: PairClue[] = [];
  v.stances.forEach((s, i) => {
    if (!s || i === me) return;
    // [a, b, neither, onlyB, onlyA, both]
    if (s.kind === 'suspect') pairs.push([i, s.target, 0, 1.3 * ear, 0.3, 0]);
    else pairs.push([i, s.target, 0, -ear, 0, 0]);
  });
  return deduce({ known, count: 1, lean, pairs }).odds;
}

interface World {
  out: number;
  p: number;
  goals: number[];
  cost: number;
  on: boolean[];
}

function world(v: View, n: Net, r: Reach, out: number, p: number): World {
  const goals = without(v, out);
  const route: number[] = [];
  const cost = costOf(n, goals, r, route);
  const on = new Array<boolean>(n.ground.length).fill(false);
  for (const c of route) on[c] = true;
  return { out, p, goals, cost, on };
}

interface Option {
  cell: number;
  lift: boolean;
  left: number;
  /** Track still needed in each world after this move. */
  costs: number[];
  /** Whether the move brings any marked station nearer. */
  helps: boolean;
}

function refine(n: Net, worlds: World[], opts: Option[], score: (o: Option) => number): Option[] {
  const ranked = opts.map((o) => ({ o, s: score(o) })).sort((a, b) => b.s - a.s);
  // Fewer candidates when there are many worlds to weigh.
  const top = ranked.slice(0, worlds.length > 3 ? 3 : 4).map((x) => x.o);
  for (const o of top) {
    if (o.lift) continue;
    n.ground[o.cell] = TRACK;
    const after = reach(n);
    o.costs = worlds.map((w) => costOf(n, w.goals, after));
    n.ground[o.cell] = EMPTY;
  }
  return top;
}

function options(v: View, me: number, n: Net, r: Reach, worlds: World[]): Option[] {
  const open = (v.claims as number[]).map((k) => v.stations[k]).filter((c) => !reached(n, c));
  const fields = open.map((c) => field(n, c));
  const gaps = open.map((c) => gap(n, r, c));
  const out: Option[] = [];
  for (const cell of spots(n)) {
    let helps = false;
    for (let i = 0; i < open.length; i++) if (fields[i][cell] === gaps[i]) helps = true;
    const costs = worlds.map((w) => {
      if (w.on[cell]) return w.cost - 1;
      for (let i = 0; i < open.length; i++)
        if (fields[i][cell] === gaps[i] && w.goals.includes(open[i]))
          return gaps[i] === 1 && w.cost === 1 ? 0 : w.cost - 0.5;
      return w.cost;
    });
    out.push({ cell, lift: false, left: v.left - 1, costs, helps });
  }
  if (!v.lifted[me])
    for (const cell of ends(v, v.plays).slice(0, 4)) {
      n.ground[cell] = EMPTY;
      const after = reach(n);
      const costs = worlds.map((w) => costOf(n, w.goals, after));
      n.ground[cell] = TRACK;
      out.push({ cell, lift: true, left: v.left + 1, costs, helps: false });
    }
  return out;
}

const act = (o: Option): Act => [o.lift ? 'lift' : 'lay', o.cell];

/** The builder the rival would have the table doubt. */
function scapegoat(v: View, me: number, n: Net, r: Reach): number {
  const seed = seedOf(v);
  const open: number[] = [];
  for (let i = 0; i < v.claims.length; i++)
    if (i !== me && !reached(n, v.stations[v.claims[i]!])) open.push(i);
  return (
    bestOf(open, (i) => {
      let s = whim(seed, me, i) * 2 + gap(n, r, v.stations[v.claims[i]!]) * 0.3;
      for (const st of v.stances) if (st?.kind === 'suspect' && st.target === i) s += 1;
      return s;
    }) ?? -1
  );
}

function meddle(v: View, me: number, strength: Strength, random: Random): Act {
  const n = netOf(v);
  const r = reach(n);
  const goat = scapegoat(v, me, n, r);
  const truth = world(v, n, r, me, 1);
  const cover = goat < 0 ? truth : world(v, n, r, goat, 1);
  const slack = v.left - truth.cost;
  const bold = slack < 0 || v.left <= v.roles.length || truth.cost <= 2;
  const score = (o: Option) => {
    const c = o.costs[0];
    if (c <= 0) return -1000;
    if (o.left <= 0) return 1000;
    const harm = slack - (o.left - c);
    const looks = Math.min(0, cover.cost - o.costs[1] - (o.lift ? -1 : 1));
    let s = bold ? harm * 3 + looks + (o.left < c ? 2 : 0) : harm * 2 + looks * 2.5;
    if (!bold && !o.lift && !o.helps) s -= 1.5;
    if (o.lift) s -= 1 + (bold ? 0 : 1);
    return s;
  };
  const pick = bestOf(
    refine(n, [truth, cover], options(v, me, n, r, [truth, cover]), score),
    (o) => score(o) + random.next() * NOISE[strength],
    random,
  )!;
  return act(pick);
}

function build(v: View, me: number, strength: Strength, random: Random): Act {
  const n = netOf(v);
  const r = reach(n);
  const odds = beliefs(v, me, strength);
  const worlds: World[] = [];
  let sum = 0;
  for (let i = 0; i < odds.length; i++)
    if (odds[i] > 0.03) {
      worlds.push(world(v, n, r, i, odds[i]));
      sum += odds[i];
    }
  const score = (o: Option) => {
    let s = 0;
    for (let i = 0; i < worlds.length; i++) {
      const c = o.costs[i];
      const slack = o.left - c;
      let val = c <= 0 ? 12 : slack >= 0 ? 6 + Math.min(slack, 4) : slack * 1.5 - 2;
      if (o.left <= 0 && c > 0) val = -10;
      s += (worlds[i].p / sum) * val;
    }
    if (o.lift) s -= 1;
    return s;
  };
  const pick = bestOf(
    refine(n, worlds, options(v, me, n, r, worlds), score),
    (o) => score(o) + random.next() * NOISE[strength],
    random,
  )!;
  return act(pick);
}

function say(v: View, me: number, random: Random): Act {
  let stance: Stance | null = null;
  const claims = v.claims as number[];
  if (v.roles[me] === 'rival') {
    const accuser = v.stances.findIndex((s) => s?.kind === 'suspect' && s.target === me);
    if (accuser >= 0 && random.next() < 0.8) stance = { kind: 'suspect', target: accuser };
    else if (random.next() < 0.8) {
      const n = netOf(v);
      const goat = scapegoat(v, me, n, reach(n));
      if (random.next() < 0.5) {
        const others = claims.map((_, i) => i).filter((i) => i !== me);
        stance = { kind: 'trust', target: random.pick(others) };
      } else if (goat >= 0) stance = { kind: 'suspect', target: goat };
    }
  } else {
    const seen = claims.findIndex((k, i) => i !== me && v.needed[k] !== null);
    if (seen >= 0) stance = { kind: v.needed[claims[seen]] ? 'trust' : 'suspect', target: seen };
  }
  return ['speak', { stance }];
}

export function choose(v: View, me: number, strength: Strength, random: Random): Act {
  if (v.phase === 'claim') return ['claim', v.mine];
  if (v.phase === 'talk') return say(v, me, random);
  return v.roles[me] === 'rival' ? meddle(v, me, strength, random) : build(v, me, strength, random);
}

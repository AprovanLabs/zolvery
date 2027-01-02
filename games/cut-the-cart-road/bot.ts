import { type Random, type Strength, search, WIN } from 'zolvery';
import { builds, type Ground, groundOf, RIDE, type State, TURNS } from './rules';

/** What a bot values, in points. */
export interface Style {
  /** Share of the points villages will still pay. */
  keep: number;
  /** Each step nearer a free village than the rival. */
  race: number;
  /** Each empty territory nearer to this side's road. */
  room: number;
  /** Each step the rider is from rival road. */
  hunt: number;
  /** Share of the points a reachable cut would cost. */
  guard: number;
  /** Leaning toward riding over building. */
  ride?: number;
  /** The same, in the first six turns only. */
  early?: number;
  /** Leaning toward road that joins two of one's own. */
  loop?: number;
}

export interface Level {
  nodes: number;
  depth: number;
  width: number;
  /** Random points added to each opening choice. */
  noise: number;
  /** Chance of playing without looking for a reply. */
  slip?: number;
}

export const LEVELS: Record<Strength, Level> = {
  easy: { nodes: 60, depth: 2, width: 8, noise: 5, slip: 0.4 },
  medium: { nodes: 200, depth: 4, width: 8, noise: 2 },
  hard: { nodes: 1200, depth: 12, width: 10, noise: 0.4 },
};

export const STYLE: Style = { keep: 0.7, race: 0.4, room: 0.3, hunt: 0.4, guard: 0.6 };

/** Inside `WIN`, so the margin still counts once a game is decided. */
const DECIDED = WIN * 0.6;

interface Pos {
  road: Int8Array;
  riders: Int8Array;
  made: number;
  /** The first seat's lead. */
  lead: number;
  bias: number;
}

/** A move inside the search: a territory to build on, `RIDE_TO` more to ride there, or -1 to pass. */
const RIDE_TO = 64;

/** The same reach as `rides`, without keeping the way. */
function reach(g: Ground, road: Int8Array, riders: Int8Array, seat: number, d: Int8Array) {
  const foe = 1 - seat;
  const from = riders[seat];
  const block = riders[foe];
  const home = g.homes[foe];
  d.fill(99);
  d[from] = 0;
  for (let x = 0; x < RIDE; x++)
    for (let u = 0; u < g.size; u++) {
      if (d[u] !== x || (x > 0 && (g.high[u] || road[u] === foe))) continue;
      const near = g.near[u];
      const cost = g.cost[u];
      for (let e = 0; e < near.length; e++) {
        const v = near[e];
        const y = x + cost[e];
        if (y <= RIDE && y < d[v] && v !== block && v !== home) d[v] = y;
      }
    }
}

/** Removes `at` and whatever it held on to `seat`'s home. Returns the villages lost. */
function sever(
  g: Ground,
  road: Int8Array,
  seat: number,
  at: number,
  q: Int8Array,
  seen: Uint8Array,
) {
  let lost = g.village[at] ? 1 : 0;
  road[at] = -1;
  // One neighbor left on the road means nothing else hangs on it.
  const around = g.near[at];
  let links = 0;
  for (let e = 0; e < around.length; e++) if (road[around[e]] === seat) links++;
  if (links < 2) return lost;
  seen.fill(0);
  const home = g.homes[seat];
  seen[home] = 1;
  q[0] = home;
  let n = 1;
  for (let k = 0; k < n; k++) {
    const near = g.near[q[k]];
    for (let e = 0; e < near.length; e++) {
      const j = near[e];
      if (!seen[j] && road[j] === seat) {
        seen[j] = 1;
        q[n++] = j;
      }
    }
  }
  for (let i = 0; i < g.size; i++)
    if (road[i] === seat && !seen[i]) {
      road[i] = -1;
      if (g.village[i]) lost++;
    }
  return lost;
}

export function choose(
  s: State,
  strength: Strength,
  random: Random,
  style: Style = STYLE,
  level: Level = LEVELS[strength],
): [kind: 'build' | 'ride', at: number] {
  const g = groundOf(s);
  const n = g.size;
  const me = s.turn;
  const sign = me ? -1 : 1;
  const d = new Int8Array(n);
  const w = new Int8Array(n);
  const q = new Int8Array(n);
  const seen = new Uint8Array(n);
  const scratch = new Int8Array(n);
  const V = g.villages;

  const moves = (p: Pos) => {
    const seat = p.made & 1;
    const out = builds(g, p, seat);
    reach(g, p.road, p.riders, seat, d);
    for (let i = 0; i < n; i++) if (d[i] > 0 && d[i] <= RIDE) out.push(RIDE_TO + i);
    return out.length ? out : [-1];
  };

  const root: Pos = {
    road: Int8Array.from(s.road),
    riders: Int8Array.from(s.riders),
    made: s.made,
    lead: s.scores[0] - s.scores[1],
    bias: 0,
  };
  const tell = (m: number): ['build' | 'ride', number] =>
    m >= RIDE_TO ? ['ride', m - RIDE_TO] : ['build', m];
  const first = moves(root);
  if (first.length === 1) return tell(first[0]);
  const noise = new Float64Array(RIDE_TO * 2);
  const lean = (m: number) => {
    if (m >= RIDE_TO) return (style.ride ?? 0) + (s.made < 12 ? (style.early ?? 0) : 0);
    if (!style.loop) return 0;
    return g.near[m].filter((j) => s.road[j] === me).length > 1 ? style.loop : 0;
  };
  for (const m of first) noise[m] = random.next() * level.noise + lean(m);

  /** Steps from `seat`'s road to `t`. */
  const gapTo = (road: Int8Array, seat: number, t: number) => {
    let best = 9;
    const row = t * n;
    for (let i = 0; i < n; i++)
      if (road[i] === seat && g.far[row + i] < best) best = g.far[row + i];
    return best;
  };

  /** Villages `seat` could take from the rival with one cut. */
  const threat = (p: Pos, seat: number) => {
    const foe = 1 - seat;
    reach(g, p.road, p.riders, seat, d);
    let most = 0;
    for (let i = 0; i < n; i++)
      if (d[i] <= RIDE && p.road[i] === foe) {
        scratch.set(p.road);
        const lost = sever(g, scratch, foe, i, q, seen);
        if (lost > most) most = lost;
      }
    return most;
  };

  const judge = (p: Pos) => {
    // Ties go to the second seat.
    const edge = p.lead - 0.5;
    if (p.made >= TURNS) return sign * ((edge > 0 ? DECIDED : -DECIDED) + edge) + p.bias;
    const road = p.road;
    const rest = TURNS - p.made;
    const f = rest / TURNS;
    const next = p.made & 1;
    // Turns each seat still has.
    const t0 = (rest + (next === 0 ? 1 : 0)) >> 1;
    const t1 = rest - t0;
    let v = edge;
    for (let k = 0; k < V.length; k++) {
      const t = V[k];
      const o = road[t];
      if (o === 0) v += style.keep * t0;
      else if (o === 1) v -= style.keep * t1;
      else v += style.race * (gapTo(road, 1, t) - gapTo(road, 0, t)) * f;
    }
    if (style.room) {
      let c = 0;
      for (let i = 0; i < n; i++) {
        if (road[i] >= 0) {
          d[i] = 0;
          w[i] = road[i];
          q[c++] = i;
        } else d[i] = -1;
      }
      let r = 0;
      for (let k = 0; k < c; k++) {
        const u = q[k];
        if (d[u] > 0) r += w[u] === 0 ? 1 : w[u] === 1 ? -1 : 0;
        const near = g.near[u];
        for (let e = 0; e < near.length; e++) {
          const j = near[e];
          if (d[j] < 0) {
            d[j] = d[u] + 1;
            w[j] = w[u];
            q[c++] = j;
          } else if (d[j] === d[u] + 1 && w[j] !== w[u]) w[j] = 2;
        }
      }
      v += style.room * r * f;
    }
    if (style.hunt)
      for (let seat = 0; seat < 2; seat++) {
        let best = 6;
        const row = p.riders[seat] * n;
        const home = g.homes[1 - seat];
        for (let i = 0; i < n; i++)
          if (road[i] === 1 - seat && i !== home && g.far[row + i] < best) best = g.far[row + i];
        v += (seat ? 1 : -1) * best * style.hunt * f;
      }
    if (style.guard) {
      // The side to move can strike now. The other side's threat counts for less.
      const a = threat(p, 0) * t1 * (next === 0 ? 1 : 0.5);
      const b = threat(p, 1) * t0 * (next === 1 ? 1 : 0.5);
      v += style.guard * (a - b);
    }
    return sign * v + p.bias;
  };

  const apply = (p: Pos, m: number): Pos => {
    const seat = p.made & 1;
    let road = p.road;
    let riders = p.riders;
    if (m >= RIDE_TO) {
      const at = m - RIDE_TO;
      riders = riders.slice();
      riders[seat] = at;
      if (road[at] === 1 - seat) {
        road = road.slice();
        sever(g, road, 1 - seat, at, q, seen);
      }
    } else if (m >= 0) {
      road = road.slice();
      road[m] = seat;
    }
    let pay = 0;
    for (let k = 0; k < V.length; k++) if (road[V[k]] === seat) pay++;
    return {
      road,
      riders,
      made: p.made + 1,
      lead: p.lead + (seat ? -pay : pay),
      bias: p === root && m >= 0 ? noise[m] : p.bias,
    };
  };

  const order = (p: Pos, m: number) => {
    if (m < 0) return 0;
    const seat = p.made & 1;
    const foe = 1 - seat;
    if (m >= RIDE_TO) {
      const at = m - RIDE_TO;
      if (p.road[at] === foe) {
        scratch.set(p.road);
        return 4 + 4 * sever(g, scratch, foe, at, q, seen);
      }
      // Rides that close in on rival road come first.
      let best = 6;
      const row = at * n;
      for (let i = 0; i < n; i++)
        if (p.road[i] === foe && i !== g.homes[foe] && g.far[row + i] < best) best = g.far[row + i];
      return 1 - best * 0.5;
    }
    if (g.village[m]) return 10;
    let best = 6;
    for (let k = 0; k < V.length; k++) {
      const t = V[k];
      if (p.road[t] < 0 && g.far[t * n + m] < best) best = g.far[t * n + m];
    }
    return 5 - best;
  };

  return tell(
    search<Pos, number>(root, {
      seat: me,
      turn: (p) => p.made & 1,
      moves: (p) => (p === root ? first : moves(p)),
      apply,
      over: (p) => p.made >= TURNS,
      score: judge,
      order,
      nodes: level.nodes,
      depth: level.slip && random.next() < level.slip ? 1 : level.depth,
      width: level.width,
      random,
    }).move!,
  );
}

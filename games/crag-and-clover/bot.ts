import { type Random, type Strength, search, WIN } from 'zolvery';
import { type Ground, groundOf, open, type State, TURNS, takes } from './rules';

/** What a bot values beyond points, in points. */
export interface Style {
  /** Each step of height held early on. */
  high: number;
  /** Each point of empty land nearer to this side than to the other. */
  room: number;
  /** Leaning toward claiming a meadow, a hill, or a crag. */
  lean?: readonly number[];
  /** Leaning toward claims away from one's own land. */
  leap?: number;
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
  easy: { nodes: 80, depth: 2, width: 8, noise: 4, slip: 0.45 },
  medium: { nodes: 300, depth: 3, width: 8, noise: 2.5 },
  hard: { nodes: 2000, depth: 12, width: 10, noise: 0.3 },
};

export const STYLE: Style = { high: 0.5, room: 0.6 };

interface Pos {
  owner: Int8Array;
  made: number;
  /** The first seat's lead. */
  lead: number;
  bias: number;
  stuck: number;
}

/** How much nearer empty land is worth to the first seat than to the second. */
function nearer(g: Ground, owner: Int8Array, d: Int8Array, w: Int8Array, q: Int8Array) {
  let n = 0;
  for (let i = 0; i < g.size; i++) {
    if (owner[i] >= 0) {
      d[i] = 0;
      w[i] = owner[i];
      q[n++] = i;
    } else d[i] = -1;
  }
  let v = 0;
  for (let k = 0; k < n; k++) {
    const u = q[k];
    if (d[u] > 0) v += w[u] === 0 ? g.worth[u] : w[u] === 1 ? -g.worth[u] : 0;
    const near = g.near[u];
    for (let e = 0; e < near.length; e++) {
      const j = near[e];
      if (d[j] < 0) {
        d[j] = d[u] + 1;
        w[j] = w[u];
        q[n++] = j;
      } else if (d[j] === d[u] + 1 && w[j] !== w[u]) w[j] = 2;
    }
  }
  return v;
}

export function choose(
  s: State,
  strength: Strength,
  random: Random,
  style: Style = STYLE,
  level: Level = LEVELS[strength],
): number {
  const g = groundOf(s);
  const me = s.turn;
  const first = open(g, s.owner, me);
  if (first.length === 1) return first[0];
  const owner = Int8Array.from(s.owner);
  let lead = 0;
  for (let i = 0; i < g.size; i++) if (owner[i] >= 0) lead += owner[i] ? -g.worth[i] : g.worth[i];
  const root: Pos = { owner, made: s.made, lead, bias: 0, stuck: 0 };
  const noise = new Float64Array(g.size);
  for (const i of first) {
    let v = random.next() * level.noise;
    if (style.lean) v += style.lean[g.height[i]];
    if (style.leap && !g.near[i].some((j) => owner[j] === me)) v += style.leap;
    noise[i] = v;
  }
  const d = new Int8Array(g.size);
  const w = new Int8Array(g.size);
  const q = new Int8Array(g.size);
  const sign = me ? -1 : 1;

  const judge = (p: Pos) => {
    // Ties go to the first seat.
    const edge = p.lead + 0.5;
    if (p.made >= TURNS) return sign * ((edge > 0 ? WIN : -WIN) + edge) + p.bias;
    const f = (TURNS - p.made) / TURNS;
    let v = edge;
    let extra = 0;
    const o = p.owner;
    for (let i = 0; i < g.size; i++) {
      if (o[i] < 0) continue;
      const x = style.high * g.height[i];
      extra += o[i] ? -x : x;
    }
    if (style.room) extra += style.room * nearer(g, o, d, w, q);
    v += extra * f;
    return sign * v + p.bias;
  };

  return search<Pos, number>(root, {
    seat: me,
    turn: (p) => p.made & 1,
    moves: (p) => {
      if (p === root) return first;
      const list = open(g, p.owner, p.made & 1);
      return list.length ? list : [-1];
    },
    apply: (p, at) => {
      const seat = p.made & 1;
      if (at < 0) return { ...p, made: p.stuck ? TURNS : p.made + 1, stuck: 1 };
      const o = p.owner.slice();
      const took = takes(g, o, seat, at);
      let gain = g.worth[at];
      o[at] = seat;
      for (let k = 0; k < took.length; k++) {
        o[took[k]] = seat;
        gain += 2 * g.worth[took[k]];
      }
      return {
        owner: o,
        made: p.made + 1,
        lead: p.lead + (seat ? -gain : gain),
        bias: p === root ? noise[at] : p.bias,
        stuck: 0,
      };
    },
    over: (p) => p.made >= TURNS,
    score: judge,
    order: (p, at) => {
      if (at < 0) return 0;
      const took = takes(g, p.owner, p.made & 1, at);
      let v = g.worth[at] + g.height[at] * 0.5;
      for (let k = 0; k < took.length; k++) v += 2 * g.worth[took[k]];
      return v;
    },
    nodes: level.nodes,
    depth: level.slip && random.next() < level.slip ? 1 : level.depth,
    width: level.width,
    random,
  }).move!;
}

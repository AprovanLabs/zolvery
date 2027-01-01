import { bestOf, type Random, type Strength, sample, without } from 'zolvery';
import {
  ARMY,
  apply,
  depth,
  distances,
  FLAG,
  fight,
  HIDDEN,
  HOME,
  type Layout,
  legalMoves,
  NEAR,
  piece,
  QUIET_LIMIT,
  rankOf,
  type Step,
  shuffleLayout,
  sideOf,
  TRAP,
  type View,
  walks,
  walled,
} from './rules';

const WORTH = [0, 2.5, 2.7, 4.2, 6.3, 9, 12.3, 3, 0];
const WON = 150;

/** What `me` knows about the other side's hidden pieces. */
export function belief(v: View, me: number) {
  const them = 1 - me;
  let pool = ARMY.slice();
  for (const r of v.lost[them]) pool = without(pool, r);
  const hidden: number[] = [];
  const knownTraps: number[] = [];
  for (let i = 0; i < 36; i++) {
    const p = v.board[i];
    if (p <= 0 || sideOf(p) !== them) continue;
    const r = rankOf(p);
    if (r === HIDDEN) hidden.push(i);
    else {
      pool = without(pool, r);
      if (r === TRAP) knownTraps.push(i);
    }
  }
  const still = hidden.filter((i) => !v.steps[i]);
  const back = still.filter((i) => depth(them, i) === 0);
  return { pool, hidden, still, back, traps: pool.filter((r) => r === TRAP).length, knownTraps };
}

type Belief = ReturnType<typeof belief>;

function weighted(cells: number[], weight: (i: number) => number, random: Random) {
  let total = 0;
  const w = cells.map((i) => {
    const x = weight(i);
    total += x;
    return x;
  });
  let t = random.next() * total;
  for (let k = 0; k < cells.length; k++) {
    t -= w[k];
    if (t <= 0) return cells[k];
  }
  return cells[cells.length - 1];
}

/** One guess at the whole board. `sharp` reads where people tend to hide things. */
function guess(v: View, me: number, b: Belief, far: number[], sharp: boolean, random: Random) {
  const them = 1 - me;
  const board = v.board.slice();
  const guarded = (i: number) => {
    let n = 0;
    for (const j of NEAR[i]) if (b.still.includes(j) || b.knownTraps.includes(j)) n++;
    return n / NEAR[i].length;
  };
  const flag = sharp
    ? weighted(
        b.back,
        (i) => 0.4 + guarded(i) * 2 + (b.knownTraps.some((t) => far[t * 36 + i] === 1) ? 2 : 0),
        random,
      )
    : random.pick(b.back);
  board[flag] = piece(them, FLAG);
  let left = b.still.filter((i) => i !== flag);
  const home = HOME[them].map((i) => (i === flag ? FLAG : b.knownTraps.includes(i) ? TRAP : 0));
  for (let n = 0; n < b.traps; n++) {
    const fits = left.filter((i) => {
      const k = HOME[them].indexOf(i);
      home[k] = TRAP;
      const shut = walled(home);
      home[k] = 0;
      return !shut;
    });
    const from = fits.length ? fits : left;
    const t = sharp
      ? weighted(from, (i) => (far[i * 36 + flag] === 1 ? 4 : 1), random)
      : random.pick(from);
    home[HOME[them].indexOf(t)] = TRAP;
    board[t] = piece(them, TRAP);
    left = left.filter((i) => i !== t);
  }
  const ranks = random.shuffle(b.pool.filter(walks));
  const rest = b.hidden.filter((i) => rankOf(board[i]) === HIDDEN);
  if (sharp) {
    // Pieces that march out early are more often strong.
    rest.sort((x, y) => v.steps[y] - v.steps[x]);
    for (const i of rest) {
      let k = 0;
      if (v.steps[i] >= 2 && ranks.length > 1 && random.next() < 0.5 && ranks[1] > ranks[0]) k = 1;
      board[i] = piece(them, ranks[k]);
      ranks.splice(k, 1);
    }
  } else for (let k = 0; k < rest.length; k++) board[rest[k]] = piece(them, ranks[k]);
  return board;
}

/** How good the board is for `me` with `turn` to move. */
function evaluate(b: number[], far: number[], me: number, turn: number) {
  let v = 0;
  let f0 = -1;
  let f1 = -1;
  for (let i = 0; i < 36; i++) {
    if (b[i] === FLAG) f0 = i;
    else if (b[i] === 16 + FLAG) f1 = i;
  }
  if (f0 < 0) return me === 0 ? -WON : WON;
  if (f1 < 0) return me === 1 ? -WON : WON;
  let n0 = 0;
  let n1 = 0;
  let near0 = 12;
  let near1 = 12;
  let sum0 = 0;
  let sum1 = 0;
  let threat = 0;
  for (let i = 0; i < 36; i++) {
    const p = b[i];
    if (p <= 0) continue;
    const r = p & 15;
    const s = p >> 4;
    if (r === FLAG) continue;
    const sign = s ? -1 : 1;
    v += sign * WORTH[r];
    if (r === TRAP) continue;
    const d = far[i * 36 + (s ? f0 : f1)];
    if (s) {
      n1++;
      sum1 += d;
      if (d < near1) near1 = d;
    } else {
      n0++;
      sum0 += d;
      if (d < near0) near0 = d;
    }
    if (d <= 3) v += sign * (4 - d) * (4 - d) * 0.5;
    if (s === turn) {
      const near = NEAR[i];
      for (let k = 0; k < near.length; k++) {
        const q = b[near[k]];
        if (q <= 0 || q >> 4 === s) continue;
        const t = q & 15;
        if (fight(r, t) > 0) {
          const gain = t === FLAG ? WON / 2 : WORTH[t] * 0.6;
          if (gain > threat) threat = gain;
        }
      }
    }
  }
  if (!n0) return me === 0 ? -WON : WON;
  if (!n1) return me === 1 ? -WON : WON;
  v += (near1 - near0) * 0.8 + (sum1 / n1 - sum0 / n0) * 0.2;
  v += turn ? -threat : threat;
  return me ? -v : v;
}

/** The score after the other side's best answer. */
function answer(b: number[], far: number[], me: number) {
  let worst = Infinity;
  for (let i = 0; i < 36; i++) {
    const p = b[i];
    if (p <= 0 || p >> 4 === me || (p & 15) > 6) continue;
    const near = NEAR[i];
    for (let k = 0; k < near.length; k++) {
      const j = near[k];
      const q = b[j];
      if (q < 0 || (q && q >> 4 !== me)) continue;
      apply(b, i, j);
      const v = evaluate(b, far, me, me);
      b[i] = p;
      b[j] = q;
      if (v < worst) worst = v;
    }
  }
  return worst === Infinity ? WON : worst;
}

/** The score after `me`'s best follow-up. */
function follow(b: number[], far: number[], me: number, cap: number) {
  let best = -Infinity;
  for (let i = 0; i < 36; i++) {
    const p = b[i];
    if (p <= 0 || p >> 4 !== me || (p & 15) > 6) continue;
    const near = NEAR[i];
    for (let k = 0; k < near.length; k++) {
      const j = near[k];
      const q = b[j];
      if (q < 0 || (q && q >> 4 === me)) continue;
      apply(b, i, j);
      const v = evaluate(b, far, me, 1 - me);
      b[i] = p;
      b[j] = q;
      if (v > best) {
        best = v;
        if (best >= cap) return best;
      }
    }
  }
  return best === -Infinity ? -WON : best;
}

/** Like `answer`, looking one move further along the likeliest answers. */
function deeper(b: number[], far: number[], me: number) {
  const tries: [number, number, number][] = [];
  for (let i = 0; i < 36; i++) {
    const p = b[i];
    if (p <= 0 || p >> 4 === me || (p & 15) > 6) continue;
    for (const j of NEAR[i]) {
      const q = b[j];
      if (q < 0 || (q && q >> 4 !== me)) continue;
      apply(b, i, j);
      const v = evaluate(b, far, me, me);
      b[i] = p;
      b[j] = q;
      if (v <= -WON) return v;
      tries.push([v, i, j]);
    }
  }
  if (!tries.length) return WON;
  tries.sort((x, y) => x[0] - y[0]);
  let worst = Infinity;
  for (let k = 0; k < tries.length && k < 5; k++) {
    const [, i, j] = tries[k];
    const p = b[i];
    const q = b[j];
    apply(b, i, j);
    const v = follow(b, far, me, worst);
    b[i] = p;
    b[j] = q;
    if (v < worst) worst = v;
  }
  return worst;
}

export function arrange(strength: Strength, random: Random): Layout {
  return shuffleLayout(random, strength === 'easy' ? 0.4 : strength === 'medium' ? 0.8 : 1);
}

const WORLDS = { easy: 3, medium: 5, hard: 10 };
const NOISE = { easy: 5, medium: 2, hard: 0.3 };

export function choose(v: View, strength: Strength, random: Random): Step {
  const me = v.turn;
  const moves = legalMoves(v.board, me);
  if (moves.length === 1) return moves[0];
  if (strength === 'easy' && random.next() < 0.15) return random.pick(moves);
  const b = belief(v, me);
  const far = distances(v.board);
  const mine = v.recent.find((m) => m.by === me);
  const late = v.quiet / QUIET_LIMIT;
  const worlds = Array.from({ length: b.hidden.length ? WORLDS[strength] : 1 }, () =>
    guess(v, me, b, far, strength === 'hard', random),
  );

  const bias = new Map<Step, number>();
  for (const m of moves) {
    let k = random.next() * NOISE[strength];
    // Fighting gives away a hidden rank, and breaks a stall.
    if (v.board[m.to]) k += late * late * 8 - (v.shown[m.from] ? 0 : 0.4);
    else if (mine && mine.to === m.from && mine.from === m.to) k -= 1;
    bias.set(m, k);
  }

  const rank = (list: Step[], look: (b: number[], me: number) => number, count: number) => {
    let n = 0;
    return sample<number[], Step>({
      moves: list,
      random,
      nodes: list.length * count,
      world: () => worlds[n++],
      playout: (board, m) => {
        const a = board[m.from];
        const d = board[m.to];
        apply(board, m.from, m.to);
        const score = d && rankOf(d) === FLAG ? WON : look(board, me);
        board[m.from] = a;
        board[m.to] = d;
        return score + bias.get(m)!;
      },
    }).ranked;
  };

  if (strength === 'easy')
    return rank(moves, (w, s) => evaluate(w, far, s, 1 - s), worlds.length)[0].move;
  const ranked = rank(moves, (w, s) => answer(w, far, s), worlds.length);
  if (strength !== 'hard' || ranked[0].score >= WON - 1) return ranked[0].move;
  const close = ranked.filter((r, k) => k < 5 && r.score > ranked[0].score - 12).map((r) => r.move);
  if (close.length < 2) return close[0];
  const deep = rank(close, (w, s) => deeper(w, far, s), Math.min(worlds.length, 6));
  return bestOf(deep, (r) => r.score + ranked.find((x) => x.move === r.move)!.score)!.move;
}

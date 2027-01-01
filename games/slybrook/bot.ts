import type { Random, Strength } from 'zolvery';
import { fieldsLeft, lockedGate, netOf, type State, seatsOf, TURNS } from './rules';

interface Pos {
  cfg: number;
  owner: Uint8Array;
  left: number[];
  scores: number[];
  played: number;
  lock: number;
}

/** Plots are numbered from here up in the bot's moves. Gates come first. */
const PLOT = 64;

const LEVELS: Record<Strength, { tries: number; noise: number; slip: number; rounds: number }> = {
  easy: { tries: 0, noise: 1.6, slip: 0.25, rounds: 0 },
  medium: { tries: 4, noise: 0.6, slip: 0.1, rounds: 2 },
  hard: { tries: 6, noise: 0.05, slip: 0, rounds: 5 },
};

export function choose(s: State, strength: Strength, random: Random): ['flip' | 'plant', number] {
  const level = LEVELS[strength] ?? LEVELS.medium;
  const net = netOf(s.valley);
  const forks = net.forks;
  const F = forks.length;
  const n = seatsOf(s);
  const me = s.turn;
  const plots = s.valley.plots;
  const P = plots.length;
  const total = TURNS * n;

  const bit = new Int8Array(net.size);
  forks.forEach((f, k) => {
    bit[f] = k;
  });
  const odds = net.odds().channels;
  const safe = plots.map(([e]) => odds[e]);
  const cache = new Map<number, Uint8Array>();
  const wet = (cfg: number) => {
    let w = cache.get(cfg);
    if (!w) {
      const on = new Uint8Array(net.edgeCount);
      for (const e of net.flow((p, out) => out[(cfg >> bit[p]) & 1])) on[e] = 1;
      w = new Uint8Array(P);
      for (let i = 0; i < P; i++) w[i] = on[plots[i][0]];
      cache.set(cfg, w);
    }
    return w;
  };

  let cfg = 0;
  forks.forEach((f, k) => {
    if (s.gates[f]) cfg |= 1 << k;
  });
  const root: Pos = {
    cfg,
    owner: Uint8Array.from(s.owner),
    left: s.scores.map((_, i) => fieldsLeft(s, i)),
    scores: s.scores.slice(),
    played: s.played,
    lock: forks.indexOf(lockedGate(s)),
  };

  const rival = 0.8 / (n - 1);
  const g = [0, 0, 0, 0];
  const tally = (owner: Uint8Array, w: Uint8Array) => {
    g[0] = g[1] = g[2] = g[3] = 0;
    for (let i = 0; i < P; i++) if (w[i] && owner[i]) g[owner[i] - 1]++;
  };
  const value = (seat: number) => {
    let v = g[seat];
    for (let i = 0; i < n; i++) if (i !== seat) v -= g[i] * rival;
    return v;
  };

  /** Scores every sensible move one step ahead. */
  const weigh = (p: Pos, noise: number, out: number[] | null, vals: number[] | null) => {
    const seat = p.played % n;
    const w = wet(p.cfg);
    tally(p.owner, w);
    const now = value(seat);
    const key = g[0] + g[1] * 8 + g[2] * 64 + g[3] * 512;
    let best = -1;
    let top = -Infinity;
    const offer = (m: number, v: number) => {
      v += random.next() * noise;
      if (out) {
        out.push(m);
        vals!.push(v);
      }
      if (v > top) {
        top = v;
        best = m;
      }
    };
    for (let k = 0; k < F; k++) {
      if (k === p.lock) continue;
      tally(p.owner, wet(p.cfg ^ (1 << k)));
      if (g[0] + g[1] * 8 + g[2] * 64 + g[3] * 512 !== key) offer(k, value(seat));
    }
    if (p.left[seat] > 0) {
      const ahead = Math.floor((total - p.played - 1) / n);
      const pull = Math.min(0.8, ahead * 0.25);
      let prev = -1;
      for (let i = 0; i < P; i++) {
        if (p.owner[i] || plots[i][0] === prev) continue;
        prev = plots[i][0];
        offer(PLOT + i, now + (w[i] ? 1 + pull : 0) + safe[i] * (ahead ? 1.2 : 0));
      }
    }
    if (best < 0) {
      // Nothing changes the harvest, so turn some other gate.
      for (let k = 0; k < F; k++) if (k !== p.lock) offer(k, 0);
    }
    return best;
  };

  const apply = (p: Pos, m: number) => {
    const seat = p.played % n;
    if (m >= PLOT) {
      p.owner[m - PLOT] = seat + 1;
      p.left[seat]--;
      p.lock = -1;
    } else {
      p.cfg ^= 1 << m;
      p.lock = m;
    }
    tally(p.owner, wet(p.cfg));
    p.scores[seat] += g[seat];
    p.played++;
  };
  const copy = (p: Pos): Pos => ({
    ...p,
    owner: p.owner.slice(),
    left: p.left.slice(),
    scores: p.scores.slice(),
  });

  const moves: number[] = [];
  const vals: number[] = [];
  weigh(root, level.noise, moves, vals);
  const ranked = moves
    .map((_, i) => i)
    .sort((a, b) => vals[b] - vals[a])
    .map((i) => moves[i]);
  let pick = ranked[0];
  if (ranked.length > 1 && random.next() < level.slip)
    pick = ranked[random.int(1, Math.min(3, ranked.length - 1))];
  else if (ranked.length > 1 && level.tries) {
    // Plays each promising move out to the end and keeps the one that fares best.
    const horizon = Math.min(total, root.played + 6 * n);
    let top = -Infinity;
    for (const m of ranked.slice(0, level.tries)) {
      let sum = 0;
      for (let r = 0; r < level.rounds; r++) {
        const p = copy(root);
        apply(p, m);
        while (p.played < horizon) apply(p, weigh(p, 0.8, null, null));
        let other = -Infinity;
        let all = 0;
        for (let i = 0; i < n; i++)
          if (i !== me) {
            other = Math.max(other, p.scores[i]);
            all += p.scores[i];
          }
        sum += p.scores[me] - (n > 2 ? (other + all / (n - 1)) / 2 : other);
      }
      if (sum > top) {
        top = sum;
        pick = m;
      }
    }
  }
  return pick >= PLOT ? ['plant', pick - PLOT] : ['flip', forks[pick]];
}

// Computer players for Inkwander. They read only their own page and letters
// and the one letter on offer, as a person would.
import { countLetters, type Random, type Strength } from 'zolvery';
import {
  DRAW,
  far,
  type Input,
  laidOn,
  MOST,
  nearest,
  PAUSE,
  PLAN,
  pack,
  page,
  RATE,
  reach,
  SIZE,
  SPARE,
  type State,
  spanOf,
} from './page';
import { spare, words } from './rules';

interface Level {
  /** Seconds spent on each letter laid. */
  pace: number;
  longest: number;
  /** Words of each length it calls to mind. */
  recall: number;
  /** Positions it looks ahead through. */
  nodes: number;
  /** How many of the best plays it chooses among. */
  among: number;
  /** Whether it tries the offered letter in its head first. */
  weighs: boolean;
}

const LEVELS: Record<Strength, Level> = {
  easy: { pace: 6.5, longest: 6, recall: 200, nodes: 14, among: 3, weighs: false },
  medium: { pace: 5, longest: 6, recall: 250, nodes: 16, among: 2, weighs: true },
  hard: { pace: 3.4, longest: 6, recall: 300, nodes: 18, among: 1, weighs: true },
};

/** Steps between the moments computer players may think, which bounds the work. */
const BEAT = 15;
/** Letters from hardest to place to easiest. */
const AWKWARD = 'wkyfuhbgpmcdioalnrtse';
const N = SIZE * SIZE;

interface Play {
  cells: number[];
  letters: string;
  down: boolean;
  score: number;
}

/** Familiar words `rack` spells with at most one letter missing, by length. */
function recall(rack: string, level: Level, random: Random): string[][] {
  const have = new Int8Array(26);
  for (let k = 0; k < rack.length; k++) have[rack.charCodeAt(k) - 97]++;
  const need = new Int8Array(26);
  const out: string[][] = [];
  for (let n = 3; n <= level.longest; n++) {
    const got: string[] = [];
    out[n] = got;
    const c = words.common.count(n);
    const off = random.int(0, c - 1);
    for (let i = 0; i < c && got.length < level.recall; i++) {
      const w = words.common.at(n, (i + off) % c);
      let miss = 0;
      let k = 0;
      for (; k < n; k++) {
        const x = w.charCodeAt(k) - 97;
        if (++need[x] > have[x] && ++miss > 1) break;
      }
      for (let j = Math.min(k, n - 1); j >= 0; j--) need[w.charCodeAt(j) - 97] = 0;
      if (miss <= 1) got.push(w);
    }
  }
  return out;
}

const along = (i: number, d: number, k: number) => {
  const j = i + d * k;
  if (j < 0 || j >= N) return -1;
  return d === 1 && Math.floor(j / SIZE) !== Math.floor(i / SIZE) ? -1 : j;
};

const cellsOf = (b: readonly string[]) => {
  const out: number[] = [];
  for (let i = 0; i < N; i++) if (b[i] !== '.') out.push(i);
  return out;
};

/** How far a page is from finishing, 0 once it has. */
const away = (b: readonly string[], rack: string, blots: readonly number[]) =>
  spanOf(blots, cellsOf(b)) * 3 + Math.max(0, rack.length - SPARE);

/**
 * Words that cross the letters on a page without touching others alongside.
 * Narrower than `findPlays`, so that looking several words ahead stays cheap.
 */
function plays(
  b: readonly string[],
  rack: string,
  blots: readonly number[],
  vocab: string[][],
  most: number,
  root: number,
): Play[] {
  const cells = cellsOf(b);
  const left = blots.filter((x) => b[x] === '.');
  const near = nearest(left, cells);
  const before = cells.length ? reach(left, near) : spanOf(blots);
  const have = new Int8Array(26);
  for (let k = 0; k < rack.length; k++) have[rack.charCodeAt(k) - 97]++;
  const found: Play[] = [];
  const top = vocab.length - 1;
  const ds = near.slice();

  for (const d of [1, SIZE]) {
    const o = SIZE + 1 - d;
    const side = new Uint8Array(N);
    for (const c of cells) {
      const p = along(c, o, -1);
      const q = along(c, o, 1);
      if (p >= 0) side[p] = 1;
      if (q >= 0) side[q] = 1;
    }
    const clear = (a: number, k: number) => {
      let n = 0;
      while (n < top - 1) {
        const j = along(a, d, (n + 1) * k);
        if (j < 0 || b[j] !== '.' || side[j]) break;
        n++;
      }
      return n;
    };
    for (const a of cells.length ? cells : [root]) {
      const fixed = cells.length ? b[a] : '';
      if (fixed) {
        const p = along(a, d, -1);
        const q = along(a, d, 1);
        if ((p >= 0 && b[p] !== '.') || (q >= 0 && b[q] !== '.')) continue;
      }
      const back = clear(a, -1);
      const fwd = clear(a, 1);
      for (let n = 3; n <= top; n++) {
        const used = fixed ? n - 1 : n;
        if (used > rack.length) break;
        const rest = rack.length - used;
        const spots: [number, number][] = [];
        for (let k = Math.max(0, n - 1 - fwd); k <= Math.min(back, n - 1); k++) {
          let w: number;
          if (left.length) {
            for (let m = 0; m < left.length; m++) {
              let x = near[m];
              for (let j = 0; j < n; j++) {
                const y = far(a + (j - k) * d, left[m]);
                if (y < x) x = y;
              }
              ds[m] = x;
            }
            const after = reach(left, ds);
            if (after >= before) continue;
            if (!after) w = 40 + used * 2 - Math.max(0, rest - SPARE) * 2;
            else {
              w = (before - after) * 3 - used * 1.5 - Math.max(0, after - rest) * 2;
              if (rest <= SPARE) w -= 20;
            }
          } else w = used * 2 + (rest <= SPARE ? 10 : 0);
          spots.push([k, w]);
        }
        if (!spots.length) continue;
        spots.sort((x, y) => y[1] - x[1]);
        for (const [at, v] of spots.slice(0, 2)) {
          let hits = 0;
          for (const w of vocab[n]) {
            if (fixed && w[at] !== fixed) continue;
            let k = 0;
            for (; k < n; k++) {
              if (fixed && k === at) continue;
              const x = w.charCodeAt(k) - 97;
              if (!have[x]) break;
              have[x]--;
            }
            for (let j = 0; j < k; j++) if (!(fixed && j === at)) have[w.charCodeAt(j) - 97]++;
            if (k < n) continue;
            const cs: number[] = [];
            let ls = '';
            let bonus = 0;
            for (let j = 0; j < n; j++) {
              if (fixed && j === at) continue;
              cs.push(a + (j - at) * d);
              ls += w[j];
              if ('wkyf'.includes(w[j])) bonus += 0.5;
            }
            found.push({ cells: cs, letters: ls, down: d > 1, score: v + bonus });
            if (++hits >= 2) break;
          }
        }
      }
    }
  }
  found.sort((x, y) => y.score - x.score);
  return found.slice(0, most);
}

const put = (b: string[], p: Play) => {
  for (let k = 0; k < p.cells.length; k++) b[p.cells[k]] = p.letters[k];
};
const less = (rack: string, ls: string) => {
  let r = rack;
  for (let k = 0; k < ls.length; k++) r = r.replace(ls[k], '');
  return r;
};

interface Plan {
  way: Play[];
  away: number;
}

/** The best way on from a page, and how far from finishing it ends. */
function plan(
  board: string,
  rack: string,
  blots: readonly number[],
  level: Level,
  random: Random,
  nodes: number,
  among = level.among,
): Plan {
  const b = board.split('');
  const root = random.pick(blots);
  const vocab = recall(rack, level, random);
  const top = plays(b, rack, blots, vocab, 8, root);
  const best: Plan = { way: [], away: away(b, rack, blots) };
  const path: Play[] = [];
  let budget = nodes;
  const dive = (p: Play, r: string) => {
    put(b, p);
    path.push(p);
    const rest = less(r, p.letters);
    const here = away(b, rest, blots);
    if (here < best.away) {
      best.away = here;
      best.way = path.slice();
    }
    if (here && path.length < 7 && budget > 0) {
      budget--;
      for (const q of plays(b, rest, blots, vocab, 2, root)) {
        dive(q, rest);
        if (!best.away || budget <= 0) break;
      }
    }
    path.pop();
    for (const c of p.cells) b[c] = '.';
  };
  const order = among > 1 ? random.shuffle(top.slice(0, among)).concat(top.slice(among)) : top;
  for (const p of order.slice(0, 5)) {
    dive(p, rack);
    if (!best.away || budget <= 0) break;
  }
  return best;
}

const CODE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * Writes a plan down: letters to take back from `from` to reach `base`, then
 * each word as its first cell, its way, and its letters, with `.` where it
 * crosses a letter already there.
 */
function write(from: string, base: string, way: Play[]): string {
  const out: string[] = [];
  if (from !== base) {
    if (base === page.blank) out.push('*');
    else {
      let gone = '~';
      for (let i = 0; i < N; i++) if (from[i] !== base[i]) gone += CODE[i];
      out.push(gone);
    }
  }
  for (const p of way) {
    let text = CODE[p.cells[0]] + (p.down ? '|' : '=');
    let at = p.cells[0];
    p.cells.forEach((c, k) => {
      while (at < c) {
        text += '.';
        at += p.down ? SIZE : 1;
      }
      text += p.letters[k];
      at += p.down ? SIZE : 1;
    });
    out.push(text);
  }
  return out.join(',');
}

function follow(board: string, move: string): string {
  if (move === '*') return page.blank;
  const b = board.split('');
  if (move[0] === '~') for (let k = 1; k < move.length; k++) b[CODE.indexOf(move[k])] = '.';
  else {
    const at = CODE.indexOf(move[0]);
    const d = move[1] === '|' ? SIZE : 1;
    for (let k = 2; k < move.length; k++) if (move[k] !== '.') b[at + (k - 2) * d] = move[k];
  }
  return b.join('');
}

/** The letter of `rack` least worth keeping. */
function worst(rack: string, hand: string, not: string): string {
  let pick = rack[0];
  let low = 99;
  for (const l of rack) {
    const v = AWKWARD.indexOf(l) - (countLetters(hand, l) - 1) * 6 + (l === not ? 50 : 0);
    if (v < low) {
      low = v;
      pick = l;
    }
  }
  return pick;
}

/** Takes back words that no other word depends on. */
function lift(board: string, blots: readonly number[], random: Random, many: number): string {
  let b = board;
  for (let k = 0; k < many; k++) {
    const all = page.words(b);
    let best = '';
    let low = 1e9;
    for (const w of all) {
      const own = w.cells.filter((i) => !all.some((o) => o !== w && o.cells.includes(i)));
      if (!own.length) continue;
      const trial = page.lay(
        b,
        own.map((i): [number, string] => [i, '.']),
      );
      if (!page.joined(trial)) continue;
      const v = spanOf(blots, cellsOf(trial.split(''))) + random.next() * 4;
      if (v < low) {
        low = v;
        best = trial;
      }
    }
    if (!best) return page.blank;
    b = best;
  }
  return b;
}

export function choose(s: State, seat: number, strength: Strength, random: Random): Input | null {
  const r = s.p[seat];
  if (s.t < r.due || s.t < r.wait || s.won.length) return null;
  if (s.t % (BEAT * s.p.length) !== seat * BEAT) return null;
  const level = LEVELS[strength] ?? LEVELS.medium;
  const send = (board: string, act: string, sec: number, mind = ''): Input => {
    const rest = Math.min(1500, Math.max(1, Math.round(sec * RATE * (0.8 + random.next() * 0.4))));
    return [pack(board), act && board !== PLAN ? r.n + 1 : r.n, act, `${s.t + rest}:${mind}`];
  };
  if (!r.due) return send(r.board, '', level.pace);

  // `mind` is what it does next, how often it has been stuck, and how far
  // along its plan it is.
  const doing = r.mind[0] || 'n';
  const [a, z] = r.mind.slice(1).split('.');
  const stuck = Number(a) || 0;
  const think = (what: string, t = stuck, sec = 0.1) => send(r.board, '', sec, `${what}${t}`);
  // Rebuilding goes faster, since some of the thinking is already done.
  const time = (move: string) =>
    move[0] === '*' || move[0] === '~'
      ? level.pace * 0.5
      : laidOn(move.slice(2)).length * level.pace * (stuck > 1 ? 0.6 : 1) + 1;

  if (doing === 'f' || doing === 'g') {
    const way = r.plan.split(',');
    const k = Number(z) || 0;
    if (!way[k]) return think('n');
    const board = follow(r.board, way[k]);
    if (way[k + 1]) return send(board, '', time(way[k + 1]), `${doing}${stuck}.${k + 1}`);
    return send(board, '', level.pace, `${doing === 'g' ? 'h' : 'n'}${stuck}`);
  }

  const rack = spare(r);
  const cells = cellsOf(r.board.split(''));
  const need = spanOf(s.blots, cells);
  const room = r.hand.length < MOST;
  const next = r.next[0];
  const out = worst(rack, r.hand, next);
  const canDraw = room && rack.length <= need + 3;
  const draw = (t: number) => send(r.board, DRAW, level.pace * 0.4, `n${t}`);
  const swap = (t: number) => send(r.board, out, PAUSE + level.pace * 0.4, `n${t}`);
  const keep = (base: string, p: Plan, t: number): Input => {
    const text = write(r.board, base, p.way);
    if (text.length > 70) return think('x', t + 1);
    const first = text.split(',').find((m) => m[0] !== '*' && m[0] !== '~') ?? '';
    // The first word shows early, so that rivals see the race begin.
    const lead = cells.length || stuck ? 1 : 0.5;
    return send(PLAN, text, time(first) * lead, `${p.away ? 'g' : 'f'}${t}`);
  };
  const look = (board: string, letters: string, among = level.among) =>
    plan(board, letters, s.blots, level, random, level.nodes, among);
  // Out of ideas: take a letter.
  const refresh = (t: number) =>
    canDraw && (rack.length <= need + 1 || t % 3 !== 2) ? draw(t + 1) : swap(t + 1);

  if (room && need > rack.length + 1) return draw(stuck);

  switch (doing) {
    case 'd':
      if (canDraw && !look(r.board, rack + next).away) return draw(stuck);
      return refresh(stuck);
    case 's':
      if (out !== next && !look(r.board, rack.replace(out, next)).away) return swap(stuck);
      return stuck % 2 ? refresh(stuck) : think('l');
    case 'l': {
      // Rethink part of the page, or all of it.
      const base = cells.length && stuck % 4 === 0 ? lift(r.board, s.blots, random, 2) : page.blank;
      const p = look(base, spare({ hand: r.hand, board: base }), 4);
      if (!p.away && p.way.length) return keep(base, p, stuck + 1);
      return refresh(stuck);
    }
    case 'x':
      return refresh(stuck);
  }

  const now = look(r.board, rack, stuck ? 3 : level.among);
  if (!now.away && now.way.length) return keep(r.board, now, stuck);
  // Partway is worth laying while the route is still long.
  const here = away(r.board.split(''), rack, s.blots);
  if (doing !== 'h' && now.way.length && need > 3 && now.away < here - 6)
    return keep(r.board, { way: now.way.slice(0, 2), away: now.away }, stuck);
  if (level.weighs && stuck % 3 === 1) return think(canDraw && rack.length <= need + 1 ? 'd' : 's');
  return stuck % 3 ? refresh(stuck) : think('l', stuck, level.pace * 0.3);
}

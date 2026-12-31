// Generates Cabbage Watch gardens by nudging a random layout, one piece at a
// time, toward one that needs every gardener and fools a greedy player.
import type { Random, Strength } from 'zolvery';
import {
  type Act,
  charge,
  Field,
  type Garden,
  g,
  NEXT,
  parse,
  stand,
  turn,
  write,
} from '../../games/cabbage-watch/garden';
import { fill } from './bank';

interface Level {
  /** Fewest cabbages in danger at the start. */
  danger: number;
  /** Gardeners the shortest answer needs. */
  need: number;
  /** Most kinds of answer. */
  kinds: number;
  /** Largest share of greedy openings that can win. */
  greedy: number;
  nudges: number;
  /** Fewest goats stopped by another goat. */
  ties: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: { danger: 2, need: 2, kinds: 6, greedy: 1, nudges: 1, ties: 0 },
  medium: { danger: 3, need: 3, kinds: 4, greedy: 0, nudges: 1, ties: 1 },
  hard: { danger: 3, need: 3, kinds: 1, greedy: 0, nudges: 2, ties: 1 },
};

const apart = (a: number, b: number) =>
  Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b));
const ray = (c: number, d: number) => {
  const out: number[] = [];
  for (let j = NEXT[d][c]; j >= 0; j = NEXT[d][j]) out.push(j);
  return out;
};
const used = (f: Field) => (f.used & 1) + ((f.used >> 1) & 1) + ((f.used >> 2) & 1);

/** How many of the greedy first acts lead a greedy player to a win, out of all of them. */
function greedy(f: Field, seen = new Set<string>()): number {
  const top = (f: Field) => {
    let best = 99;
    let list: Act[] = [];
    for (const a of f.all()) {
      const was = f.play(a);
      const n = f.lost();
      f.undo(a, was);
      if (n < best) {
        best = n;
        list = [a];
      } else if (n === best) list.push(a);
    }
    return { best, list };
  };
  const wins = (): boolean => {
    const key = f.key();
    if (seen.has(key)) return false;
    const { best, list } = top(f);
    if (!best) return true;
    if (used(f) < 2) {
      for (const a of list) {
        const was = f.play(a);
        const ok = wins();
        f.undo(a, was);
        if (ok) return true;
      }
    }
    seen.add(key);
    return false;
  };
  const { best, list } = top(f);
  if (!best) return 1;
  let n = 0;
  for (const a of list) {
    const was = f.play(a);
    if (wins()) n++;
    f.undo(a, was);
  }
  return n / (list.length || 1);
}

function within(f: Field, depth: number): boolean {
  for (const a of f.all()) {
    const was = f.play(a);
    const ok = !f.lost() || (depth > 1 && within(f, depth - 1));
    f.undo(a, was);
    if (ok) return true;
  }
  return false;
}

interface Answer {
  acts: Act[];
  nudges: number;
  ties: number;
  /** How far the goats run in all. */
  run: number;
  walk: number;
}

/** One answer of each kind. A kind is where the goats wait and what stops each. */
function answers(p: Garden, depth: number, cap: number): Answer[] {
  const f = new Field(p);
  const kinds = new Map<string, Answer>();
  const seen = new Set<string>();
  const path: Act[] = [];
  const go = (left: number) => {
    for (const a of f.all()) {
      if (kinds.size > cap) return;
      const was = f.play(a);
      path.push(a);
      if (!f.lost()) {
        const s = stand(p, path);
        const run = charge(p, s);
        let ties = 0;
        const stops = run.map((c, k) => {
          if (c.wall < 0) return 'f';
          const who = s.gardeners.indexOf(c.wall);
          if (who >= 0) return `g${who}`;
          ties++;
          return `o${run.findIndex((o, j) => (j < k ? o.to : o.from) === c.wall)}`;
        });
        const kind = `${s.goats.join()}|${stops.join()}`;
        const walk = path.reduce((n, [w, to]) => n + apart(p.gardeners[w], to), 0);
        const old = kinds.get(kind);
        if (!old || walk < old.walk) {
          kinds.set(kind, {
            acts: path.slice(),
            nudges: path.filter((x) => x[2] >= 0).length,
            ties,
            run: run.reduce((n, c) => n + apart(c.from, c.to), 0),
            walk,
          });
        }
      } else if (left > 1) {
        const key = f.key();
        if (!seen.has(key)) {
          seen.add(key);
          go(left - 1);
        }
      }
      path.pop();
      f.undo(a, was);
    }
  };
  go(depth);
  return [...kinds.values()];
}

function seed(r: Random): Garden {
  const cells = r.shuffle(g.cells);
  const goats = cells.slice(0, 4);
  const faces = goats.map((c) => r.pick([0, 1, 2, 3].filter((d) => ray(c, d).length >= 2)));
  const rest = cells.slice(4);
  const cabbages: number[] = [];
  for (let k = 0; k < 4; k++) {
    const line = ray(goats[k], faces[k]).filter((c) => rest.includes(c) && !cabbages.includes(c));
    cabbages.push(line.length ? r.pick(line) : rest.find((c) => !cabbages.includes(c))!);
  }
  return {
    goats,
    faces,
    cabbages,
    gardeners: rest.filter((c) => !cabbages.includes(c)).slice(0, 3),
  };
}

function mutate(p: Garden, r: Random): Garden {
  const q: Garden = {
    goats: p.goats.slice(),
    faces: p.faces.slice(),
    cabbages: p.cabbages.slice(),
    gardeners: p.gardeners.slice(),
  };
  const t = r.int(0, 13);
  if (t < 11) {
    const list = t < 4 ? q.goats : t < 8 ? q.cabbages : q.gardeners;
    const i = t < 8 ? t % 4 : t - 8;
    const all = [...q.goats, ...q.cabbages, ...q.gardeners];
    const near = g.neighbors(list[i]).filter((c) => !all.includes(c));
    list[i] =
      near.length && r.next() < 0.7
        ? r.pick(near)
        : r.pick(g.cells.filter((c) => !all.includes(c)));
  } else if (t < 13) q.faces[r.int(0, 3)] = r.int(0, 3);
  else {
    const a = r.int(0, 3);
    const b = (a + r.int(1, 3)) % 4;
    [q.goats[a], q.goats[b]] = [q.goats[b], q.goats[a]];
    [q.faces[a], q.faces[b]] = [q.faces[b], q.faces[a]];
  }
  return q;
}

/** How far a garden is from what the level wants, and its best answer. */
function judge(p: Garden, o: Level): { cost: number; best?: Answer } {
  // Every goat has room to run, and every cabbage lies in some goat's line.
  let dull = 0;
  const lines = new Set<number>();
  p.goats.forEach((c, k) => {
    const line = ray(c, p.faces[k]);
    if (line.length < 2 || p.goats.includes(line[0])) dull++;
    for (const x of line) lines.add(x);
  });
  dull += p.cabbages.filter((c) => !lines.has(c)).length;
  const f = new Field(p);
  const lost = f.lost();
  if (lost < o.danger) return { cost: 1000 + 100 * (o.danger - lost) + dull };
  if (within(f, 1)) return { cost: 600 + dull };
  if (o.need > 2 && within(f, 2)) return { cost: 400 + dull };
  const list = answers(p, o.need, o.kinds + 8);
  if (!list.length) return { cost: 500 + dull };
  const worth = (a: Answer) =>
    Math.min(a.nudges, o.nudges) * 10 + Math.min(a.ties, 2) * 6 + a.run - a.walk * 0.3;
  const best = list.reduce((x, y) => (worth(y) > worth(x) ? y : x));
  let cost = dull * 20 + Math.max(0, list.length - o.kinds) * 5;
  cost += Math.max(0, o.nudges - best.nudges) * 15 + Math.max(0, o.ties - best.ties) * 15;
  cost += Math.max(0, 6 - best.run) * 4;
  if (o.greedy < 1) {
    cost += cost < 40 ? Math.max(0, greedy(f) - o.greedy) * 100 : 100;
  }
  return { cost, best };
}

function make(level: Strength, r: Random): string | null {
  const o = LEVELS[level];
  let p = seed(r);
  let now = judge(p, o);
  for (let i = 0; i < 600 && now.cost > 0; i++) {
    const q = mutate(p, r);
    const next = judge(q, o);
    if (next.cost <= now.cost) {
      p = q;
      now = next;
    }
  }
  if (now.cost > 0 || !now.best) return null;
  return write(p, now.best.acts);
}

function same(text: string): string {
  const sorted = (l: number[]) => l.slice().sort((a, b) => a - b);
  return [0, 1, 2, 3, 4, 5, 6, 7]
    .map((w) => {
      const p = parse(turn(text, w)).garden;
      return write({ ...p, cabbages: sorted(p.cabbages), gardeners: sorted(p.gardeners) });
    })
    .sort()[0];
}

await fill('cabbage-watch', { make, same });

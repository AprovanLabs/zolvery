// Generates Who Lives Where puzzles: shuffles a street, adds true clues of
// mixed kinds until one arrangement fits, drops spare clues, and grades the
// rest by how a person would reason through them.
import type { Random, Strength } from 'zolvery';
import {
  blank,
  type Clue,
  code,
  EVERYDAY,
  fits,
  homesOf,
  type Kind,
  narrow,
  read,
  search,
  single,
  size,
  spread,
  suits,
  tightest,
  WEEKEND,
  write,
} from '../../games/who-lives-where/street';
import { THEMES } from '../../games/who-lives-where/themes';
import { fill } from './bank';

const LEVELS = {
  easy: {
    n: 4,
    clues: [5, 7],
    keep: 0.36,
    most: 2,
    kinds: 4,
    looks: [0, 0],
    luck: [0.04, 0.3],
    weight: {
      with: 3.5,
      without: 1.2,
      beside: 4,
      apart: 1,
      next: 1.5,
      before: 2,
      gap: 1.5,
      end: 2.5,
      inside: 2,
      between: 1.5,
    },
  },
  medium: {
    n: 4,
    clues: [6, 8],
    keep: 0.42,
    most: 2,
    kinds: 5,
    looks: [0, 2],
    luck: [0, 0.08],
    weight: {
      with: 1,
      without: 2,
      beside: 2.5,
      apart: 1.5,
      next: 1.5,
      before: 2,
      gap: 2,
      end: 1,
      inside: 1,
      between: 2,
    },
  },
  hard: {
    n: 5,
    clues: [9, 11],
    keep: 0.42,
    most: 3,
    kinds: 6,
    looks: [0, 4],
    luck: [0, 0.03],
    weight: {
      with: 1.5,
      without: 1.5,
      beside: 2.5,
      apart: 1,
      next: 2.5,
      before: 3,
      gap: 2,
      end: 1,
      inside: 0.8,
      between: 2,
    },
  },
} as Record<
  Strength,
  {
    n: number;
    clues: [number, number];
    keep: number;
    most: number;
    kinds: number;
    looks: [number, number];
    luck: [number, number];
    weight: Partial<Record<Kind, number>>;
  }
>;

/** How often one kind of clue may appear on a street. */
const cap = (kind: Kind, most: number) =>
  ['end', 'inside', 'ends', 'flanked', 'with'].includes(kind)
    ? kind === 'with' && most > 2
      ? 2
      : 1
    : Math.min(most, kind === 'between' || WEEKEND.includes(kind) ? 2 : most);

function orders(n: number): number[][] {
  let out: number[][] = [[]];
  for (let k = 0; k < n; k++) {
    out = out.flatMap((o) =>
      Array.from({ length: n }, (_, h) => h)
        .filter((h) => !o.includes(h))
        .map((h) => [...o, h]),
    );
  }
  return out;
}

const worlds: Record<number, Uint8Array[]> = {};
const all = (n: number) => {
  worlds[n] ??= orders(n).flatMap((a) => orders(n).map((b) => Uint8Array.from([...a, ...b])));
  return worlds[n];
};

/** Every true clue of a kind about this street. */
function truths(n: number, kind: Kind, at: number[], random: Random): Clue[] {
  const items = at.map((_, i) => i);
  const out: Clue[] = [];
  const seen = new Set<string>();
  const add = (of: number[]) => {
    if (!suits(n, kind, of)) return;
    const c = { kind, of };
    if (!fits(n, c, at)) return;
    const even = !['next', 'before', 'between', 'either', 'nearer', 'flanked'].includes(kind);
    const key = even
      ? of.slice().sort().join()
      : ['between', 'either', 'flanked'].includes(kind)
        ? `${of[0]}:${of.slice(1).sort().join()}`
        : of.join();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(c);
  };
  const order = random.shuffle(items);
  for (const a of order) {
    add([a]);
    for (const b of order) {
      add([a, b]);
      if (['between', 'either', 'nearer', 'flanked'].includes(kind)) {
        for (const c of order) add([a, b, c]);
      }
    }
  }
  return out;
}

/** How many times a solver must try a placement to rule it out, or -1 when that isn't enough. */
function looks(n: number, clues: Clue[], cap: number): number {
  const rules = spread({ n, clues });
  const d = blank(n);
  if (!narrow(n, rules, d)) return -1;
  let used = 0;
  while (tightest(d) >= 0) {
    if (used >= cap) return -1;
    let found = false;
    const order = d.map((_, i) => i).filter((i) => !single(d[i]));
    order.sort((a, b) => size(d[a]) - size(d[b]));
    outer: for (const i of order) {
      for (let h = 0; h < n; h++) {
        if (!(d[i] & (1 << h))) continue;
        const t = d.slice();
        t[i] = 1 << h;
        if (!narrow(n, rules, t)) {
          d[i] &= ~(1 << h);
          found = true;
          break outer;
        }
      }
    }
    if (!found || !narrow(n, rules, d)) return -1;
    used++;
  }
  return used;
}

/**
 * How often a hasty player lands on the answer: they take clues in order and
 * put each item in a random free home that suits the clues settled so far.
 */
function luck(n: number, clues: Clue[], answer: number[], random: Random): number {
  const order: number[] = [];
  for (const c of clues) for (const i of c.of) if (!order.includes(i)) order.push(i);
  for (let i = 0; i < 2 * n; i++) if (!order.includes(i)) order.push(i);
  const runs = 200;
  let won = 0;
  for (let r = 0; r < runs; r++) {
    const at = answer.map(() => -1);
    const used = [0, 0];
    let ok = true;
    for (const i of order) {
      const row = i < n ? 0 : 1;
      const mine = clues.filter(
        (c) => c.of.includes(i) && c.of.every((j) => j === i || at[j] >= 0),
      );
      const free: number[] = [];
      for (let h = 0; h < n; h++) {
        if (used[row] & (1 << h)) continue;
        at[i] = h;
        if (mine.every((c) => fits(n, c, at))) free.push(h);
      }
      if (!free.length) {
        ok = false;
        break;
      }
      at[i] = random.pick(free);
      used[row] |= 1 << at[i];
    }
    if (ok) won++;
  }
  return won / runs;
}

const made: Record<Strength, number> = { easy: 0, medium: 0, hard: 0 };
function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const { n } = o;
  const k = made[level];
  const theme = THEMES[k % THEMES.length];
  // Both days of a weekend share one special kind of clue.
  const special = level === 'hard' ? WEEKEND[Math.floor(k / 2) % WEEKEND.length] : null;

  const homes = Array.from({ length: n }, (_, h) => h);
  const at = [...random.shuffle(homes), ...random.shuffle(homes)];

  // Each street leans on its own handful of kinds.
  const weight: Partial<Record<Kind, number>> = {};
  const pool: Partial<Record<Kind, Clue[]>> = {};
  const resting = new Set(random.shuffle(EVERYDAY).slice(0, 2));
  for (const kind of EVERYDAY) {
    if (resting.has(kind)) continue;
    weight[kind] = o.weight[kind]! * (0.5 + random.next());
    pool[kind] = truths(n, kind, at, random);
  }
  if (special) {
    weight[special] = 3;
    pool[special] = truths(n, special, at, random);
    if (!pool[special]!.length) return null;
  }

  const draw = (clues: Clue[]): Clue | null => {
    const kinds = (Object.keys(weight) as Kind[]).filter(
      (kind) =>
        pool[kind]!.length && clues.filter((c) => c.kind === kind).length < cap(kind, o.most),
    );
    let total = kinds.reduce((t, kind) => t + weight[kind]!, 0) * random.next();
    for (const kind of kinds) {
      total -= weight[kind]!;
      if (total <= 0) return random.pick(pool[kind]!);
    }
    return null;
  };

  const clues: Clue[] = [];
  let left = all(n);
  const mentions = (i: number) => clues.filter((c) => c.of.includes(i)).length;
  while (left.length > 1) {
    if (clues.length >= o.clues[1] + 3) return null;
    let best: Clue | null = null;
    let after: Uint8Array[] = left;
    let top = Infinity;
    const sample = left.length > 3000 ? left.filter((_, i) => i % 4 === 0) : left;
    for (let t = 0; t < 8; t++) {
      const c = !clues.length && special ? random.pick(pool[special]!) : draw(clues);
      if (!c || clues.includes(c)) continue;
      if (c.of.some((i) => mentions(i) >= 3)) continue;
      const pair = c.of.slice().sort().join();
      if (clues.some((x) => x.of.slice().sort().join() === pair)) continue;
      const kept = sample.filter((w) => fits(n, c, w));
      const share = kept.length / sample.length;
      if (share > 0.8) continue;
      const score = Math.abs(Math.log(Math.max(share, 0.01) / o.keep)) + random.next() * 0.3;
      if (score < top) {
        top = score;
        best = c;
        after = kept;
      }
    }
    if (!best) return null;
    const c = best;
    clues.push(c);
    left = sample === left ? after : left.filter((w) => fits(n, c, w));
  }

  const unique = (list: Clue[]) => {
    const r = search({ n, clues: list }, 2, 2000);
    return r.found === 1 && !r.cut;
  };
  let kept = clues.slice();
  for (const c of random.shuffle(clues)) {
    if (c.kind === special) continue;
    const fewer = kept.filter((x) => x !== c);
    if (unique(fewer)) kept = fewer;
  }
  if (kept.length < o.clues[0] || kept.length > o.clues[1]) return null;
  if (new Set(kept.map((c) => c.kind)).size < o.kinds) return null;
  // Most of the cast should come up.
  const named = new Set(kept.flatMap((c) => c.of));
  if (named.size < 2 * n - 1) return null;
  if (kept.filter((c) => c.kind === 'end' || c.kind === 'inside').length > 1) return null;

  const tries = looks(n, kept, o.looks[1]);
  if (tries < o.looks[0]) return null;
  kept = random.shuffle(kept);
  // Open with a clue that gives a foothold.
  if (level === 'easy') {
    const lead = kept.findIndex((c) => ['end', 'inside', 'next', 'with'].includes(c.kind));
    if (lead > 0) kept.unshift(...kept.splice(lead, 1));
  }
  const chance = luck(n, kept, at, random);
  if (chance < o.luck[0] || chance > o.luck[1]) return null;
  const r = search({ n, clues: kept }, 2, 150);
  if (r.found !== 1 || r.cut) return null;

  made[level]++;
  return write({
    theme: theme.id,
    n,
    cast: [
      ...random.shuffle(theme.people).slice(0, n).sort(),
      ...random.shuffle(theme.things).slice(0, n).sort(),
    ],
    clues: kept,
  });
}

/** The same for a street and its mirror image, whoever lives there. */
function same(text: string): string {
  const s = read(text);
  const at = homesOf(search(s).list[0]);
  return [false, true]
    .map((flip) =>
      s.clues
        .map(
          (c) =>
            code(c).replace(/^\d|\d/g, '') +
            c.of.map((i) => `${i < s.n ? 'r' : 'c'}${flip ? s.n - 1 - at[i] : at[i]}`).join(''),
        )
        .sort()
        .join(' '),
    )
    .sort()[0];
}

await fill('who-lives-where', { make, same });

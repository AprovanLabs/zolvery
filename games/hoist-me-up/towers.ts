// Animals stand on each other's shoulders to reach snacks hung up high.

/** Name, height, and how many friends fit on their shoulders. */
export const CAST: readonly (readonly [name: string, tall: number, holds: number])[] = [
  ['Bear', 3, 3],
  ['Moose', 4, 2],
  ['Hippo', 2, 3],
  ['Giraffe', 4, 1],
  ['Goat', 3, 1],
  ['Pig', 2, 2],
  ['Dog', 2, 1],
  ['Heron', 3, 0],
  ['Cat', 1, 1],
  ['Tortoise', 1, 2],
  ['Rabbit', 2, 0],
  ['Mouse', 1, 0],
  ['Frog', 1, 0],
  ['Owl', 1, 1],
];

export const tall = (a: number) => CAST[a][1];
export const holds = (a: number) => CAST[a][2];
export const nameOf = (a: number) => CAST[a][0];

export interface Snack {
  height: number;
  /** The animal it belongs to, who must be on top. -1 when anyone may take it. */
  owner: number;
}
export interface Puzzle {
  cast: number[];
  snacks: Snack[];
}

export const heightOf = (tower: readonly number[]) => tower.reduce((n, a) => n + tall(a), 0);

/** The lowest animal carrying too many, or -1. */
export function strained(tower: readonly number[]): number {
  for (let i = 0; i < tower.length; i++)
    if (tower.length - 1 - i > holds(tower[i])) return tower[i];
  return -1;
}

export function reaches(snack: Snack, tower: readonly number[]): boolean {
  return (
    tower.length > 0 &&
    heightOf(tower) === snack.height &&
    strained(tower) < 0 &&
    (snack.owner < 0 || tower[tower.length - 1] === snack.owner)
  );
}

export const complete = (p: Puzzle, towers: readonly (readonly number[])[]) =>
  p.snacks.every((s, i) => reaches(s, towers[i]));

const A = 'abcdefghijklmnop';
const ids = (t: string) => [...t].map((c) => A.indexOf(c));
const str = (l: readonly number[]) => l.map((i) => A[i]).join('');

/** `cast heights owners tower,tower,...` with `-` for a snack anyone may take. */
export function read(text: string): Puzzle & { answer: number[][] } {
  const [cast, heights, owners, towers] = text.split(' ');
  return {
    cast: ids(cast),
    snacks: [...heights].map((h, i) => ({ height: Number(h), owner: A.indexOf(owners[i]) })),
    answer: towers.split(',').map(ids),
  };
}

export const write = (p: Puzzle, towers: readonly (readonly number[])[]) =>
  [
    str(p.cast),
    p.snacks.map((s) => s.height).join(''),
    p.snacks.map((s) => (s.owner < 0 ? '-' : A[s.owner])).join(''),
    towers.map(str).join(','),
  ].join(' ');

/** Every way to stack some of `pool` for one snack, one order per set and top. */
export function towersFor(snack: Snack, pool: readonly number[], limit = 5000): number[][] {
  const out: number[][] = [];
  const seen = new Set<string>();
  const cur: number[] = [];
  let room = 9;
  const go = (h: number) => {
    if (out.length >= limit) return;
    if (h === snack.height) {
      const top = cur[cur.length - 1];
      if (snack.owner >= 0 && top !== snack.owner) return;
      const key = `${cur
        .slice()
        .sort((a, b) => a - b)
        .join('.')}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(cur.slice());
      }
      return;
    }
    if (room <= 0) return;
    for (const a of pool) {
      if (cur.includes(a) || h + tall(a) > snack.height) continue;
      const was = room;
      room = Math.min(room - 1, holds(a));
      cur.push(a);
      go(h + tall(a));
      cur.pop();
      room = was;
    }
  };
  go(0);
  return out;
}

/** Ways to split the animals among the snacks, up to `limit`. */
export function solve(p: Puzzle, limit = 50): number[][][] {
  const options = p.snacks.map((s) => towersFor(s, p.cast));
  const order = p.snacks.map((_, i) => i).sort((a, b) => options[a].length - options[b].length);
  const out: number[][][] = [];
  const pick: number[][] = [];
  const go = (k: number, used: number) => {
    if (out.length >= limit) return;
    if (k === order.length) {
      out.push(pick.slice());
      return;
    }
    for (const t of options[order[k]]) {
      let m = 0;
      for (const a of t) m |= 1 << a;
      if (m & used) continue;
      pick[order[k]] = t;
      go(k + 1, used | m);
    }
  };
  go(0, 0);
  return out;
}

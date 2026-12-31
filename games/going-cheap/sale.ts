// A sale where prices fall. Each lot has one rival who buys as soon as the
// price drops to their limit. The day's limits are known, but not whose is whose.
import type { Random } from 'zolvery';

export const LOTS = 6;
export const HIGH = 10;
export const LOW = 2;

/** Things for sale, each with the figure that draws it. */
export const GOODS: [string, string][] = [
  ['Cuckoo clock', 'clock'],
  ['Desk lamp', 'bulb'],
  ['Toy sailboat', 'boat'],
  ['Brass anchor', 'anchor'],
  ['Paper crown', 'crown'],
  ['Geode', 'gem'],
  ['Skeleton key', 'key'],
  ['Sea chest', 'chest'],
  ['Dollhouse', 'house'],
  ['Weather vane', 'flag'],
  ['Koi painting', 'fish'],
  ['China cat', 'cat'],
  ['Beetle brooch', 'bug'],
  ['Heart locket', 'heart'],
  ['Lighthouse print', 'tower'],
  ['Snow globe', 'moon'],
  ['Brass padlock', 'lock'],
  ['Bonsai', 'tree'],
  ['Fossil fern', 'leaf'],
  ['Sunburst mirror', 'sun'],
  ['Kite', 'diamond'],
  ['Felt mushroom', 'mushroom'],
  ['Stage sword', 'sword'],
];

export const RIVALS = ['Mags', 'Otto', 'Bea', 'Rafe', 'June', 'Sol', 'Ines', 'Walt', 'Dot', 'Hugo'];

export type TellKind = 'least' | 'most' | 'even' | 'odd' | 'none';
export interface Tell {
  kind: TellKind;
  n: number;
}

export interface Lot {
  good: number;
  rival: number;
  worth: number;
  tell: Tell;
  /** The price at which the rival buys. */
  limit: number;
}

export function allows(t: Tell, v: number): boolean {
  switch (t.kind) {
    case 'least':
      return v >= t.n;
    case 'most':
      return v <= t.n;
    case 'even':
      return v % 2 === 0;
    case 'odd':
      return v % 2 === 1;
    default:
      return true;
  }
}

export function tellText(t: Tell): string {
  switch (t.kind) {
    case 'least':
      return `pays ${t.n} or more`;
    case 'most':
      return `pays ${t.n} or less`;
    case 'even':
      return 'pays an even number';
    case 'odd':
      return 'pays an odd number';
    default:
      return 'gives nothing away';
  }
}

/** The limits a rival could have, highest first, given those already revealed. */
export const possible = (tell: Tell, pool: number[], seen: number[]) =>
  pool.filter((v) => !seen.includes(v) && allows(tell, v)).sort((x, y) => y - x);

/** The chance of winning at `price`. */
export const chance = (o: number[], price: number) =>
  o.length ? o.filter((v) => v < price).length / o.length : 0;

/** The price with the best average profit. */
export function wisest(o: number[], worth: number): number {
  let top = HIGH;
  let most = -1;
  for (let p = HIGH; p >= LOW; p--) {
    const e = chance(o, p) * (worth - p);
    if (e > most + 1e-9) {
      most = e;
      top = p;
    }
  }
  return top;
}

export const profit = (lot: { worth: number; limit: number }, price: number) =>
  price > lot.limit ? lot.worth - price : 0;

/** Tells that leave a real choice among the limits still out. */
function tellsFor(rest: number[], random: Random): Tell[] {
  const menu: Tell[] = [
    { kind: 'even', n: 0 },
    { kind: 'odd', n: 0 },
    { kind: 'none', n: 0 },
  ];
  for (let n = 2; n <= 8; n++) menu.push({ kind: 'least', n }, { kind: 'most', n });
  const most = rest.length > 3 ? 4 : 3;
  const good = menu.filter((t) => {
    const k = rest.filter((v) => allows(t, v)).length;
    return k >= 2 && k <= most && k < rest.length;
  });
  // One tell for each distinct set of limits.
  const sets: Record<string, Tell[]> = {};
  for (const t of good) {
    const key = rest.filter((v) => allows(t, v)).join();
    sets[key] = (sets[key] ?? []).concat(t);
  }
  const keys = Object.keys(sets);
  return keys.length ? keys.map((k) => random.pick(sets[k])) : [{ kind: 'none', n: 0 }];
}

export function openSale(random: Random): Lot[] {
  const goods = random.shuffle(GOODS.map((_, i) => i));
  const rivals = random.shuffle(RIVALS.map((_, i) => i));
  // The last lot is the prize of the day.
  const worths = random.shuffle([11, 12, 13, 13, 14]).concat([random.int(15, 17)]);
  let rest: number[] = [];
  do {
    rest = random
      .shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])
      .slice(0, LOTS)
      .sort((a, b) => a - b);
  } while (rest[0] > 2 || rest[LOTS - 1] < 8);
  return worths.map((worth, i) => {
    // The tell comes first and the limit is drawn after, so every limit it allows is equally likely.
    const tell = random.pick(tellsFor(rest, random));
    const limit = random.pick(rest.filter((v) => allows(tell, v)));
    rest = rest.filter((v) => v !== limit);
    return { good: goods[i], rival: rivals[i], worth, tell, limit };
  });
}

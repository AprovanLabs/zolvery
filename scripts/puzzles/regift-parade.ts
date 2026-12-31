// Generates parties for Regift Parade. Parties are kept when planning ahead
// beats grabbing cheer at once and few ways of giving reach the best score.
import type { Strength } from 'zolvery';
import { after, cheer, eagerAll, hand, type Party, write } from '../../games/regift-parade/party';
import { fill } from './bank';

const LEVELS: Record<
  Strength,
  { seats: number; gifts: number; kinds: number; gap: number; ways: number }
> = {
  easy: { seats: 4, gifts: 6, kinds: 3, gap: 3, ways: 40 },
  medium: { seats: 5, gifts: 7, kinds: 4, gap: 4, ways: 30 },
  hard: { seats: 5, gifts: 8, kinds: 4, gap: 5, ways: 30 },
};

function solve(p: Party) {
  const memo = new Map<string, { score: number; ways: number; seat: number }>();
  const go = (held: number[], t: number): { score: number; ways: number; seat: number } => {
    if (t === p.gifts.length) return { score: cheer(p, held), ways: 1, seat: -1 };
    const key = `${t}:${held.map((i) => (i < 0 ? 'x' : p.gifts[i])).join('')}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const top = { score: -1, ways: 0, seat: 0 };
    for (let s = 0; s < held.length; s++) {
      const r = go(hand(held, t, s).held, t + 1);
      if (r.score > top.score) Object.assign(top, { score: r.score, ways: r.ways, seat: s });
      else if (r.score === top.score) top.ways += r.ways;
    }
    memo.set(key, top);
    return top;
  };
  let held = p.guests.map(() => -1);
  const { score, ways } = go(held, 0);
  const route: number[] = [];
  for (let t = 0; t < p.gifts.length; t++) {
    const { seat } = go(held, t);
    route.push(seat);
    held = hand(held, t, seat).held;
  }
  return { score, ways, route };
}

await fill('regift-parade', {
  make(level, random) {
    const L = LEVELS[level];
    const kinds = [0, 1, 2, 3].slice(0, L.kinds);
    const guests = Array.from({ length: L.seats }, () => {
      const [love, like] = random.shuffle(kinds);
      return { name: 0, love, like };
    });
    const gifts = random.shuffle(Array.from({ length: L.gifts }, (_, i) => i % L.kinds));
    if (new Set(guests.map((x) => x.love)).size < L.kinds - (L.kinds > 3 ? 1 : 0)) return null;
    const p = { guests, gifts };
    const easy = after(p, eagerAll(p)).score;
    const top = solve(p);
    if (top.score - easy < L.gap || top.ways > L.ways || top.score < L.seats * 4 - 1) return null;
    return write(p, top.route);
  },
  same: (p) => p.split(' ').slice(0, 2).join(' '),
});

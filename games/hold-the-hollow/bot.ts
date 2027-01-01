// Computer keepers. Each weighs one action at a time against how the night would go.
import { bestOf, type Random, refuse, type Seat, type Strength, unspent } from 'zolvery';
import type { CardId, KeeperId } from './content';
import {
  advance,
  cards,
  copy,
  endAfter,
  free,
  learn,
  mapOf,
  picking,
  playCard,
  type State,
  seatsOf,
  spell,
  walk,
  walks,
} from './rules';

export type Action =
  | ['pick', KeeperId]
  | ['learn', CardId]
  | ['walk', number]
  | ['play', { card: CardId; at?: number }]
  | ['end']
  | ['combo', Combo];

/** Several steps of one turn in a single move, so nobody waits on the small ones. */
export interface Combo {
  learn?: CardId;
  walk?: number;
  play?: { card: CardId; at?: number };
  end?: boolean;
}

const WORTH: Partial<Record<CardId, number>> = {
  torch: 8,
  spark: 8,
  bonfire: 9,
  comet: 7,
  hedge: 6,
  gust: 6,
  hush: 7,
  hop: 6,
  kettle: 7,
  tea: 6,
  cocoa: 5,
};

/** How bad the frost on the board is. Lower is better for the keepers. */
function threat(s: State, ahead: number): number {
  const m = mapOf(seatsOf(s));
  const c = copy(s);
  c.warmth = 1000;
  let bad = 0;
  // Warmth matters more as it runs low.
  let weight = s.warmth <= 3 ? 9 : 6;
  for (let h = 0; h < ahead; h++) {
    const n = advance(c);
    bad += n.lost * weight - n.blocked * 1.5;
    weight *= 0.75;
  }
  for (const i of m.hex.cells) {
    const n = c.frost[i];
    if (n) bad += n * (2.6 - m.far[i] * 0.4);
    if (c.shield[i]) bad -= c.shield[i] * (m.far[i] <= 2 ? 0.9 : 0.5);
  }
  return bad;
}

function worth(s: State, seat: Seat, ahead: number) {
  if (s.melted >= s.goal) return 10000;
  let v = -threat(s, ahead) + s.melted * 2.5 + s.warmth * (s.warmth <= 4 ? 5 : 3);
  s.keepers.forEach((k, i) => {
    v += k.embers * (i === seat ? 1.5 : 1.3);
    v -= k.spent.length * 0.7;
  });
  return v;
}

/** Cells worth trying a card on. */
function tries(s: State, seat: Seat, id: CardId): number[] {
  const u = { s, seat };
  if (!cards.aims(id)) return [-1];
  const all = cards.targets(u, id);
  const kind = spell(id).effects[0].do;
  const m = mapOf(seatsOf(s));
  if (kind !== 'shield' && kind !== 'leap')
    return all.length > 6
      ? all.sort((a, b) => m.far[a] - m.far[b] || s.frost[b] - s.frost[a]).slice(0, 6)
      : all;
  const guards = kind === 'shield';
  const useful = new Set<number>();
  for (const i of m.hex.cells) {
    if (!s.frost[i]) continue;
    if (!guards) for (const j of m.near[i]) useful.add(j);
    else {
      let j = m.next[i];
      for (let d = 0; d < 2 && j >= 0; d++, j = m.next[j]) useful.add(j);
    }
  }
  if (guards) for (const f of s.coming) useful.add(f.at);
  return all.filter((i) => useful.has(i)).slice(0, 6);
}

function after(s: State, seat: Seat, id: CardId, at: number) {
  const c = copy(s);
  c.keepers[seat].spent.push(id);
  cards.apply({ s: c, seat }, id, at);
  return c;
}

/** How well placed a keeper is at `at`. */
function footing(s: State, seat: Seat, at: number) {
  const m = mapOf(seatsOf(s));
  const k = s.keepers[seat];
  let v = 0;
  const hand = unspent(k).filter((id) => cards.aims(id) && cards.cost(id) <= k.embers);
  const reach = hand.length ? Math.min(...hand.map((id) => spell(id).range!)) : 2;
  for (const i of m.hex.cells) {
    if (!s.frost[i]) continue;
    const d = m.hex.distance(at, i);
    const urgent = s.frost[i] * (6 - m.far[i]);
    v += urgent / (1 + Math.max(0, d - reach) * 2);
  }
  for (const f of s.coming) v += f.n / (2 + m.hex.distance(at, f.at));
  for (const o of s.keepers) if (o !== k && m.hex.distance(at, o.at) < 2) v -= 1;
  return v - Math.abs(m.far[at] - 2) * 0.3;
}

function bestPlay(s: State, seat: Seat, ahead: number, base: number, random?: Random) {
  let best: { card: CardId; at: number; gain: number } | null = null;
  const u = { s, seat };
  for (const id of unspent(s.keepers[seat])) {
    if (!cards.usable(u, id)) continue;
    for (const at of tries(s, seat, id)) {
      const gain =
        worth(after(s, seat, id, at), seat, ahead) - base + (random ? random.next() * 3 : 0);
      if (gain > (best?.gain ?? 0.3)) best = { card: id, at, gain };
    }
  }
  return best;
}

export function choose(s: State, seat: Seat, strength: Strength, random: Random): Action {
  if (picking(s) >= 0) return ['pick', random.pick(free(s))];
  if (s.offer.length)
    return [
      'learn',
      bestOf(
        s.offer,
        (c) => (WORTH[c] ?? 5) + (c === 'cocoa' ? s.most - s.warmth : 0) + random.next() * 2,
      )!,
    ];
  const k = s.keepers[seat];
  const ahead = strength === 'easy' ? 1 : 2;
  const noise = strength === 'easy' ? random : undefined;

  const base = worth(s, seat, ahead);
  const now = bestPlay(s, seat, ahead, base, noise);

  if (!k.walked) {
    const spots = walks(s, seat);
    if (spots.length) {
      const ranked = spots
        .map((at) => ({ at, v: footing(s, seat, at) }))
        .sort((a, b) => b.v - a.v)
        .slice(0, strength === 'hard' && seatsOf(s) === 1 ? 4 : 2);
      let go = -1;
      let top = (now?.gain ?? 0) + footing(s, seat, k.at) * 0.15 + 0.5;
      for (const { at, v } of ranked) {
        const c = copy(s);
        c.keepers[seat].at = at;
        const p = bestPlay(c, seat, ahead, base);
        const score = (p?.gain ?? 0) + v * 0.15;
        if (score > top) [go, top] = [at, score];
      }
      if (go >= 0) return ['walk', go];
    }
  }
  if (now) return ['play', now.at < 0 ? { card: now.card } : { card: now.card, at: now.at }];
  return ['end'];
}

/** Plays a combo. */
export function combine(s: State, seat: Seat, arg: unknown, random: Random) {
  const c = (arg ?? {}) as Combo;
  if (c.learn === undefined && c.walk === undefined && c.play === undefined)
    refuse('Choose something to do');
  if (c.learn !== undefined) learn(s, seat, c.learn);
  if (c.walk !== undefined) walk(s, seat, c.walk);
  if (c.play !== undefined) playCard(s, seat, c.play);
  if (c.end === true) endAfter(s, seat, random);
}

/** What a computer keeper sends: one action, joined to learning a card or ending the turn. */
export function botMove(s: State, seat: Seat, strength: Strength, random: Random): Action {
  let a = choose(s, seat, strength, random);
  if (a[0] === 'pick' || a[0] === 'end') return a;
  const c = copy(s);
  c.keepers[seat].cards = c.keepers[seat].cards.slice();
  const combo: Combo = {};
  if (a[0] === 'learn') {
    combo.learn = a[1];
    learn(c, seat, a[1]);
    a = choose(c, seat, strength, random);
    if (a[0] === 'end') return ['combo', { learn: combo.learn, end: true }];
  }
  if (a[0] === 'walk') return combo.learn ? ['combo', { learn: combo.learn, walk: a[1] }] : a;
  if (a[0] !== 'play') return a;
  combo.play = a[1];
  playCard(c, seat, a[1]);
  if (!c.over && choose(c, seat, strength, random)[0] === 'end') combo.end = true;
  return combo.learn || combo.end ? ['combo', combo] : a;
}

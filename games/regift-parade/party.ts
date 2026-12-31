// A row of guests too polite to refuse a present. Whoever is handed one
// passes the present they held to the next guest along.

export const KINDS = ['Book', 'Teapot', 'Socks', 'Ukulele', 'Cactus', 'Candle'];
export const LOVES = ['books', 'teapots', 'socks', 'ukuleles', 'cacti', 'candles'];
export const NAMES = [
  'Ada',
  'Ben',
  'Cleo',
  'Dev',
  'Esme',
  'Finn',
  'Gus',
  'Hana',
  'Ivo',
  'June',
  'Kofi',
  'Lena',
  'Milo',
  'Nell',
  'Omar',
  'Pia',
];
export const LOVE = 5;
export const LIKE = 3;
export const MEH = 1;

export interface Guest {
  name: number;
  love: number;
  like: number;
}
export interface Party {
  guests: Guest[];
  /** Kinds of the presents, in the order they are handed out. */
  gifts: number[];
}

export function worth(p: Party, seat: number, gift: number): number {
  if (gift < 0) return 0;
  const k = p.gifts[gift];
  const who = p.guests[seat];
  return k === who.love ? LOVE : k === who.like ? LIKE : MEH;
}

/** Hands `gift` to `seat`. Returns what everyone holds and what fell off the end. */
export function hand(held: readonly number[], gift: number, seat: number) {
  const next = held.slice();
  next.splice(seat, 0, gift);
  const out = next.pop()!;
  return { held: next, out };
}

export const cheer = (p: Party, held: readonly number[]) =>
  held.reduce((n, gift, seat) => n + worth(p, seat, gift), 0);

export function after(p: Party, picks: readonly number[]) {
  let held = p.guests.map(() => -1);
  const gone: number[] = [];
  picks.forEach((seat, gift) => {
    const r = hand(held, gift, seat);
    held = r.held;
    if (r.out >= 0) gone.push(r.out);
  });
  return { held, gone, score: cheer(p, held) };
}

/** The seat that adds the most cheer right now. */
export function eager(p: Party, held: readonly number[], gift: number): number {
  let seat = 0;
  let most = -1;
  for (let i = 0; i < held.length; i++) {
    const c = cheer(p, hand(held, gift, i).held);
    if (c > most) [seat, most] = [i, c];
  }
  return seat;
}

export function eagerAll(p: Party): number[] {
  const picks: number[] = [];
  for (let i = 0; i < p.gifts.length; i++) picks.push(eager(p, after(p, picks).held, i));
  return picks;
}

/** `tastes gifts route`: two digits of taste per guest. */
export function read(text: string): Party & { best: number[] } {
  const [tastes, gifts, route] = text.split(' ').map((t) => [...t].map(Number));
  const guests: Guest[] = [];
  for (let i = 0; i < tastes.length; i += 2)
    guests.push({ name: 0, love: tastes[i], like: tastes[i + 1] });
  return { guests, gifts, best: route };
}

export const write = (p: Party, route: readonly number[]) =>
  `${p.guests.map((x) => `${x.love}${x.like}`).join('')} ${p.gifts.join('')} ${route.join('')}`;

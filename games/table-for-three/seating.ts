// Seating plans. A puzzle's text lists three tables split by ";", each a host,
// a colon, and its guests as the phrases they make: "sun: sunflower, sunset, sunrise; ...".

export const TABLES = 3;

export interface Table {
  host: string;
  guests: string[];
  /** The phrase each guest makes with the host. */
  phrases: string[];
}

const WORD = /^[a-z]{2,12}$/;

/** The guest in a phrase made with `host`, or ''. */
export function guestOf(host: string, phrase: string): string {
  const p = phrase.trim();
  if (!/^[a-z]+ ?[a-z]+$/.test(p)) return '';
  const parts = p.split(' ');
  let g = '';
  if (parts.length === 2) g = parts[0] === host ? parts[1] : parts[1] === host ? parts[0] : '';
  else if (p.startsWith(host)) g = p.slice(host.length);
  else if (p.endsWith(host)) g = p.slice(0, -host.length);
  return WORD.test(g) ? g : '';
}

export function parse(text: unknown): Table[] {
  const bad = () => new Error('Write three tables like "sun: sunflower, sunset; ..."');
  if (typeof text !== 'string' || text.length > 600) throw bad();
  const tables = text
    .toLowerCase()
    .split(';')
    .map((part) => {
      const [host = '', list = ''] = part.split(':').map((x) => x.trim());
      if (!WORD.test(host)) throw bad();
      const phrases = list.split(',').map((x) => x.trim().replace(/\s+/g, ' '));
      const guests = phrases.map((p) => guestOf(host, p));
      if (guests.includes('')) throw new Error(`Each phrase at "${host}" must join it to one word`);
      return { host, guests, phrases };
    });
  if (tables.length !== TABLES) throw bad();
  const n = tables[0].guests.length;
  if (n < 2 || n > 4 || tables.some((t) => t.guests.length !== n)) {
    throw new Error('Every table seats the same number of guests, from 2 to 4');
  }
  const all = tables.flatMap((t) => [t.host, ...t.guests]);
  if (new Set(all).size < all.length) throw new Error('Use each word once');
  return tables;
}

/** How many guests sit at the wrong table. `seats[t]` lists the guests at table `t`. */
export const misplaced = (tables: Table[], seats: string[][]) =>
  seats.reduce((n, list, t) => n + list.filter((g) => !tables[t].guests.includes(g)).length, 0);

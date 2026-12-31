// Generates Table for Three puzzles from the pairings in table-for-three.txt.
// Some guests pair with two hosts, but only one seating fills every table.
import { readFileSync } from 'node:fs';
import type { Random, Strength } from 'zolvery';
import { guestOf, parse } from '../../games/table-for-three/seating';
import { fill } from './bank';

interface Host {
  word: string;
  /** Guest to phrase. */
  pairs: Map<string, string>;
  maybe: Set<string>;
}

const hosts: Host[] = readFileSync('scripts/puzzles/table-for-three.txt', 'utf8')
  .split('\n')
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [word, rest] = l.split(':');
    const [after, before, maybe] = rest
      .split('|')
      .map((x) => x.trim().split(/\s+/).filter(Boolean));
    const pairs = new Map<string, string>();
    const add = (t: string, first: boolean) => {
      const g = t.replace('~', '');
      const gap = t.startsWith('~') ? ' ' : '';
      const phrase = first ? `${word}${gap}${g}` : `${g}${gap}${word}`;
      if (guestOf(word, phrase) === g) pairs.set(g, phrase);
    };
    for (const t of after) add(t, true);
    for (const t of before) add(t, false);
    return { word, pairs, maybe: new Set(maybe) };
  });

// Hosts whose guests too easily sound right at each other's tables.
const KIN = [
  'sun moon star',
  'snow rain ice',
  'coffee tea milk',
  'butter cheese milk egg cream',
  'cake bread sugar honey chocolate',
  'chicken fish egg',
  'corn potato bread',
  'dog cat horse',
  'rock stone sand',
  'gold silver',
  'tree wood flower',
  'car train boat road',
  'air wind rain',
  'fish sea',
  'book paper',
  'glass silver',
  'cake egg',
  'heart brain',
  'hair tooth eye foot',
].map((k) => k.split(' '));
const kin = (a: string, b: string) => KIN.some((k) => k.includes(a) && k.includes(b));

// Fields whose hosts share many plausible guests.
const FIELDS = [
  'butter cake coffee tea milk honey sugar apple peanut egg cheese bread corn potato chocolate chicken fish',
  'chicken fish horse dog cat bird',
  'car train boat road air',
  'sun moon star fire snow rain ice sea sand rock stone wind air night',
  'tree flower wood apple',
  'foot eye tooth hair heart brain',
  'gold silver glass paper wood stone rock',
  'door bed book bell school',
].map((f) => new Set(f.split(' ')));
const near = (a: string, b: string) => FIELDS.some((f) => f.has(a) && f.has(b));

// Guests that sound plausible beside many hosts.
const LOOSE = new Set(
  (
    'shop store maker bowl jar bottle cup pot pan dish plate knife spoon tray box bag carton jug ' +
    'bucket set stand cover case frame room house home side way work man boy girl power machine ' +
    'factory market party club game night day time summer oil sauce soup salad juice pie cookie ' +
    'chips chip sandwich bread cake milk butter cream cheese sugar flour syrup mustard garlic ' +
    'lemon almond coconut rice banana carrot cherry food feed seed tree garden farm field park ' +
    'ride race trip test watch color style cut door floor wall path line stop station doctor ' +
    'surgeon surgery scan monitor rate level family country baby pet paper glass wood stone ' +
    'rock sand water fire air table bar stick sticks roll drop drops spot light fall show tour ' +
    'deal review player crew sitter walker truck keys key ticket seat cart wheel net ' +
    'bed step ring coin chain medal'
  ).split(' '),
);
const TINT = new Set('black white blue dark hot sweet wild hard soft'.split(' '));

const GRADES: Record<Strength, { seats: number; shared: [number, number] }> = {
  easy: { seats: 3, shared: [0, 1] },
  medium: { seats: 3, shared: [2, 3] },
  hard: { seats: 4, shared: [2, 4] },
};

const used = new Map<string, number>();
const count = (w: string) => used.get(w) ?? 0;

/** Counts the ways to seat guests, stopping at two. */
function ways(tables: Host[], guests: string[], seats: number): number {
  const fit = guests
    .map((g) => tables.flatMap((t, i) => (t.pairs.has(g) ? [i] : [])))
    .sort((a, b) => a.length - b.length);
  const left = tables.map(() => seats);
  let found = 0;
  const go = (k: number) => {
    if (found > 1) return;
    if (k === fit.length) {
      found++;
      return;
    }
    for (const t of fit[k]) {
      if (!left[t]) continue;
      left[t]--;
      go(k + 1);
      left[t]++;
    }
  };
  go(0);
  return found;
}

function make(level: Strength, random: Random): string | null {
  const { seats, shared } = GRADES[level];
  const want = random.int(shared[0], shared[1]);
  const deck = random.shuffle(hosts).sort((a, b) => count(a.word) - count(b.word));
  const tables: Host[] = [deck[random.int(0, 5)]];
  const links = (a: Host, b: Host) => [...a.pairs.keys()].filter((g) => b.pairs.has(g));
  const apart = (h: Host) =>
    tables.every(
      (t) => t !== h && !kin(t.word, h.word) && !t.pairs.has(h.word) && !h.pairs.has(t.word),
    );
  while (tables.length < 3) {
    const linked = deck.filter((h) => apart(h) && tables.some((t) => links(t, h).length));
    const pool = want && linked.length ? linked : deck.filter(apart);
    if (!pool.length) return null;
    tables.push(pool[random.int(0, Math.min(pool.length - 1, 6))]);
  }
  const names = tables.map((t) => t.word);
  const ok = (g: string) =>
    !names.includes(g) &&
    tables.every((t) => t.pairs.has(g) || !t.maybe.has(g)) &&
    !(
      LOOSE.has(g) &&
      tables.some(
        (t) => t.pairs.has(g) && tables.some((o) => !o.pairs.has(g) && near(t.word, o.word)),
      )
    );
  const sharedAt = (g: string) => tables.filter((t) => t.pairs.has(g)).length > 1;
  const rank = (list: string[]) =>
    random.shuffle(list.filter(ok)).sort((a, b) => count(a) - count(b));

  const plan: string[][] = tables.map(() => []);
  const taken = new Set<string>();
  const doubles = rank([...new Set(tables.flatMap((t) => [...t.pairs.keys()]))].filter(sharedAt));
  const room = (i: number, g: string) => !TINT.has(g) || !plan[i].some((x) => TINT.has(x));
  let n = 0;
  for (const g of doubles) {
    if (n >= want) break;
    const spots = [0, 1, 2].filter(
      (i) => tables[i].pairs.has(g) && plan[i].length < seats - 1 && room(i, g),
    );
    if (!spots.length) continue;
    plan[random.pick(spots)].push(g);
    taken.add(g);
    n++;
  }
  if (n < shared[0]) return null;
  for (let i = 0; i < 3; i++) {
    for (const g of rank([...tables[i].pairs.keys()].filter((x) => !sharedAt(x)))) {
      if (plan[i].length === seats) break;
      if (taken.has(g) || !room(i, g)) continue;
      plan[i].push(g);
      taken.add(g);
    }
    if (plan[i].length < seats) return null;
  }
  if (ways(tables, [...taken], seats) !== 1) return null;
  const text = tables
    .map((t, i) => `${t.word}: ${plan[i].map((g) => t.pairs.get(g)).join(', ')}`)
    .join('; ');
  parse(text);
  for (const w of [...names, ...taken]) used.set(w, count(w) + 1);
  return text;
}

await fill('table-for-three', {
  make,
  perFile: 50,
  same: (p) =>
    parse(p)
      .flatMap((t) => t.guests)
      .sort()
      .join(' '),
});

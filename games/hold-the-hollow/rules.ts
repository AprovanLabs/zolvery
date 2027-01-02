// The rules of Hold the Hollow, shared by the engine, computer players, and the view.
import {
  abilities,
  claimOne,
  coopResult,
  countOf,
  forTable,
  type HexShape,
  hexMap,
  isUnspent,
  type Loadout,
  loadout,
  nextClaim,
  offerSome,
  type Random,
  type Result,
  readChoice,
  recoverCards,
  refuse,
  roundAt,
  routes,
  type Seat,
  spendCard,
  unclaimed,
} from 'zolvery';
import {
  ALONE,
  CARDS,
  type CardId,
  KEEPER_IDS,
  KEEPERS,
  type KeeperId,
  type Kind,
  LEARNABLE,
  MAPS,
  type Spell,
  TABLES,
  WAVES,
} from './content';

export const HOURS = 8;
export const INCOME = 3;
/** Extra embers each hour from this hour on, counting from 0. */
export const BRIGHTER = 3;
export const MOST_EMBERS = 7;
export const MOST_SHIELD = 6;
export const MOST_FROST = 9;
/** Hours, from 0, that open with a new card to learn. */
export const LEARN_HOURS = [1, 3];
export const HAND = 3 + LEARN_HOURS.length;
/** Warmth at the start and frost one keeper must melt, by difficulty. */
export const LEVELS: Record<string, { warmth: number; dawn: number }> = {
  easy: { warmth: 9, dawn: 24 },
  medium: { warmth: 6, dawn: 30 },
  hard: { warmth: 4, dawn: 35 },
};

// Maps

export interface Hollow {
  hex: HexShape;
  near: number[][];
  homes: number[];
  starts: number[];
  home: boolean[];
  /** Steps to the nearest cottage. */
  far: readonly number[];
  /** Where frost on each cell goes next. */
  next: number[];
  /** Where frost on each cell goes when pushed. */
  back: number[];
  /** Cells within each distance, by cell. */
  within: number[][][];
}

function hollow(text: string): Hollow {
  const rows = text.split('/');
  const widest = Math.max(...rows.map((r) => r.length));
  const { hex, marks, find: of } = hexMap(rows, '#');
  const mark = (i: number) => marks[i];
  const near = hex.cells.map((i) => hex.neighbors(i));
  const homes = of('C');
  const x = (i: number) => 2 * hex.col(i) + hex.row(i);
  const mid = widest - 1;
  const way = routes({ size: hex.size, neighbors: (i) => near[i] }, homes, {
    // Frost keeps to its own side of the hollow.
    prefer: (i, j) =>
      Math.abs(x(j) - x(i)) + (Math.abs(x(j) - mid) > Math.abs(x(i) - mid) ? 0 : 0.5),
  });
  const within: number[][][] = [];
  return {
    hex,
    near,
    homes,
    starts: of('k'),
    home: hex.fill((i) => mark(i) === 'C'),
    far: way.steps,
    next: hex.cells.map((i) => way.toward(i)),
    back: hex.cells.map((i) => way.away(i)),
    within,
  };
}

/** The maps made for a table of this size. */
export const mapsFor = (seats: number) => MAPS[Math.min(seats, MAPS.length) - 1];

const built = new Map<string, Hollow>();
/** Reads a map, remembering the few in use. */
export function hollowOf(text: string): Hollow {
  let m = built.get(text);
  if (!m) {
    if (built.size >= 8) built.clear();
    m = hollow(text);
    built.set(text, m);
  }
  return m;
}
export const mapOf = (s: State) => hollowOf(s.map);

/** The cell itself and every cell within `n` steps. */
export function around(m: Hollow, i: number, n: number): number[] {
  if (!m.within[n]) m.within[n] = [];
  const row = m.within[n];
  if (!row[i]) row[i] = [i, ...m.hex.within(i, n)];
  return row[i];
}

// State

export interface Keeper extends Loadout<CardId> {
  id: KeeperId;
  at: number;
  embers: number;
  walked: boolean;
  /** Cards played this hour. They rest through the next. */
  played: number;
}

export interface Fall {
  at: number;
  n: number;
}

export type News =
  | { by: Seat; did: 'pick' }
  | { by: Seat; did: 'walk'; at: number }
  | { by: Seat; did: 'play'; card: CardId; at: number }
  | { by: Seat; did: 'learn'; card: CardId }
  | { by: Seat; did: 'end' };

export interface Night {
  lost: number;
  blocked: number;
  paths: number[][];
  hit: number[];
}

export interface State {
  level: string;
  /** The hollow this match is played in, written as in `MAPS`. */
  map: string;
  claims: (KeeperId | null)[];
  keepers: Keeper[];
  turns: number;
  frost: number[];
  shield: number[];
  held: number[];
  /** Frost that lands when this hour ends. */
  coming: Fall[];
  warmth: number;
  most: number;
  /** Frost melted so far, and how much brings the dawn. */
  melted: number;
  goal: number;
  offer: CardId[];
  over: boolean;
  news: News | null;
  night: Night | null;
  /** Cells the latest move touched. */
  touched: number[];
  path: number[][];
}

export const seatsOf = (s: State) => s.claims.length;
export const picking = (s: State) => nextClaim(s.claims);
export const hourOf = (s: State) => Math.min(HOURS - 1, Math.floor(s.turns / seatsOf(s)));
export function turnOf(s: State): Seat {
  const p = picking(s);
  return p >= 0 ? p : roundAt(s.turns, seatsOf(s)).seat;
}
export const defOf = (k: Keeper) => KEEPERS[k.id];
export const spell = (id: CardId): Spell => CARDS[id];
export const incomeAt = (hour: number) => INCOME + (hour >= BRIGHTER ? 1 : 0);

const gain = (k: Keeper, n: number) => {
  k.embers = Math.min(MOST_EMBERS, k.embers + n);
};

// Cards

export interface Use {
  s: State;
  seat: Seat;
}
const me = (u: Use) => u.s.keepers[u.seat];
const map = (u: Use) => mapOf(u.s);

function melt(s: State, at: number, n: number) {
  if (!s.frost[at]) return;
  const gone = Math.min(n, s.frost[at]);
  s.frost[at] -= gone;
  s.melted += gone;
  if (!s.frost[at]) s.held = s.held.filter((i) => i !== at);
  s.touched.push(at);
}
function guard(s: State, at: number, n: number) {
  if (s.frost[at]) return;
  s.shield[at] = Math.min(MOST_SHIELD, s.shield[at] + n);
  s.touched.push(at);
}
const taken = (s: State, at: number) => s.keepers.some((k) => k.at === at);

/** Where pushing frost on `at` ends. */
export function pushed(m: Hollow, at: number, n: number) {
  for (let k = 0; k < n && m.back[at] >= 0; k++) at = m.back[at];
  return at;
}

const steps = (n: number) => countOf(n, 'step');

export const cards = abilities<CardId, Use, Kind, Spell>(CARDS, {
  currency: 'ember',
  purse: (u) => me(u).embers,
  pay: (u, n) => {
    me(u).embers -= n;
  },
  reach: (u, n) => around(map(u), me(u).at, n),
  effects: {
    melt: {
      useful: (u, at) => u.s.frost[at] > 0,
      apply: (u, at, n) => melt(u.s, at, n),
      text: (n) => `melt ${n} frost`,
      brief: (n) => `Melt ${n}`,
    },
    splash: {
      apply: (u, at, n) => {
        for (const j of map(u).near[at]) melt(u.s, j, n);
      },
      text: (n) => `melt ${n} frost on each neighbor`,
      brief: (n) => `Splash ${n}`,
    },
    shield: {
      useful: (u, at) => !u.s.frost[at] && u.s.shield[at] < MOST_SHIELD,
      apply: (u, at, n) => guard(u.s, at, n),
      text: (n) => `add ${n} shield`,
      brief: (n) => `Shield ${n}`,
    },
    ring: {
      apply: (u, at, n) => {
        for (const j of map(u).near[at]) guard(u.s, j, n);
      },
      text: (n) => `add ${n} shield to each neighbor`,
      brief: (n) => `Ring ${n}`,
    },
    push: {
      useful: (u, at) => u.s.frost[at] > 0 && map(u).back[at] >= 0,
      apply(u, at, n) {
        const { s } = u;
        const to = pushed(map(u), at, n);
        if (!s.frost[at] || to === at) return;
        land(s, to, s.frost[at]);
        s.frost[at] = 0;
        if (s.held.includes(at)) {
          s.held = s.held.filter((i) => i !== at);
          if (s.frost[to] && !s.held.includes(to)) s.held.push(to);
        }
        s.path.push([at, to]);
        s.touched.push(to);
      },
      text: (n) => `push it back ${steps(n)}`,
      brief: () => 'Push',
    },
    hold: {
      useful: (u, at) => u.s.frost[at] > 0 && !u.s.held.includes(at),
      apply: (u, at) => {
        if (u.s.frost[at] && !u.s.held.includes(at)) u.s.held.push(at);
        u.s.touched.push(at);
      },
      text: () => 'hold frost still this hour',
      brief: () => 'Hold',
    },
    leap: {
      useful: (u, at) => !u.s.frost[at] && !taken(u.s, at),
      apply(u, at) {
        u.s.path.push([me(u).at, at]);
        me(u).at = at;
      },
      text: () => 'leap there',
      brief: () => 'Leap',
    },
    gain: {
      useful: (u) => me(u).embers < MOST_EMBERS,
      apply: (u, _, n) => gain(me(u), n),
      text: (n) => `gain ${countOf(n, 'ember')}`,
      brief: (n) => `+${countOf(n, 'ember')}`,
    },
    share: {
      useful: (u) => me(u).embers < MOST_EMBERS,
      apply: (u, _, n) => {
        u.s.keepers.forEach((k, i) => {
          if (i !== u.seat) gain(k, n);
        });
      },
      text: (n) => `give allies ${n}`,
      brief: (n) => `Allies +${n}`,
    },
    mend: {
      useful: (u) => u.s.warmth < u.s.most,
      apply: (u, _, n) => {
        u.s.warmth = Math.min(u.s.most, u.s.warmth + n);
      },
      text: (n) => `restore ${n} warmth`,
      brief: (n) => `Heal ${n}`,
    },
  },
});

/** Adds frost to a cell, less any shield there. Returns what the shield took. */
function land(s: State, at: number, n: number) {
  const b = Math.min(n, s.shield[at]);
  s.shield[at] -= b;
  s.melted += b;
  s.frost[at] = Math.min(MOST_FROST, s.frost[at] + n - b);
  return b;
}

// The night

/** What the frost does when the hour ends. Changes `s`. */
export function advance(s: State): Night {
  const m = mapOf(s);
  const night: Night = { lost: 0, blocked: 0, paths: [], hit: [] };
  const order = m.hex.cells.filter((i) => s.frost[i] > 0).sort((a, b) => m.far[a] - m.far[b]);
  const moved = s.frost.slice();
  for (const i of order) {
    if (s.held.includes(i)) continue;
    const n = s.frost[i];
    const to = m.next[i];
    moved[i] -= n;
    const b = Math.min(n, s.shield[to]);
    s.shield[to] -= b;
    night.blocked += b;
    s.melted += b;
    night.paths.push([i, to]);
    if (n === b) continue;
    if (m.home[to]) {
      night.lost += n - b;
      if (!night.hit.includes(to)) night.hit.push(to);
    } else moved[to] = Math.min(MOST_FROST, moved[to] + n - b);
  }
  s.frost = moved;
  s.held = [];
  for (const f of s.coming) night.blocked += land(s, f.at, f.n);
  s.coming = [];
  s.warmth = Math.max(0, s.warmth - night.lost);
  return night;
}

/** Warmth the hollow loses if the hour ended now. */
export function danger(s: State): number {
  const m = mapOf(s);
  let lost = 0;
  for (const h of m.homes) {
    let n = 0;
    for (const i of m.near[h]) if (m.next[i] === h && !s.held.includes(i)) n += s.frost[i];
    lost += Math.max(0, n - s.shield[h]);
  }
  return lost;
}

/** The wave that lands as hour `hour` begins. The first is already on its way down. */
function wave(s: State, hour: number, random: Random): Fall[] {
  const w = WAVES[hour];
  if (!w) return [];
  const m = mapOf(s);
  const high = hour ? 4 : 3;
  const band = m.hex.cells.filter((i) => m.far[i] >= 2 && m.far[i] <= high);
  const order = random.shuffle(band);
  // Clear ground first, so the wave spreads out.
  const busy = (i: number) => (s.frost[i] || taken(s, i) ? 1 : 0);
  const spots = order.sort((a, b) => busy(a) - busy(b));
  const out: Fall[] = [];
  const { boost } = forTable(TABLES, seatsOf(s));
  const count = seatsOf(s) * w.length;
  for (let k = 0; k < count; k++) {
    const at = spots[k % spots.length];
    const n = Math.min(MOST_FROST, w[k % w.length] + boost);
    if (k < spots.length) out.push({ at, n });
    else out[k % spots.length].n += n;
  }
  return out;
}

// Flow

export function start(
  seats: number,
  level: string,
  random: Random,
  map = random.pick(mapsFor(seats)),
): State {
  const m = hollowOf(map);
  const l = LEVELS[level] ?? LEVELS.medium;
  const table = forTable(TABLES, seats);
  const most = l.warmth + table.warmth;
  const s: State = {
    level,
    map,
    claims: Array(seats).fill(null),
    keepers: [],
    turns: 0,
    frost: m.hex.fill(0),
    shield: m.hex.fill(0),
    held: [],
    coming: [],
    warmth: most,
    most,
    melted: 0,
    goal: Math.round(l.dawn * table.goal),
    offer: [],
    over: false,
    news: null,
    night: null,
    touched: [],
    path: [],
  };
  for (const f of wave(s, 0, random)) land(s, f.at, f.n);
  s.coming = wave(s, 1, random);
  return s;
}

function fresh(s: State, news: News) {
  s.news = news;
  s.night = null;
  s.touched = [];
  s.path = [];
}

export function pick(s: State, seat: Seat, id: unknown, random: Random) {
  if (picking(s) < 0) refuse('Everyone has a keeper');
  claimOne(s.claims, seat, KEEPER_IDS, id);
  fresh(s, { by: seat, did: 'pick' });
  if (picking(s) >= 0) return;
  const m = mapOf(s);
  s.keepers = s.claims.map((c, i) => ({
    ...loadout<CardId>(KEEPERS[c!].cards),
    id: c!,
    at: m.starts[i],
    embers: 0,
    walked: false,
    played: 0,
  }));
  begin(s, random);
}

export const free = (s: State) => unclaimed(KEEPER_IDS, s.claims);

function begin(s: State, random: Random) {
  const k = s.keepers[turnOf(s)];
  const hour = hourOf(s);
  gain(k, incomeAt(hour));
  recoverCards(k, k.spent.length - k.played);
  k.played = 0;
  k.walked = false;
  s.offer = LEARN_HOURS.includes(hour)
    ? offerSome(
        seatsOf(s) > 1 ? LEARNABLE : LEARNABLE.map((c) => ALONE[c] ?? c),
        2,
        random,
        s.keepers.flatMap((o) => o.cards),
      )
    : [];
}

function acting(s: State, seat: Seat): Keeper {
  if (picking(s) >= 0) refuse('Choose a keeper first');
  if (s.offer.length) refuse('Choose a new card first');
  return s.keepers[seat];
}

export function learn(s: State, seat: Seat, id: unknown) {
  if (!s.offer.length) refuse('No new card is on offer');
  const card = readChoice(s.offer, id, 'Choose one of the new cards');
  s.keepers[seat].cards.push(card);
  s.offer = [];
  fresh(s, { by: seat, did: 'learn', card });
}

/** Cells the keeper may walk to now. */
export function walks(s: State, seat: Seat): number[] {
  const k = s.keepers[seat];
  if (!k || k.walked || s.offer.length || s.over) return [];
  const m = mapOf(s);
  return routes({ size: m.hex.size, neighbors: (i) => m.near[i] }, k.at, {
    most: defOf(k).walk,
    open: (i) => !s.frost[i],
  }).reached.filter((i) => !taken(s, i));
}

export function walk(s: State, seat: Seat, to: unknown) {
  const k = acting(s, seat);
  if (k.walked) refuse('You have walked this hour');
  if (!walks(s, seat).includes(to as number)) refuse("You can't walk there");
  const m = mapOf(s);
  fresh(s, { by: seat, did: 'walk', at: to as number });
  s.path = [
    routes({ size: m.hex.size, neighbors: (i) => m.near[i] }, to as number, {
      open: (i) => !s.frost[i],
    }).path(k.at)!,
  ];
  k.at = to as number;
  k.walked = true;
}

export const canPlay = (s: State, seat: Seat, id: CardId) =>
  !s.offer.length && !s.over && isUnspent(s.keepers[seat], id) && cards.usable({ s, seat }, id);

export function playCard(s: State, seat: Seat, arg: unknown) {
  const k = acting(s, seat);
  const { card, at } = (arg ?? {}) as { card?: unknown; at?: unknown };
  spendCard(k, card);
  k.played++;
  const id = card as CardId;
  fresh(s, { by: seat, did: 'play', card: id, at: cards.aims(id) ? (at as number) : k.at });
  cards.use({ s, seat }, id, at);
  if (s.melted >= s.goal) s.over = true;
}

export const won = (s: State) => s.warmth > 0 && s.melted >= s.goal;

export function endTurn(s: State, seat: Seat, random: Random) {
  acting(s, seat);
  fresh(s, { by: seat, did: 'end' });
  const r = roundAt(s.turns, seatsOf(s));
  s.turns++;
  if (r.last) {
    s.night = advance(s);
    s.path = s.night.paths;
    if (!s.warmth || won(s) || r.round + 1 >= HOURS) {
      s.over = true;
      return;
    }
    // Frost landing after the last hour would never move.
    if (r.round + 2 < HOURS) s.coming = wave(s, r.round + 2, random);
  }
  begin(s, random);
}

/** Ends the turn in the same move as the action just taken, keeping what it showed. */
export function endAfter(s: State, seat: Seat, random: Random) {
  if (s.over) return;
  const { news, touched, path } = s;
  endTurn(s, seat, random);
  s.news = news;
  s.touched = touched;
  s.path = [...path, ...s.path];
}

export function outcome(s: State): Result | null {
  if (!s.over) return null;
  const n = seatsOf(s);
  const hours = Math.min(HOURS, Math.floor((s.turns - (s.night ? 1 : 0)) / n) + 1);
  const label = won(s)
    ? `${n > 1 ? 'Won together' : 'Dawn breaks'} in ${countOf(hours, 'hour')}`
    : s.warmth
      ? 'The long night won'
      : `The hollow froze in hour ${hours}`;
  return coopResult(n, won(s), label);
}

/** A copy to try moves on. */
export function copy(s: State): State {
  return {
    ...s,
    keepers: s.keepers.map((k) => ({ ...k, spent: k.spent.slice() })),
    frost: s.frost.slice(),
    shield: s.shield.slice(),
    held: s.held.slice(),
    touched: [],
    path: [],
  };
}

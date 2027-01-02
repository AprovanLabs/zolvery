// Pure decisions about the seats at a table before play.
import {
  type Actor,
  botsFor,
  can,
  lineup,
  peopleNeeded,
  type Table,
  type TableBots,
  type TablePlayer,
} from 'zolvery/platform';
import { type Manifest, type Strength, tableMinimum } from 'zolvery/runtime';

/** Open seats drawn one by one. The rest are counted in a line. */
const DRAWN = 4;

type Seated = Pick<Table, 'players' | 'bots' | 'invitation' | 'matched'>;

export interface Seating {
  people: number;
  /** The most people the table takes. */
  most: number;
  /** Seats still free for people. */
  free: number;
  /** People still needed before the game can start. */
  need: number;
  /** Computer players who will play. */
  bots: number;
  /** True for a host alone where computer players came with the teams. */
  lone: boolean;
  /** True while gathering people matters more than starting. */
  gathers: boolean;
  /** True when the game starts by itself as the last person sits down. */
  fixed: boolean;
}

/** How the teams of a table's next match are filled. */
export const teamsAt = (m: Manifest, t: Seated & Pick<Table, 'status'>, bots = t.bots) =>
  lineup(m, t.players, bots, t.status === 'waiting' ? (t.invitation?.players ?? 0) : 0);

export function seatingOf(m: Manifest, t: Seated): Seating {
  const people = t.players.length;
  const most = t.matched ? people : (t.invitation?.players ?? m.seats.max);
  const need = peopleNeeded(m, t.bots, people) - people;
  const bots = botsFor(people, t.bots);
  const lone = !!m.teams && !!t.bots && people === 1;
  return {
    people,
    most,
    free: most - people,
    need,
    bots,
    lone,
    gathers: need > 0 || lone || (!!t.invitation && !bots && most > people),
    // Teams are chosen here, so a full table waits for its host.
    fixed: !t.bots && !m.teams && tableMinimum(m) === most,
  };
}

/**
 * How many open seats to draw, and how many more there are. `joining` is for
 * someone about to sit down, and `fills` for a host who can seat computer players.
 */
export function openSeats(m: Manifest, t: Seated, joining: boolean, fills = false) {
  const { people, free, need, bots } = seatingOf(m, t);
  if (free <= 0) return { drawn: 0, more: 0 };
  if (joining) {
    const rest = t.invitation && !bots ? free - 1 : 0;
    const drawn = 1 + Math.min(rest, DRAWN - 1);
    return { drawn, more: rest + 1 - drawn };
  }
  if (bots) return { drawn: fills && people + bots < m.seats.max ? 1 : 0, more: 0 };
  const wanted = t.invitation ? free : Math.min(free, Math.max(need, 1));
  const drawn = Math.min(wanted, DRAWN);
  return { drawn, more: wanted - drawn };
}

/** Whether computer players may sit at this table. */
export const takesBots = (m: Manifest, t: Pick<Table, 'casual' | 'matched'>) =>
  t.casual && !t.matched && m.hasBot;

/** One more computer player, or null when every seat is taken. */
export function addBot(m: Manifest, t: Seated, strength: Strength = 'medium'): TableBots | null {
  const people = t.players.length;
  const now = Math.max(people, t.bots?.seats ?? 0);
  if (now >= m.seats.max) return null;
  // The first one brings enough company to start, or fills the seats an invitation holds.
  const seats = t.bots ? now + 1 : Math.max(tableMinimum(m), now + 1, t.invitation?.players ?? 0);
  return { strength: t.bots?.strength ?? strength, seats: Math.min(m.seats.max, seats) };
}

/** One computer player fewer. Null sends them all away, once too few would be left to start. */
export function dropBot(m: Manifest, t: Seated): TableBots | null {
  if (!t.bots) return null;
  const seats = t.bots.seats - 1;
  return seats < tableMinimum(m) || seats <= t.players.length ? null : { ...t.bots, seats };
}

/** Who hosts once `me` leaves. Null when the table closes behind them. */
export function heir(t: Pick<Table, 'players' | 'casual' | 'pace'>, me: string | null) {
  const left: TablePlayer[] = t.players.filter((p) => p.id !== me);
  return left.find((p) => !p.guest) ?? (t.casual && t.pace ? left[0] : undefined) ?? null;
}

/** Whether the actor runs this table. Nobody runs one that matchmaking filled. */
export const hostsTable = (actor: Actor, t: Table) =>
  !t.matched &&
  can(actor, 'table.host', { ownerId: t.host, casual: t.casual, unhurried: !!t.pace });

/**
 * Whether a table offers other ways of playing, such as by voice, to the
 * viewer. Only seated players at casual tables get them.
 */
export const playsBeside = (t: Table, me: string | null) =>
  t.casual && !t.ranked && !t.reset && !t.match?.ranked && t.players.some((p) => p.id === me);

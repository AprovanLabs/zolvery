// How a `teamSport` match carries out the squad players chose. No DOM.
import type { Seat, SquadDef, SquadStart, Strength } from '../api';
import type { PadInput } from './pad';
import type { SportSide } from './sport';
import type { SportSeat, SportState } from './team';

type Think<S> = (s: S, seat: Seat, strength: Strength) => PadInput | null;

/** What `teamSport` takes for its squad. The size comes from the sport. */
export interface SportSquadOptions<S extends SportState> extends Omit<SquadDef, 'size'> {
  /**
   * Whether fixed control gives every runner a seat of its own in `s.seats`,
   * played by the bot. Defaults to true, or false with `switching: false`.
   * Turn it off to move fixed teammates yourself.
   */
  fill?: boolean;
  /** Plays those seats. Defaults to the first bot made with `sport.bot()`. */
  bot?: Think<S>;
}

/** Kept in `s.squad` only when the squad changes how seats work. */
export interface SportSquad {
  /** Seats of the match itself. Any after them in `s.seats` are computer teammates. */
  n: number;
  /** Present when each person keeps one runner. */
  fixed?: true;
  /** How well added seats play. */
  level?: Strength;
  /** Computer seats beside people in a match with switching. People may take their runners. */
  spare?: Seat[];
}

export function squadOfSport<S extends SportState>(
  size: number,
  switches: boolean,
  o: SportSquadOptions<S> = {},
): SquadDef {
  const def: Omit<SquadDef, 'size'> = {};
  if (o.control !== undefined) def.control = o.control;
  if (o.choice !== undefined) def.choice = o.choice;
  if (o.about !== undefined) def.about = o.about;
  if (o.extra !== undefined) def.extra = o.extra;
  return switches ? { size, ...def } : { size, control: 'fixed', choice: false, ...def };
}

/** The squad to keep for seats on `sides`, and the sides of seats to add. */
export function seatSquad(
  sides: readonly SportSide[],
  size: number,
  given: SquadStart,
  fill: boolean,
): { squad: SportSquad | null; more: SportSide[] } {
  const n = sides.length;
  if (given.control === 'fixed') {
    const more: SportSide[] = [];
    if (fill)
      for (const side of [0, 1])
        for (let k = sides.filter((x) => x === side).length; k < size; k++) more.push(side);
    return { squad: { n, fixed: true, ...(more.length ? { level: given.strength } : {}) }, more };
  }
  const spare = sides.flatMap((side, k) =>
    given.bots[k] && sides.some((x, j) => x === side && !given.bots[j]) ? [k] : [],
  );
  return { squad: spare.length ? { n, spare } : null, more: [] };
}

/** Whether each person keeps one runner in this match. */
export const fixedSquad = (s: SportState) => !!s.squad?.fixed;

/** The seats of the match itself, without computer teammates added for fixed control. */
export const squadSeats = (s: SportState): SportSeat[] =>
  s.squad ? s.seats.slice(0, s.squad.n) : s.seats;

/** Whether seat `k` gives its runner up to a person who switches to it. */
export const yieldsSeat = (s: SportState, k: Seat) => !!s.squad?.spare?.includes(k);

/**
 * The seats that take turns starting with the ball for `side`: the people on
 * it, or the match's own seats when only computers play there.
 */
export function squadLeaders(s: SportState, side: SportSide): Seat[] {
  const out: Seat[] = [];
  const n = s.squad?.n ?? s.seats.length;
  for (let k = 0; k < n; k++) if (s.seats[k].side === side && !yieldsSeat(s, k)) out.push(k);
  return out;
}

/** Where seat `k` lines up among its side, with leaders taking turns in front. */
export function squadPlace(s: SportState, k: Seat, played: number): number {
  const side = s.seats[k].side;
  const lead = squadLeaders(s, side);
  const i = lead.indexOf(k);
  if (i >= 0) return (i + lead.length - (played % lead.length)) % lead.length;
  let at = lead.length;
  for (let j = 0; j < k; j++) if (s.seats[j].side === side && !lead.includes(j)) at++;
  return at;
}

/** `inputs` with those of the seats added for fixed control. */
export function squadInputs<S extends SportState>(
  s: S,
  inputs: readonly unknown[],
  think: Think<S>,
): readonly unknown[] {
  const q = s.squad;
  if (!q?.level) return inputs;
  return s.seats.map((_, k) => (k < q.n ? inputs[k] : think(s, k, q.level!)));
}

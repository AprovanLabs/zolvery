// Card abilities written as data, and the lanes that pieces face each other across.
import type { Seat } from '../api';

/**
 * One thing a card does, as plain data: `{ when: 'play', do: 'hurt', n: 2, to: 'across' }`.
 * The game names its own moments, actions, and targets.
 */
export interface CardEffect<
  W extends string = string,
  D extends string = string,
  T extends string = string,
> {
  /** The moment it happens. */
  when: W;
  /** The action. */
  do: D;
  /** How much. Defaults to 1. */
  n?: number;
  /** Whom it happens to. */
  to?: T;
}

/** Where an effect comes from. */
export interface EffectSource {
  seat: Seat;
  /** The lane or place it was played in, or -1. */
  at: number;
}

/** An action: what it does in the rules and how a card words it. */
export interface EffectAction<S, T extends string = string, X = EffectSource> {
  /** Changes `state` in place. */
  run(state: S, n: number, from: X, to: T | undefined): void;
  /** The action in words, starting in lower case and without a full stop: `draw 2 cards`. */
  say(n: number, to: T | undefined): string;
  /** A word or two for a small card, such as `Draw 2`. */
  tag?(n: number, to: T | undefined): string;
  /** Whether it would do anything now. Defaults to true. */
  useful?(state: S, n: number, from: X, to: T | undefined): boolean;
}

export interface EffectBook<S, W extends string, D extends string, T extends string, X> {
  /** Runs every effect for the moment `when`, in order. */
  run(state: S, effects: readonly CardEffect<W, D, T>[] | undefined, when: W, from: X): void;
  /** Whether any effect for `when` would do something. */
  useful(state: S, effects: readonly CardEffect<W, D, T>[] | undefined, when: W, from: X): boolean;
  /** The effects in sentences, such as `On arrival: draw a card and gain 1 coin.` */
  say(effects: readonly CardEffect<W, D, T>[] | undefined): string;
  /** The first effect's short tag, or ''. */
  tag(effects: readonly CardEffect<W, D, T>[] | undefined): string;
}

/**
 * Runs and words card effects from one table, so a card's text always matches
 * what it does. `when` gives the lead-in for each moment, such as
 * `{ play: 'On arrival', gone: 'On leaving' }`. An empty lead-in suits cards
 * that act once.
 */
export function cardEffects<
  S,
  W extends string,
  D extends string,
  T extends string = string,
  X = EffectSource,
>(book: {
  when: Record<W, string>;
  actions: Record<D, EffectAction<S, T, X>>;
}): EffectBook<S, W, D, T, X> {
  const { when, actions } = book;
  const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return {
    run(state, effects, moment, from) {
      if (!effects) return;
      for (let i = 0; i < effects.length; i++) {
        const e = effects[i];
        if (e.when === moment) actions[e.do].run(state, e.n ?? 1, from, e.to);
      }
    },
    useful(state, effects, moment, from) {
      if (!effects) return false;
      for (const e of effects) {
        if (e.when !== moment) continue;
        const a = actions[e.do];
        if (!a.useful || a.useful(state, e.n ?? 1, from, e.to)) return true;
      }
      return false;
    },
    say(effects) {
      if (!effects?.length) return '';
      const moments: W[] = [];
      for (const e of effects) if (!moments.includes(e.when)) moments.push(e.when);
      return moments
        .map((m) => {
          const parts = effects
            .filter((e) => e.when === m)
            .map((e) => actions[e.do].say(e.n ?? 1, e.to));
          const body =
            parts.length > 1
              ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
              : parts[0];
          return when[m] ? `${when[m]}: ${body}.` : `${upper(body)}.`;
        })
        .join(' ');
    },
    tag(effects) {
      const e = effects?.[0];
      return e ? (actions[e.do].tag?.(e.n ?? 1, e.to) ?? '') : '';
    },
  };
}

// Lanes

/** A place on a board of lanes, where `sides[seat][lane]` holds a piece or null. */
export interface LaneSpot {
  seat: Seat;
  lane: number;
}

/**
 * Pieces picked out from one place: `here` is your piece in that lane,
 * `across` the rival's, `beside` your neighbors, `others` your other pieces,
 * `mine` and `theirs` a whole side, and `all` everyone.
 */
export type LaneAim = 'here' | 'across' | 'beside' | 'others' | 'mine' | 'theirs' | 'all';

/** The occupied places `aim` picks out for `seat` from `lane` on a two-sided board. */
export function laneTargets<P>(
  sides: readonly (readonly (P | null)[])[],
  seat: Seat,
  lane: number,
  aim: LaneAim,
): LaneSpot[] {
  const out: LaneSpot[] = [];
  const rival = 1 - seat;
  const take = (s: Seat, l: number) => {
    if (sides[s][l] != null) out.push({ seat: s, lane: l });
  };
  const n = sides[seat].length;
  if (aim === 'here') take(seat, lane);
  else if (aim === 'across') take(rival, lane);
  else if (aim === 'beside') {
    take(seat, lane - 1);
    take(seat, lane + 1);
  } else {
    if (aim !== 'theirs')
      for (let l = 0; l < n; l++) if (aim !== 'others' || l !== lane) take(seat, l);
    if (aim === 'theirs' || aim === 'all') for (let l = 0; l < n; l++) take(rival, l);
  }
  return out;
}

/** The empty lanes of one side. */
export function openLanes<P>(side: readonly (P | null)[]): number[] {
  const out: number[] = [];
  for (let l = 0; l < side.length; l++) if (side[l] == null) out.push(l);
  return out;
}

/** Whether `value` from a move names one of `count` lanes. */
export const isLane = (value: unknown, count: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < count;

/**
 * Two pieces of strength `a` and `b` clash, and each loses the other's
 * strength. `guardA` and `guardB` soften the blow each takes. Returns what
 * each has left, never below 0.
 */
export function clash(a: number, b: number, guardA = 0, guardB = 0): [number, number] {
  return [Math.max(0, a - Math.max(0, b - guardA)), Math.max(0, b - Math.max(0, a - guardB))];
}

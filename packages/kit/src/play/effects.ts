// Actions written as data: cards, powers, and spells with a cost, a target,
// and a list of effects.
import { refuse } from '../core';
import { countOf } from './party';

/**
 * One thing an ability does, as plain data: `{ do: 'heal', n: 2 }`. The game
 * names its own actions, moments, and targets.
 */
export interface AbilityEffect<
  K extends string = string,
  W extends string = string,
  T extends string = string,
> {
  /** The action. */
  do: K;
  /** How much. Defaults to 1. */
  n?: number;
  /** A later moment it happens, run by `trigger`. Leave out for when the ability is used. */
  when?: W;
  /** Whom it happens to, such as `'across'`. */
  to?: T;
}

/** One action a player can take, such as a card. */
export interface Ability<
  K extends string = string,
  W extends string = string,
  T extends string = string,
> {
  name: string;
  /** What it costs to use. Defaults to 0. */
  cost?: number;
  /** How far it reaches. An ability with a range takes a target. */
  range?: number;
  /** Whether it takes a target, for games without ranges. Defaults to whether it has a `range`. */
  aims?: boolean;
  /**
   * Done in order. The first decides which targets suit the ability. Without
   * a target, the ability can be used when any of them would do something.
   */
  effects?: readonly AbilityEffect<K, W, T>[];
  /** Replaces the sentence built from its effects. */
  text?: string;
  /** Replaces the few words shown on a small card. */
  brief?: string;
}

/**
 * What one action does in the rules and how a card words it. `C` is whatever
 * the game passes along, such as `{ state, seat }`. `at` is the chosen target
 * or the place the effect comes from, or -1 without one.
 */
export interface EffectRule<C, T extends string = string> {
  /** Changes the game in place. */
  apply(ctx: C, at: number, n: number, to: T | undefined): void;
  /** Whether it would do anything now. Defaults to true. */
  useful?(ctx: C, at: number, n: number, to: T | undefined): boolean;
  /** The action as a command, without a full stop, such as `draw 2 cards`. */
  text(n: number, to: T | undefined): string;
  /** A word or two for a small card, such as `Draw 2`. Defaults to `text`. */
  brief?(n: number, to: T | undefined): string;
}

export interface AbilityRules<
  C,
  K extends string,
  A extends Ability<K>,
  W extends string = string,
  T extends string = string,
  Id extends string = string,
> {
  effects: Record<K, EffectRule<C, T>>;
  /** The lead-in for each later moment, such as `{ turn: 'Each turn' }`. */
  when?: Record<W, string>;
  /** What the user has to spend. Leave out when nothing costs. */
  purse?(ctx: C): number;
  /** Takes the cost. */
  pay?(ctx: C, cost: number): void;
  /** What one unit of the cost is called, for refusals such as "Heal costs 3 gems". */
  currency?: string;
  /** Every target within `range` (0 when unset), before effects narrow them. */
  reach?(ctx: C, range: number, ability: A): readonly number[];
  /** For abilities that put a piece in play, such as creature cards. */
  pieces?: {
    is(ability: A): boolean;
    /** Puts the piece at `at` before its effects. Any target in reach suits a piece. */
    put(ctx: C, at: number, ability: A, id: Id): void;
    /** The lead-in for what happens as it arrives, such as `On arrival`. */
    lead?: string;
  };
}

export interface Abilities<Id extends string, C, A extends Ability, W extends string = string> {
  readonly ids: readonly Id[];
  /** Checks a value from a player. */
  is(value: unknown): value is Id;
  get(id: Id): A;
  cost(id: Id): number;
  /** Whether using it takes a target. */
  aims(id: Id): boolean;
  affords(ctx: C, id: Id): boolean;
  /** Targets it may take now, whether or not the user can afford it. */
  targets(ctx: C, id: Id): number[];
  /** Whether it can be used now. */
  usable(ctx: C, id: Id): boolean;
  /** Checks a move's arguments, pays, and applies every effect. Refuses what isn't allowed. */
  use(ctx: C, id: unknown, at?: unknown): A;
  /** Pays and applies it without checks, for bots and previews. */
  apply(ctx: C, id: Id, at?: number): void;
  /** Applies the effects that wait for the moment `when`. */
  trigger(ctx: C, id: Id, when: W, at?: number): void;
  /** What it does, in a sentence per moment, such as `Each turn: draw a card and gain 1 coin.` */
  text(id: Id, only?: (effect: AbilityEffect) => boolean): string;
  /** What it does in a few words, one entry per effect. */
  brief(id: Id): string[];
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const NONE: readonly AbilityEffect[] = [];

/**
 * A set of abilities built from a few effects, so a card's text always
 * matches what it does. Create it once at the top of the file. Rules, bots,
 * and the view then share one answer to what can be used, where, and what it
 * does.
 */
export function abilities<
  Id extends string,
  C,
  K extends string,
  A extends Ability<K>,
  W extends string = string,
  T extends string = string,
>(defs: Record<Id, A>, rules: AbilityRules<C, K, A, W, T, Id>): Abilities<Id, C, A, W> {
  const ids = Object.keys(defs) as Id[];
  const { pieces } = rules;
  const rule = (e: AbilityEffect): EffectRule<C> => rules.effects[e.do as K];
  const all = (a: A): readonly AbilityEffect[] => a.effects ?? NONE;
  const now: Record<string, readonly AbilityEffect[]> = {};
  for (const id of ids) now[id] = all(defs[id]).filter((e) => e.when === undefined);
  const isPiece = (a: A) => !!pieces?.is(a);
  const is = (v: unknown): v is Id => typeof v === 'string' && Object.hasOwn(defs, v);
  const cost = (id: Id) => defs[id].cost ?? 0;
  const aims = (id: Id) => defs[id].aims ?? defs[id].range !== undefined;
  const affords = (ctx: C, id: Id) => !rules.purse || cost(id) <= rules.purse(ctx);
  const useful = (ctx: C, e: AbilityEffect, at: number) => {
    const r = rule(e);
    return !r.useful || r.useful(ctx, at, e.n ?? 1, e.to);
  };
  const fits = (ctx: C, id: Id, at: number) =>
    !now[id].length || isPiece(defs[id]) || useful(ctx, now[id][0], at);
  const reach = (ctx: C, a: A) => rules.reach?.(ctx, a.range ?? 0, a) ?? [];
  const targets = (ctx: C, id: Id) =>
    aims(id) ? reach(ctx, defs[id]).filter((at) => fits(ctx, id, at)) : [];
  const ready = (ctx: C, id: Id) =>
    aims(id) || !now[id].length || isPiece(defs[id]) || now[id].some((e) => useful(ctx, e, -1));
  const run = (ctx: C, e: AbilityEffect, at: number) =>
    rule(e).apply(ctx, at, e.n ?? 1, e.to as T | undefined);
  const apply = (ctx: C, id: Id, at = -1) => {
    if (cost(id)) rules.pay?.(ctx, cost(id));
    if (isPiece(defs[id])) pieces!.put(ctx, at, defs[id], id);
    const list = now[id];
    for (let i = 0; i < list.length; i++) run(ctx, list[i], at);
  };
  const say = (e: AbilityEffect) => rule(e).text(e.n ?? 1, e.to);
  return {
    ids,
    is,
    get: (id) => defs[id],
    cost,
    aims,
    affords,
    targets,
    usable(ctx, id) {
      if (!affords(ctx, id) || !ready(ctx, id)) return false;
      if (!aims(id)) return true;
      for (const at of reach(ctx, defs[id])) if (fits(ctx, id, at)) return true;
      return false;
    },
    use(ctx, id, at) {
      if (!is(id)) refuse('There is no such action');
      const a = defs[id];
      if (!affords(ctx, id))
        refuse(`${a.name} costs ${rules.currency ? countOf(cost(id), rules.currency) : cost(id)}`);
      if (!ready(ctx, id)) refuse(`${a.name} can't be used now`);
      if (!aims(id)) {
        apply(ctx, id);
        return a;
      }
      if (!Number.isInteger(at) || !reach(ctx, a).includes(at as number))
        refuse(`That is out of reach for ${a.name}`);
      if (!fits(ctx, id, at as number)) refuse(`${a.name} can't be used there`);
      apply(ctx, id, at as number);
      return a;
    },
    apply,
    trigger(ctx, id, when, at = -1) {
      const list = all(defs[id]);
      for (let i = 0; i < list.length; i++) if (list[i].when === when) run(ctx, list[i], at);
    },
    text(id, only) {
      const a = defs[id];
      if (a.text !== undefined) return a.text;
      const list = only ? all(a).filter(only) : all(a);
      const moments: (string | undefined)[] = [];
      for (const e of list) if (!moments.includes(e.when)) moments.push(e.when);
      return moments
        .map((m) => {
          const parts = list.filter((e) => e.when === m).map(say);
          const body =
            parts.length > 1
              ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
              : parts[0];
          const lead =
            m !== undefined ? rules.when?.[m as W] : isPiece(a) ? pieces!.lead : undefined;
          return lead ? `${lead}: ${body}.` : `${upper(body)}.`;
        })
        .join(' ');
    },
    brief(id) {
      const a = defs[id];
      if (a.brief) return [a.brief];
      return all(a).map((e) => {
        const r = rule(e);
        return r.brief ? r.brief(e.n ?? 1, e.to) : upper(say(e));
      });
    },
  };
}

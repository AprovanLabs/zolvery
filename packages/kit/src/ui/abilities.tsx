// Pieces for games of abilities: their cards, choosing a target, and tips that teach as you play.
import { type ReactNode, useState } from 'react';
import type { Abilities, Ability } from '../play/effects';
import { countOf } from '../play/party';
import { cx } from './base';
import type { CardFaces } from './face';
import { Figure, type FigureName } from './figure';
import { useKeys } from './keys';
import { useDraft } from './table';

export interface AbilityLook<Id extends string, A extends Ability> {
  /** A known figure or a drawing of your own. */
  art?: (ability: A, id: Id) => FigureName | ReactNode;
  /** What one unit of the cost is called, for screen readers, such as "ember". */
  currency?: string;
  /** A word or two that replaces the effects while a card rests, such as "Resting". */
  resting?: (id: Id) => string | false | null | undefined;
  /** Greys out cards that can't be used now. They can still be pressed to read them. */
  idle?: (id: Id) => boolean;
  /** Shows full sentences in place of a few words, for larger cards such as a draft. */
  full?: boolean;
  className?: string;
}

const artOf = (a: FigureName | ReactNode) =>
  typeof a === 'string' ? <Figure name={a as FigureName} /> : a;

/**
 * Faces for a `<Hand>` of abilities made with `abilities()`. Each card shows
 * its cost, range, art, name, and what it does. Use `layout="row"`: up to
 * five cards share one line at every width.
 */
export function abilityFaces<Id extends string, C, A extends Ability>(
  set: Abilities<Id, C, A>,
  { art, currency, resting, idle, full, className }: AbilityLook<Id, A> = {},
): CardFaces<Id> {
  return {
    className: cx(full ? 'z-ability z-ability-full' : 'z-ability', className),
    ratio: 1.4,
    name(id) {
      const a = set.get(id);
      const cost = set.cost(id);
      const rest = resting?.(id);
      return [
        `${a.name}, ${cost ? `costs ${currency ? countOf(cost, currency) : cost}` : 'free'}${a.range === undefined ? '' : `, range ${a.range}`}.`,
        set.text(id),
        rest ? `${rest}.` : idle?.(id) ? "Can't be used now." : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    draw(id) {
      const a = set.get(id);
      const rest = resting?.(id);
      const lines = set.brief(id);
      return (
        <span
          className="z-ability-face"
          data-rest={rest ? true : undefined}
          data-idle={!rest && idle?.(id) ? true : undefined}
          data-lines={lines.length}
        >
          <b className="z-ability-cost">{set.cost(id)}</b>
          {a.range !== undefined && (
            <span className="z-ability-range">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M2 8h12M10 4l4 4-4 4" />
              </svg>
              {a.range}
            </span>
          )}
          <span className="z-ability-art">{art && artOf(art(a, id))}</span>
          <span className="z-ability-name">{a.name}</span>
          <span className="z-ability-does">
            {rest ? (
              <span>{rest}</span>
            ) : full ? (
              <span>{set.text(id)}</span>
            ) : (
              lines.map((l) => <span key={l}>{l}</span>)
            )}
          </span>
        </span>
      );
    },
  };
}

export interface TargetOptions<Id extends string> {
  /** Uses the ability. `at` is left out for one that needs no target. */
  use: (id: Id, at?: number) => void;
  /** Whether the player may act now. Defaults to true. */
  live?: boolean;
  /** Whether this one can be used now. Defaults to the abilities' own answer. */
  usable?: (id: Id) => boolean;
  /** The order that number keys 1 to 9 choose from. */
  keys?: readonly Id[];
}

/**
 * Choosing an ability and then its target. One press picks it up, a press on
 * a target uses it, and a second press or Escape puts it down. One that needs
 * no target is used on its second press or by `confirm`. Spread `hand` into
 * `<Hand>` and pass `onAim` to `<Grid>`.
 */
export function useTarget<Id extends string, C, A extends Ability>(
  set: Abilities<Id, C, A>,
  ctx: C | null,
  { use, live = true, usable, keys }: TargetOptions<Id>,
) {
  const on = live && ctx !== null;
  const [held, setHeld] = useDraft<{ id: Id; at: number | null } | null>(null);
  const id = on && held ? held.id : null;
  const can = (x: Id) => on && (usable ? usable(x) : set.usable(ctx!, x));
  const ready = id !== null && can(id);
  const aims = id !== null && set.aims(id);
  const targets = ready ? set.targets(ctx!, id!) : [];
  const isTarget = (at: number) => targets.includes(at);
  const aimed = held && held.at !== null && isTarget(held.at) ? held.at : null;
  const clear = () => setHeld(null);
  const hold = (x: Id | null) => setHeld(x === null ? null : { id: x, at: null });
  const confirm = () => {
    if (!ready) return;
    if (!aims) use(id!);
    else if (aimed !== null) use(id!, aimed);
  };
  const press = (x: Id) => {
    if (!on) return;
    if (x !== id) hold(x);
    else if (ready && !aims) use(x);
    else clear();
  };
  useKeys(
    on
      ? (k, e) => {
          if (e.repeat) return;
          if (k === 'Escape' && id !== null) clear();
          else if (keys && /^[1-9]$/.test(k) && keys[Number(k) - 1] !== undefined) {
            const x = keys[Number(k) - 1];
            hold(x === id ? null : x);
          } else return;
          return true;
        }
      : undefined,
  );
  return {
    /** The ability picked up. */
    held: id,
    /** Whether the one picked up can be used now. */
    ready,
    /** Whether it needs a target. */
    aims,
    targets,
    isTarget,
    /** The target under the pointer or keyboard focus, for a preview. */
    aimed,
    can,
    press,
    hold,
    clear,
    confirm,
    /** Uses the ability on `at`. Returns false when `at` is no target. */
    target(at: number) {
      if (!ready || !isTarget(at)) return false;
      use(id!, at);
      return true;
    },
    onAim: (at: number | null) => {
      if (id !== null && at !== (held?.at ?? null)) setHeld({ id, at });
    },
    hand: {
      onPlay: on ? (x: Id) => press(x) : undefined,
      selected: on ? (x: Id) => x === id : undefined,
    },
  };
}

/** One thing a game teaches the first time it comes up. */
export interface Lesson<S> {
  id: string;
  /** Whether this is the moment for it. */
  when: (now: S) => boolean;
  /** Once true, the player has done it and the tip goes for good. */
  done?: (now: S) => boolean;
  text: string | ((now: S) => string);
}

export interface Coaching {
  /** The lesson showing, or null. */
  id: string | null;
  text: string;
  /** Marks a lesson learned. Defaults to the one showing. */
  learn(id?: string): void;
}

/**
 * Teaches as the player plays. Returns the first lesson whose moment has come
 * and that hasn't been learned or dismissed in this match. Pass it to
 * `<Status coach={coach}>`. `off` silences every lesson.
 */
export function useCoach<S>(lessons: readonly Lesson<S>[], now: S, off = false): Coaching {
  const [learned, setLearned] = useState<readonly string[]>([]);
  const fresh = lessons.filter((l) => l.done && !learned.includes(l.id) && l.done(now));
  const known = fresh.length ? [...learned, ...fresh.map((l) => l.id)] : learned;
  if (fresh.length) setLearned(known);
  const lesson = off ? undefined : lessons.find((l) => !known.includes(l.id) && l.when(now));
  return {
    id: lesson?.id ?? null,
    text: !lesson ? '' : typeof lesson.text === 'string' ? lesson.text : lesson.text(now),
    learn(id = lesson?.id) {
      if (id && !known.includes(id)) setLearned([...known, id]);
    },
  };
}

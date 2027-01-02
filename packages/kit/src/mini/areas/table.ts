// Helpers for crowded tables and maps: many alike cards or tiles, and places
// that need a number or a name before anyone can say them.
import type { Move } from '../../api';
import type { PlayingCard } from '../../play/cards';
import type { MiniAnswer, MiniResolve } from '../answer';
import type { MiniA11y, MiniPart, MiniSpot, MiniTap, MiniTarget } from '../types';

/** One thing on a table or map that players name aloud. */
export interface MiniTableThing {
  /**
   * Its target: an index on the first part that isn't `stats`, or
   * `'part:index'`. Defaults to its own index in `things`.
   */
  at?: number | string;
  /** What players call it, such as "Ashford" or "5 of dots". */
  name?: string;
  /** Other names for it. */
  also?: string[];
  /** The playing card it is. Players may name it by rank, suit, or both. */
  card?: PlayingCard;
  /** The number it goes by. */
  n?: number;
  /** The index in `things` of the thing that holds it, such as a card's column. */
  in?: number;
  /** For a road or bridge: the indexes in `things` of the two it joins. */
  ends?: [number, number];
  /** Where it lies, from 0 to 100 across and down, for "the left one". */
  xy?: [number, number];
  /** For a meld on the table: its cards. It is named only as where cards go. */
  meld?: PlayingCard[];
  /** Whether it is chosen now. A move from it needs only its other end. */
  on?: true;
  /**
   * Finds it on screen: `'#id'` for the id the kit gives a cell, line, card,
   * or drop zone, or else the start of its label. Things found alike pair up
   * in order. A `card` is found by its code when this is left out.
   */
  find?: string;
  /** How many alike things on screen come before this one, when not all are listed. */
  skip?: number;
  /** Text drawn over it while voice is on. Defaults to its number. */
  tag?: string;
  /** Keeps its number off the screen. */
  quiet?: true;
}

/** Where numbers and names are drawn on a thing. */
export type MiniTablePlace = 'corner' | 'below' | 'above' | 'middle';

/** What a view tells voice control about crowded tables and maps. Plain data. */
export interface MiniTableCue {
  things: MiniTableThing[];
  /** What numbered things are called, such as "column". */
  noun?: string;
  /** Whether a bare number names a numbered thing. Defaults to true. */
  bare?: boolean;
  /** Whether the two ends of a move may be said either way round, as for pairs. */
  pairs?: boolean;
  /** Whether a move's two ends may be said in either order, as in "give 7 to the fox". */
  either?: boolean;
  /** Whether "5 to 9 of hearts" names every card between. */
  runs?: boolean;
  /** Whether names are invented, so that near misses count. */
  fuzzy?: boolean;
  /**
   * Kinds of moves by the word their labels start with, and other ways to
   * say each: `{ discard: ['throw', 'toss'] }`.
   */
  verbs?: Record<string, string[]>;
  /** Whether several moves may be said in one breath, as "A to B then C". */
  chain?: boolean;
  /** Asked once the first end of a move is named. Defaults to "Where to?". */
  ask?: string;
  /** Where labels are drawn. Defaults to `corner`. */
  place?: MiniTablePlace;
}

/** One thing, or several alike, named in a command. */
export type MiniTableSaid = {
  /** Indexes in `things` of everything it could mean. */
  of: number[];
  /** How many were asked for, as in "three kings". */
  count?: number;
  /** Whether all of them were asked for, as in "the kings". */
  many?: true;
  /** Whether it was said as where something goes, as in "onto the run". */
  to?: true;
  /** The rank (2 to 14) and suit said, when cards were named. */
  rank?: number;
  suit?: string;
};

/** A command read on the device, for an answer made with `miniTableAnswer`. */
export type MiniTableCommand = {
  /** The key in `verbs` of the verb said. */
  verb?: string;
  said: MiniTableSaid[];
};

/** Which commands an answer takes. */
export type MiniTableTakes = {
  /** Verbs whose commands it always takes. */
  verbs?: string[];
  /** Takes commands without a verb that name at least this many things. */
  least?: number;
  /** Takes commands that no listed move fits. */
  rest?: boolean;
  /** Asked when one of its verbs is said alone, such as "Which cards?". */
  ask?: string;
};

/** A thing to put on a table built with `miniTable`. */
export interface MiniTableItem extends Omit<MiniTableThing, 'at' | 'xy'> {
  /** Its full description. Defaults to `name`. */
  label?: string;
  about?: MiniA11y['about'];
  /** Where it lies, in any units. */
  x?: number;
  y?: number;
}

const cut = (t: string, most: number) => (t.length <= most ? t : `${t.slice(0, most - 1)}…`);

/** Words cut to fit a label, with empty facts dropped and at most five kept. */
export function miniTableWords(
  label: string,
  more: Omit<MiniA11y, 'label'> = {},
  most = 80,
): MiniA11y {
  const out: MiniA11y = { ...more, label: cut(label, most) };
  if (more.about) {
    const facts = more.about.filter((f): f is string => !!f).slice(0, 5);
    if (facts.length) out.about = facts.map((f) => cut(f, 100));
    else delete out.about;
  }
  if (more.aliases) {
    const names = [...new Set(more.aliases)].filter((a) => a && a.length <= 40).slice(0, 6);
    if (names.length) out.aliases = names;
    else delete out.aliases;
  }
  if (typeof more.caution === 'string') out.caution = cut(more.caution, 80);
  return out;
}

/** A side action, such as Undo, that needs no place on the table. */
export function miniTableTool(
  label: string,
  act: Move | { draft: unknown; news?: string; quick?: boolean },
  more: Omit<MiniA11y, 'label'> = {},
): MiniTap {
  return {
    to: 'menu',
    label: cut(label, 40),
    ...(Array.isArray(act) ? { move: act as Move } : act),
    a11y: miniTableWords(label, more),
  };
}

/**
 * Builds the targets and cues of a table that only voice control reads.
 * `add` returns each thing's index, and `at` turns that into a target.
 */
export function miniTable(label: string, o: Omit<MiniTableCue, 'things'> = {}) {
  const items: MiniTableItem[] = [];
  const id = 'board';
  return {
    add(item: MiniTableItem): number {
      return items.push(item) - 1;
    },
    at: (i: number): MiniTarget => `${id}:${i}`,
    /** The part that holds the things and the cues that describe them. */
    done(): { part: MiniPart; cues: { table: MiniTableCue } } {
      const placed = items.filter((t) => t.x !== undefined && t.y !== undefined);
      const xs = placed.map((t) => t.x!);
      const ys = placed.map((t) => t.y!);
      const x0 = Math.min(0, ...xs);
      const y0 = Math.min(0, ...ys);
      const w = Math.max(1e-9, ...xs.map((x) => x - x0));
      const h = Math.max(1e-9, ...ys.map((y) => y - y0));
      const things: MiniTableThing[] = [];
      const spots: MiniSpot[] = items.map(({ label: full, about, x, y, ...t }, i) => {
        const thing: MiniTableThing = {};
        for (const k of Object.keys(t) as (keyof typeof t)[])
          if (t[k] !== undefined && t[k] !== (false as unknown)) (thing as any)[k] = t[k];
        let cx = 50;
        let cy = 50;
        if (x !== undefined && y !== undefined) {
          cx = Math.round(((x - x0) / w) * 100);
          cy = Math.round(((y - y0) / h) * 100);
          thing.xy = [cx, cy];
        }
        things.push(thing);
        const text = full ?? t.name ?? (t.n !== undefined ? `${o.noun ?? 'number'} ${t.n}` : '');
        return {
          r: [cx * 3 + 10, cy * 3 + 10, 20, 20],
          label: cut(text || t.card || `${i + 1}`, 48),
          a11y: miniTableWords(text || t.card || `${i + 1}`, about ? { about } : {}),
        };
      });
      return {
        part: {
          id,
          a11y: cut(label, 120),
          directions: false,
          scene: { width: 340, height: 340, shapes: [], spots },
        },
        cues: { table: { ...o, things } },
      };
    },
  };
}

/**
 * An answer that takes commands naming things of `cues.table`, for moves too
 * many to list. `resolve` gets what was said and works out the move.
 */
export function miniTableAnswer(o: {
  a11y: string | MiniA11y;
  takes: MiniTableTakes;
  resolve: MiniResolve<MiniTableCommand>;
  hint?: string;
  sample?: MiniTableCommand;
  id?: string;
}): MiniAnswer {
  return {
    answer: {
      id: o.id ?? 'table',
      kind: 'custom',
      reader: 'table',
      data: o.takes,
      open: 'always',
      a11y: o.a11y,
      resolve: o.resolve,
      ...(o.hint ? { hint: o.hint } : {}),
      ...(o.sample ? { sample: o.sample } : {}),
    },
  };
}

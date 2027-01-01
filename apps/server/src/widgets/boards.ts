// Widget views remembered between taps, so picking a piece runs nothing.
import { createHash } from 'node:crypto';
import {
  type Match,
  type MiniShown,
  type Rules,
  rememberMini,
  type WidgetShown,
} from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { cache } from '../core/shared';

export type Boards = ReturnType<typeof boardCache>;

/** Weighs a value by the length of its JSON. */
export const byChars = (most: number) => ({ of: (v: unknown) => JSON.stringify(v).length, most });

/** A bounded store for `remembering`. */
export const boardCache = (most: number = BUDGET.widgets.boards) =>
  cache<string, WidgetShown | MiniShown>(most, byChars(BUDGET.widgets.boardChars));

// The whole match counts: one seed can start matches of other sizes, and an old
// token can lead to another state at the same move number.
const keyOf = (key: string, match: Match, me: number, watch: boolean, room?: string) =>
  createHash('sha256')
    .update(JSON.stringify([key, match, me, watch, room ?? null]))
    .digest('base64url');

/**
 * Rules that remember what the widget showed each seat, and each seat
 * watching as a spectator. `key` names the rules' version and, for matches
 * that may share a seed, the match.
 */
export function remembering(rules: Rules, key: string, boards: Boards): Rules {
  const widget = rules.widget;
  if (!widget) return rules;
  return {
    ...rules,
    async widget(match, view, me, setup, watch = false) {
      const k = keyOf(key, match, me, watch);
      const hit = !setup && (boards.get(k) as WidgetShown | undefined);
      if (hit) return hit;
      const shown = await widget.call(rules, match, view, me, setup, watch);
      const { setup: _, ...kept } = shown;
      boards.set(k, kept);
      return shown;
    },
  };
}

/** The same for mini views, kept apart for each shape of room. */
export const rememberingMini = (rules: Rules, key: string, boards: Boards): Rules =>
  rememberMini(rules, {
    get: (match, me, room, watch) =>
      boards.get(keyOf(key, match, me, watch, room)) as MiniShown | undefined,
    set: (match, me, room, watch, shown) => boards.set(keyOf(key, match, me, watch, room), shown),
  });

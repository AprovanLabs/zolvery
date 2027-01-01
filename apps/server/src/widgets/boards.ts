// Widget views remembered between taps, so picking a piece runs nothing.
import type { Rules, WidgetShown } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { cache } from '../core/shared';

export type Boards = ReturnType<typeof boardCache>;

/** A bounded store for `remembering`. */
export const boardCache = (most: number = BUDGET.widgets.boards) =>
  cache<string, WidgetShown>(most);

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
      const k = JSON.stringify([
        key,
        match.seed,
        match.seq,
        me,
        watch,
        match.turn,
        match.result,
        match.settings,
      ]);
      const hit = !setup && boards.get(k);
      if (hit) return hit;
      const shown = await widget.call(rules, match, view, me, setup, watch);
      const { setup: _, ...kept } = shown;
      boards.set(k, kept);
      return shown;
    },
  };
}

// Tricks decided without suits. Runs in rules and views.
import {
  type Play,
  type PlayingCard,
  type Rank,
  rankOf,
  rankValue,
  type TrickRules,
  trickWinner,
} from './cards';

/**
 * The play winning a trick so far, by `rules.judge` when given and by
 * `trickWinner` otherwise. Null when the trick is empty or tied.
 */
export function judgeTrick(trick: readonly Play[], rules: TrickRules = {}): Play | null {
  if (!rules.judge) return trickWinner(trick, rules);
  return trick.length ? rules.judge(trick) : null;
}

/**
 * Tricks where suits don't count and the strongest card wins. Of equal
 * cards, `ties` lets the `'first'` (usual) or the `'last'` win, or calls a `'tie'`.
 */
export function rankRules({
  power = rankValue,
  ties = 'first',
}: {
  power?: (card: PlayingCard) => number;
  ties?: 'first' | 'last' | 'tie';
} = {}): TrickRules {
  return {
    power,
    judge(trick) {
      let best = trick[0];
      let tied = false;
      for (let i = 1; i < trick.length; i++) {
        const d = power(trick[i].card) - power(best.card);
        if (d > 0 || (d === 0 && ties === 'last')) {
          best = trick[i];
          tied = false;
        } else if (d === 0 && ties === 'tie') tied = true;
      }
      return tied ? null : best;
    },
  };
}

/** Tricks won by the last card of the rank led, or of a `wild` rank such as `'7'`. */
export function matchRules(wild: readonly Rank[] = []): TrickRules {
  return {
    judge(trick) {
      const led = rankOf(trick[0].card);
      for (let i = trick.length - 1; i > 0; i--) {
        const r = rankOf(trick[i].card);
        if (r === led || wild.includes(r)) return trick[i];
      }
      return trick[0];
    },
  };
}

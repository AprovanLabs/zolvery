// Input given in words, for mini views that only voice control reads.
import type { Json, Move } from '../api';
import type { MiniCueKind } from './areas';
import type { MiniDescribed, MiniMoveCall, MiniTarget } from './types';

/** What an answer takes, and the value it gives. */
export type MiniAnswerKind =
  /** Words as said, without lead-ins such as "I think". A string. */
  | 'text'
  /** One number, such as "2.5 million" or "25k". A number. */
  | 'number'
  /** Two numbers, lower first, such as "between 20 and 50". `[low, high]`. */
  | 'span'
  /** One letter, such as "B", "bee", or "B as in bravo". A lowercase string. */
  | 'letter'
  /** Whatever the reader named by `reader` makes of the words. Any JSON. */
  | 'custom';

/** A known answer that spoken words are matched to on the device. */
export type MiniKnown = string | { name: string; aliases?: string[] };

/** One thing an answer can become. Give `move` or `draft`. */
export interface MiniResolved extends MiniDescribed {
  move?: Move;
  /** Replaces the view's draft. */
  draft?: any;
  /** Where it shows on the board, for highlights. */
  targets?: MiniTarget[];
  /** Whether a piece travels from the first target to the last. */
  travels?: boolean;
  /** What the player is told once it is done, in place of its label. */
  news?: string;
  /** Applies this change to the draft at once. */
  quick?: boolean;
}

/**
 * Turns an answer into what it does. Runs in the sandbox beside `view`, only
 * once the player has answered, so nothing it could return is listed before.
 * Return one result, several for the player to choose among (at most 3 are
 * offered), or null when the words aren't meant for this answer. Call
 * `refuse()` to tell the player why an answer doesn't work.
 */
export type MiniResolve<I = any> = (input: I) => MiniResolved | MiniResolved[] | null;

/** How free input is taken into a draft. */
export interface MiniDrafting {
  /**
   * Replaces the view's `draft` with this in place of moving. Holds
   * `MINI_INPUT` where the input goes, or `'$mini.0'` for one item of a list.
   */
  draft?: any;
  /** What the player is told once the draft changed. */
  news?: string;
}

/**
 * An answer in the player's own words. Only `voiceOnly` views take these.
 * Give exactly one of `move`, `draft`, and `resolve`. `a11y` names the
 * answer, such as "Guess a country".
 */
export interface MiniAnswer {
  answer: MiniDescribed &
    MiniDrafting & {
      /** Names the answer within the view. Defaults to its index. */
      id?: string;
      /** Defaults to `text`. */
      kind?: MiniAnswerKind;
      /** For `custom`: the area whose reader understands the words. */
      reader?: MiniCueKind;
      /** For `custom`: plain data that reader needs, up to 16,000 characters. */
      data?: Json;
      /** Least and most characters of `text`, or the bounds of a number. */
      min?: number;
      max?: number;
      /** Most words of `text`. Defaults to 6. */
      words?: number;
      /**
       * Keeps dictated writing as said, such as a clue that begins "It was".
       * Only a `lead` is taken off.
       */
      verbatim?: boolean;
      /** Applies this change to the draft at once, as a step toward a move. */
      quick?: boolean;
      /** Whether a number may have a fraction. Defaults to true. */
      decimals?: boolean;
      /**
       * Every answer that exists, such as all countries. Spoken words are
       * matched to these on the device, allowing for small slips, and the
       * matched name is the value. Never narrow it to the right answer.
       */
      known?: MiniKnown[];
      /** With `known`, lets unmatched words through as said. */
      loose?: boolean;
      /**
       * Phrases that lead into this answer, such as "at least". With several
       * answers on offer, the phrase says which one is meant.
       */
      lead?: string[];
      /**
       * When words said outright count as this answer. `always` takes any
       * words no other move claims. `asked` waits until the player names the
       * answer or uses a `lead`. Defaults to `always` when it is the only
       * answer of its kind, and `asked` otherwise.
       */
      open?: 'always' | 'asked';
      /** What to say, shown while waiting, such as "Say a country". */
      hint?: string;
      /** Holds `MINI_INPUT` where the value goes. */
      move?: MiniMoveCall;
      resolve?: MiniResolve;
      /** A value that works now, used only by tests. Never shown or sent anywhere. */
      sample?: Json;
    };
}
